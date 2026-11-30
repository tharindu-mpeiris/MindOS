using System.Text;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using MindOs.Service.Application.Features.Authentication;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Infrastructure.Authentication;
using MindOs.Service.Infrastructure.Configuration;
using AuthOptions = MindOs.Service.Infrastructure.Configuration.AuthenticationOptions;

namespace MindOs.Service.Api.Authentication;

/// <summary>
/// Configures the authentication schemes.
/// </summary>
/// <remarks>
/// Three kinds of scheme, with distinct jobs. Bearer validates the access token
/// on normal API requests and is the default. A transient cookie carries an
/// external sign-in from the provider's callback to the endpoint that completes
/// it. Each provider gets an OpenID Connect scheme that signs into that cookie.
/// </remarks>
internal static class AuthenticationSetup
{
    /// <summary>Adds the schemes and the authorisation policies.</summary>
    /// <param name="services">The service collection.</param>
    /// <param name="configuration">Application configuration.</param>
    /// <returns>The same collection, for chaining.</returns>
    public static IServiceCollection AddMindOsAuthentication(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        var options = configuration.GetSection(AuthOptions.SectionName).Get<AuthOptions>()
            ?? new AuthOptions();

        var builder = services
            .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(bearer => ConfigureBearer(bearer, options))
            .AddCookie(AuthSchemes.External, cookie => ConfigureExternalCookie(cookie));

        if (options.Google.IsConfigured)
        {
            builder.AddOpenIdConnect(AuthSchemes.Google, oidc => ConfigureProvider(
                oidc,
                authority: "https://accounts.google.com",
                clientId: options.Google.ClientId,
                clientSecret: options.Google.ClientSecret,
                callbackPath: AuthRoutes.CallbackPath(AuthProvider.Google)));
        }

        if (options.Microsoft.IsConfigured)
        {
            builder.AddOpenIdConnect(AuthSchemes.Microsoft, oidc => ConfigureProvider(
                oidc,
                authority: $"https://login.microsoftonline.com/{options.Microsoft.Tenant}/v2.0",
                clientId: options.Microsoft.ClientId,
                clientSecret: options.Microsoft.ClientSecret,
                callbackPath: AuthRoutes.CallbackPath(AuthProvider.Microsoft)));
        }

        // Singleton: it caches each provider's discovery document and keys.
        services.AddSingleton<ExternalIdTokenValidator>();

        services.AddAuthorization();

        return services;
    }

    private static void ConfigureBearer(JwtBearerOptions bearer, AuthOptions options)
    {
        bearer.MapInboundClaims = false;

        bearer.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = options.Issuer,
            ValidateAudience = true,
            ValidAudience = options.Audience,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(options.SigningKey)),
            ValidateLifetime = true,

            // No tolerance. The default five minutes would extend every access
            // token's usable life by five minutes, which defeats keeping it
            // short in the first place.
            ClockSkew = TimeSpan.Zero,

            NameClaimType = MindOsClaimTypes.Subject,
            RoleClaimType = MindOsClaimTypes.Role,
        };

        bearer.Events = new JwtBearerEvents
        {
            // SignalR cannot set an Authorization header on a WebSocket
            // handshake, so the hubs pass the token as a query parameter. Only
            // read for hub paths; accepting it anywhere would put access
            // tokens in every proxy and server log.
            OnMessageReceived = context =>
            {
                var token = context.Request.Query["access_token"];

                if (!string.IsNullOrEmpty(token)
                    && context.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                {
                    context.Token = token;
                }

                return Task.CompletedTask;
            },
        };
    }

    private static void ConfigureExternalCookie(CookieAuthenticationOptions cookie)
    {
        cookie.Cookie.Name = "mindos_external";
        cookie.Cookie.HttpOnly = true;
        cookie.Cookie.IsEssential = true;

        // Lax, because the provider redirects back as a cross-site navigation
        // and Strict would withhold the cookie on exactly that request.
        cookie.Cookie.SameSite = SameSiteMode.Lax;

        // Short: it only has to survive the redirect back from the provider.
        cookie.ExpireTimeSpan = TimeSpan.FromMinutes(10);
        cookie.SlidingExpiration = false;
    }

    private static void ConfigureProvider(
        OpenIdConnectOptions oidc,
        string authority,
        string clientId,
        string clientSecret,
        string callbackPath)
    {
        oidc.Authority = authority;
        oidc.ClientId = clientId;
        oidc.ClientSecret = clientSecret;
        oidc.CallbackPath = callbackPath;

        // The completed sign-in lands in the transient cookie, which the
        // callback endpoint reads and then deletes.
        oidc.SignInScheme = AuthSchemes.External;

        // Authorization code with PKCE. Implicit and hybrid flows put tokens
        // in the redirect URL, where they reach browser history and referrers.
        oidc.ResponseType = OpenIdConnectResponseType.Code;
        oidc.UsePkce = true;
        oidc.ResponseMode = OpenIdConnectResponseMode.FormPost;

        oidc.Scope.Clear();
        oidc.Scope.Add("openid");
        oidc.Scope.Add("profile");
        oidc.Scope.Add("email");

        // Kept so the provider's own tokens can be stored on the account row
        // and used later for calls on the user's behalf.
        oidc.SaveTokens = true;
        oidc.GetClaimsFromUserInfoEndpoint = true;
        oidc.MapInboundClaims = false;

        oidc.TokenValidationParameters.NameClaimType = MindOsClaimTypes.Name;
        oidc.TokenValidationParameters.RoleClaimType = MindOsClaimTypes.Role;
    }
}
