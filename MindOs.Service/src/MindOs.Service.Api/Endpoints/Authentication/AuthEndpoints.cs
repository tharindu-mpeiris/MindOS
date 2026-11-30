using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;
using MindOs.Service.Api.Authentication;
using MindOs.Service.Api.Configuration;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Authentication;
using MindOs.Service.Application.Features.Authentication.Commands;
using MindOs.Service.Application.Features.Authentication.Dtos;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Application.Features.Authentication.Queries;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Api.Endpoints.Authentication;

/// <summary>
/// The authentication endpoints: provider discovery, the OAuth round trip,
/// refresh, sign-out and the current user.
/// </summary>
public static class AuthEndpoints
{
    /// <summary>Registers the endpoints.</summary>
    /// <param name="app">The route builder.</param>
    /// <returns>The same builder, for chaining.</returns>
    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup(AuthRoutes.Base).WithTags("Authentication");

        group.MapGet("/providers", GetProvidersAsync)
            .AllowAnonymous()
            .WithSummary("Which sign-in providers this deployment offers.");

        group.MapGet("/signin/{provider}", StartSignIn)
            .AllowAnonymous()
            .WithSummary("Redirects the browser to an external provider.");

        group.MapGet("/callback/{provider}", CompleteSignInAsync)
            .AllowAnonymous()
            .WithSummary("Completes an external sign-in and opens a session.");

        group.MapPost("/token/{provider}", SignInWithIdTokenAsync)
            .AllowAnonymous()
            .WithSummary("Opens a session from a provider ID token the browser obtained itself.");

        group.MapPost("/refresh", RefreshAsync)
            .AllowAnonymous()
            .WithSummary("Exchanges the refresh cookie for a new access token.");

        group.MapPost("/signout", SignOutAsync)
            .RequireAuthorization()
            .WithSummary("Ends the current session.");

        group.MapGet("/me", GetCurrentUserAsync)
            .RequireAuthorization()
            .WithSummary("Returns the signed-in user.");

        group.MapPost("/heartbeat", HeartbeatAsync)
            .RequireAuthorization()
            .WithSummary("Records activity, deferring the idle timeout.");

