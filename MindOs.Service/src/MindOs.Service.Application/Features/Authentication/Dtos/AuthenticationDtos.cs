using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication.Dtos;

/// <summary>
/// The signed-in user, as the client sees them.
/// </summary>
/// <remarks>
/// Replaces the legacy <c>SessionUser</c> contract field for field, so the web
/// client's notion of the current user is unchanged by the rewrite.
/// </remarks>
/// <param name="Id">The user's id.</param>
/// <param name="Email">Their normalised email address.</param>
/// <param name="Name">Display name, if the provider supplied one.</param>
/// <param name="Image">Avatar URL, if the provider supplied one.</param>
/// <param name="Role">What they are permitted to do.</param>
/// <param name="EmailVerified">Whether the address is confirmed.</param>
public sealed record CurrentUserDto(
    Guid Id,
    string Email,
    string? Name,
    string? Image,
    UserRole Role,
    bool EmailVerified);

/// <summary>
/// What a successful sign-in or refresh returns.
/// </summary>
/// <remarks>
/// The refresh token is carried separately from this object by the API layer,
/// which puts it in an http-only cookie. It is a property here because the
/// handler produces it; the endpoint is responsible for never serialising it
/// into a response body.
/// </remarks>
/// <param name="AccessToken">Bearer token for the API.</param>
/// <param name="AccessTokenExpiresAt">When the access token stops working.</param>
/// <param name="RefreshToken">
/// Opaque token that buys a new access token. Must not reach a response body.
/// </param>
/// <param name="SessionId">The session the tokens belong to.</param>
/// <param name="User">The signed-in user.</param>
/// <param name="Session">How long the session has before it idles out.</param>
public sealed record AuthenticationResultDto(
    string AccessToken,
    DateTimeOffset AccessTokenExpiresAt,
    string RefreshToken,
    Guid SessionId,
    CurrentUserDto User,
    SessionStatusDto Session);

/// <summary>
/// What the client needs to run its own idle countdown.
/// </summary>
/// <remarks>
/// The server is the authority on the timeout, but the countdown has to be
/// drawn client-side — polling to ask how long is left would itself be activity
/// and reset the timer it was measuring.
/// </remarks>
/// <param name="LastSeenAt">When the session was last used.</param>
/// <param name="IdleTimeout">How long it may go unused.</param>
/// <param name="IdleWarningLeadTime">How long before the deadline to warn.</param>
/// <param name="AbsoluteExpiresAt">When the session ends regardless of activity.</param>
public sealed record SessionStatusDto(
    DateTimeOffset LastSeenAt,
    TimeSpan IdleTimeout,
    TimeSpan IdleWarningLeadTime,
    DateTimeOffset AbsoluteExpiresAt);

/// <summary>
/// Which sign-in buttons the login page should offer.
/// </summary>
/// <remarks>
/// Driven by configuration rather than hard-coded in the UI, so a provider
/// without credentials is not offered a button that could only fail.
/// </remarks>
/// <param name="Providers">The providers that are configured and usable.</param>
public sealed record SignInOptionsDto(IReadOnlyList<SignInProviderDto> Providers);

/// <summary>One available sign-in provider.</summary>
/// <param name="Provider">Which provider.</param>
/// <param name="DisplayName">Label for the button.</param>
/// <param name="ChallengePath">Where the button should send the browser.</param>
public sealed record SignInProviderDto(
    AuthProvider Provider,
    string DisplayName,
    string ChallengePath);

/// <summary>
/// The claims an external provider asserted, handed to the application layer
/// after the API layer has completed the OAuth exchange.
/// </summary>
/// <param name="Provider">Which provider authenticated the user.</param>
/// <param name="ExternalId">The provider's subject identifier.</param>
/// <param name="Email">The asserted email address.</param>
/// <param name="Name">Display name, if supplied.</param>
/// <param name="Image">Avatar URL, if supplied.</param>
/// <param name="EmailVerified">Whether the provider asserts the address is verified.</param>
/// <param name="AccessToken">The provider's access token, if issued.</param>
/// <param name="RefreshToken">The provider's refresh token, if issued.</param>
/// <param name="IdToken">The provider's id token, if issued.</param>
/// <param name="AccessTokenExpiresAt">Access token expiry.</param>
/// <param name="RefreshTokenExpiresAt">Refresh token expiry.</param>
/// <param name="Scope">Scopes the provider granted.</param>
public sealed record ExternalIdentity(
    AuthProvider Provider,
    string ExternalId,
    string? Email,
    string? Name,
    string? Image,
    bool EmailVerified,
    string? AccessToken,
    string? RefreshToken,
    string? IdToken,
    DateTimeOffset? AccessTokenExpiresAt,
    DateTimeOffset? RefreshTokenExpiresAt,
    string? Scope);

/// <summary>
/// Where the request came from, recorded on the session so a user can
/// recognise their own sign-ins.
/// </summary>
/// <param name="IpAddress">Client address, if known.</param>
/// <param name="UserAgent">Client user agent, if sent.</param>
public sealed record ClientFingerprint(string? IpAddress, string? UserAgent)
{
    /// <summary>Nothing known about the client.</summary>
    public static ClientFingerprint Unknown => new(null, null);
}

/// <summary>Maps a <see cref="User"/> onto the client-facing shape.</summary>
public static class CurrentUserMapper
{
    /// <summary>Projects a user.</summary>
    /// <param name="user">The user.</param>
    /// <returns>The DTO.</returns>
    public static CurrentUserDto ToDto(User user)
    {
        ArgumentNullException.ThrowIfNull(user);

        return new CurrentUserDto(
            user.Id,
            user.Email.Value,
            user.Name,
            user.Image,
            user.Role,
            user.EmailVerified);
    }
}