        return app;
    }

    private static async Task<IResult> GetProvidersAsync(
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        var result = await dispatcher.QueryAsync(new GetSignInOptionsQuery(), cancellationToken);

        return result.ToHttpResult();
    }

    private static IResult StartSignIn(string provider, IAuthProviderCatalog catalog)
    {
        if (!AuthRoutes.TryParseProvider(provider, out var parsed) || !catalog.IsConfigured(parsed))
        {
            return ResultExtensions.Problem(IdentityErrors.ProviderNotAvailable);
        }

        var properties = new AuthenticationProperties
        {
            // Where the provider sends the browser back to. Fixed per provider
            // and never taken from the request, so this cannot be turned into
            // an open redirect.
            RedirectUri = AuthRoutes.CallbackPath(parsed),
        };

        return Results.Challenge(properties, [SchemeFor(parsed)]);
    }

    private static async Task<IResult> CompleteSignInAsync(
        string provider,
        HttpContext context,
        IDispatcher dispatcher,
        IOptions<ClientAppOptions> clientOptions,
        CancellationToken cancellationToken)
    {
        var client = clientOptions.Value;

        if (!AuthRoutes.TryParseProvider(provider, out var parsed))
        {
            return Results.Redirect(client.SignInFailureUrl(IdentityErrors.ProviderNotAvailable.Code).ToString());
        }

        var external = await context.AuthenticateAsync(AuthSchemes.External);

        // The transient cookie has done its job either way, so it goes before
        // anything else can fail and leave it behind.
        await context.SignOutAsync(AuthSchemes.External);

        if (!external.Succeeded || external.Principal is null)
        {
            return Results.Redirect(
                client.SignInFailureUrl(IdentityErrors.ExternalSignInFailed.Code).ToString());
        }

        var identity = ReadExternalIdentity(parsed, external.Principal, external.Properties);

        var command = new SignInWithExternalProviderCommand(identity, ReadFingerprint(context));
        var result = await dispatcher.SendAsync(command, cancellationToken);

        if (result.IsFailure)
        {
            return Results.Redirect(client.SignInFailureUrl(result.Error.Code).ToString());
        }

        SetRefreshCookie(context, result.Value.RefreshToken, result.Value.Session);

        return Results.Redirect(client.SignInReturnUrl.ToString());
    }

    /// <summary>
    /// Completes a client-side sign-in: Google Identity Services or MSAL ran
    /// the provider round trip in the browser, and this verifies the resulting
    /// ID token and opens a session exactly as the callback does.
    /// </summary>
    /// <remarks>
    /// Answers with the same body as refresh, so the client adopts the session
    /// without a second round trip. JSON only — minimal APIs refuse any other
    /// content type — which keeps a cross-site form from posting a token here
    /// to sign the victim into someone else's account.
    /// </remarks>
    private static async Task<IResult> SignInWithIdTokenAsync(
        string provider,
        IdTokenSignInRequest request,
        HttpContext context,
        ExternalIdTokenValidator validator,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        if (!AuthRoutes.TryParseProvider(provider, out var parsed) || !validator.IsEnabled(parsed))
        {
            return ResultExtensions.Problem(IdentityErrors.ProviderNotAvailable);
        }

        var principal = string.IsNullOrWhiteSpace(request.IdToken)
            ? null
            : await validator.ValidateAsync(parsed, request.IdToken, cancellationToken);

        if (principal is null)
        {
            return ResultExtensions.Problem(IdentityErrors.ExternalTokenInvalid);
        }

        // Stored where the server-side flow keeps the tokens it saves, so the
        // account row records the ID token whichever way the user signed in.
        var properties = new AuthenticationProperties();
        properties.StoreTokens([new AuthenticationToken { Name = "id_token", Value = request.IdToken }]);

        var identity = ReadExternalIdentity(parsed, principal, properties);

        var command = new SignInWithExternalProviderCommand(identity, ReadFingerprint(context));
        var result = await dispatcher.SendAsync(command, cancellationToken);

        if (result.IsFailure)
        {
            return ResultExtensions.Problem(result.Error);
        }

        SetRefreshCookie(context, result.Value.RefreshToken, result.Value.Session);

        return Results.Ok(ToResponse(result.Value));
    }

    private static async Task<IResult> RefreshAsync(
        HttpContext context,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        var presented = context.Request.Cookies[AuthSchemes.RefreshTokenCookie];

        if (string.IsNullOrWhiteSpace(presented))
        {
            return ResultExtensions.Problem(IdentityErrors.RefreshTokenInvalid);
        }

        var result = await dispatcher.SendAsync(new RefreshSessionCommand(presented), cancellationToken);

        if (result.IsFailure)
        {
            // Clear the cookie on any refusal. Leaving it in place would make
            // the client retry a token that is never going to work again.
            DeleteRefreshCookie(context);
            return ResultExtensions.Problem(result.Error);
        }

        SetRefreshCookie(context, result.Value.RefreshToken, result.Value.Session);

        return Results.Ok(ToResponse(result.Value));
    }

    private static async Task<IResult> SignOutAsync(
        HttpContext context,
        HttpContextCurrentUser currentUser,
        IDispatcher dispatcher,
        bool everywhere,
        CancellationToken cancellationToken)
    {
        DeleteRefreshCookie(context);

        if (currentUser.SessionId is not { } sessionId)
        {
            return Results.NoContent();
        }

        var result = await dispatcher.SendAsync(
            new SignOutCommand(sessionId, everywhere),
            cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> GetCurrentUserAsync(
        HttpContextCurrentUser currentUser,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        var result = await dispatcher.QueryAsync(
            new GetCurrentUserQuery(currentUser.RequireUserId()),
            cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> HeartbeatAsync(
        HttpContextCurrentUser currentUser,
        ISessionActivityTracker activity,
        Application.Abstractions.Time.IDateTimeProvider clock,
        CancellationToken cancellationToken)
    {
        if (currentUser.SessionId is { } sessionId)
        {
            await activity.TouchAsync(sessionId, clock.UtcNow, cancellationToken);
        }

        return Results.NoContent();
    }

    /// <summary>
    /// Reads the provider's claims off the external principal.
    /// </summary>
    /// <remarks>
    /// Both the short and URI claim spellings are tried, because Google and the
    /// OpenID Connect handler do not agree on which they emit. Shared by the
    /// callback and the ID-token endpoint, so both sign-in paths map a provider
    /// identity the same way.
    /// </remarks>
    private static ExternalIdentity ReadExternalIdentity(
        AuthProvider provider,
        ClaimsPrincipal principal,
        AuthenticationProperties? properties)
    {
        var externalId =
            principal.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? principal.FindFirstValue("sub")
            ?? string.Empty;

        var emailClaim =
            principal.FindFirstValue(ClaimTypes.Email)
            ?? principal.FindFirstValue("email");

        var email = emailClaim ?? principal.FindFirstValue("preferred_username");

        var name =
            principal.FindFirstValue(ClaimTypes.Name)
            ?? principal.FindFirstValue("name");

        var picture = principal.FindFirstValue("picture");

        // Never assumed: the address decides which account this sign-in may
        // create or join, so it counts only when the provider vouches for it.
        var emailVerified = provider == AuthProvider.Microsoft
            ? ExternalEmailTrust.FromMicrosoftClaims(
                principal.FindFirstValue("tid"),
                principal.FindFirstValue("xms_edov"),
                fromEmailClaim: emailClaim is not null)
            : ExternalEmailTrust.FromEmailVerifiedClaim(principal.FindFirstValue("email_verified"));

        return new ExternalIdentity(
            provider,
            externalId,
            email,
            name,
            picture,
            emailVerified,
            properties?.GetTokenValue("access_token"),
            properties?.GetTokenValue("refresh_token"),
            properties?.GetTokenValue("id_token"),
            ReadTokenExpiry(properties),
            RefreshTokenExpiresAt: null,
            properties?.GetTokenValue("scope"));
    }

    private static DateTimeOffset? ReadTokenExpiry(AuthenticationProperties? properties)
    {
        var raw = properties?.GetTokenValue("expires_at");

        return DateTimeOffset.TryParse(
            raw,
            System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.RoundtripKind,
            out var parsed)
            ? parsed
            : null;
    }

    private static ClientFingerprint ReadFingerprint(HttpContext context) =>
        new(
            context.Connection.RemoteIpAddress?.ToString(),
            context.Request.Headers.UserAgent.ToString() is { Length: > 0 } agent ? agent : null);

    private static void SetRefreshCookie(
        HttpContext context,
        string refreshToken,
        SessionStatusDto session)
    {
        context.Response.Cookies.Append(AuthSchemes.RefreshTokenCookie, refreshToken, new CookieOptions
        {
            HttpOnly = true,
            // Secure outside development, where http://localhost would
            // otherwise drop the cookie entirely.
            Secure = !context.Request.Host.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase),
            // Lax, not Strict: the OAuth callback is a cross-site navigation
            // back from the provider, and Strict would withhold the cookie on
            // exactly that request.
            SameSite = SameSiteMode.Lax,
            Path = AuthSchemes.RefreshTokenCookiePath,
            Expires = session.AbsoluteExpiresAt,
            IsEssential = true,
        });
    }

    private static void DeleteRefreshCookie(HttpContext context) =>
        context.Response.Cookies.Delete(AuthSchemes.RefreshTokenCookie, new CookieOptions
        {
            Path = AuthSchemes.RefreshTokenCookiePath,
        });

    /// <summary>
    /// Projects the handler's result for the wire, dropping the refresh token.
    /// </summary>
    /// <remarks>
    /// The refresh token leaves only in the http-only cookie. Serialising it
    /// into the body as well would put the long-lived credential somewhere
    /// script can read it, which is the whole thing the cookie avoids.
    /// </remarks>
    private static object ToResponse(AuthenticationResultDto result) => new
    {
        result.AccessToken,
        result.AccessTokenExpiresAt,
        result.User,
        result.Session,
    };

    private static string SchemeFor(AuthProvider provider) => provider switch
    {
        AuthProvider.Google => AuthSchemes.Google,
        AuthProvider.Microsoft => AuthSchemes.Microsoft,
        _ => throw new ArgumentOutOfRangeException(nameof(provider), provider, "Unhandled provider."),
    };
}

/// <summary>The body of a client-side sign-in.</summary>
/// <param name="IdToken">The ID token the provider issued to the browser.</param>
internal sealed record IdTokenSignInRequest(string IdToken);
