using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Identity;

/// <summary>
/// Every failure the identity feature can produce.
/// </summary>
/// <remarks>
/// Collected per feature so a code is defined once and reused by every handler
/// that can fail that way. Scattering <c>DomainError.NotFound("...")</c> through
/// handlers is how two call sites end up returning different codes for the same
/// condition, which clients then have to branch on twice.
/// </remarks>
public static class IdentityErrors
{
    /// <summary>No user matches the given identifier.</summary>
    public static readonly DomainError UserNotFound =
        DomainError.NotFound("identity.user_not_found", "That user does not exist.");

    /// <summary>The session is unknown, revoked, expired or idle-timed-out.</summary>
    public static readonly DomainError SessionNotActive =
        DomainError.Unauthorized("identity.session_not_active", "Your session has ended. Please sign in again.");

    /// <summary>The session ended through inactivity.</summary>
    /// <remarks>
    /// Distinct from <see cref="SessionNotActive"/> because the UI explains this
    /// one to the user, rather than presenting a bare sign-in screen.
    /// </remarks>
    public static readonly DomainError SessionIdleTimeout =
        DomainError.Unauthorized("identity.session_idle_timeout", "You were signed out after a period of inactivity.");

    /// <summary>The refresh token did not match the stored hash.</summary>
    public static readonly DomainError RefreshTokenInvalid =
        DomainError.Unauthorized("identity.refresh_token_invalid", "Your session has ended. Please sign in again.");

    /// <summary>The external provider did not complete the sign-in.</summary>
    /// <remarks>
    /// Classified as <see cref="ErrorType.External"/> because it means the
    /// provider was reached and the exchange failed, which is a 502. A provider
    /// that is simply not on offer is <see cref="ProviderNotAvailable"/>.
    /// </remarks>
    public static readonly DomainError ExternalSignInFailed =
        DomainError.External("identity.external_sign_in_failed", "Sign-in with that provider did not complete.");

    /// <summary>A provider ID token presented by the client failed verification.</summary>
    /// <remarks>
    /// Unauthorized rather than <see cref="ExternalSignInFailed"/>: the provider
    /// was never contacted, the client simply presented a token that is forged,
    /// expired, or minted for a different application. Which of those it was is
    /// logged but not returned, so a caller cannot probe the checks one by one.
    /// </remarks>
    public static readonly DomainError ExternalTokenInvalid =
        DomainError.Unauthorized("identity.external_token_invalid", "That sign-in could not be verified.");

    /// <summary>
    /// The requested provider is unknown or has no credentials configured.
    /// </summary>
    /// <remarks>
    /// A client error, not an upstream one: nothing was attempted against the
    /// provider, so reporting a bad gateway would point the reader at the wrong
    /// system entirely.
    /// </remarks>
    public static readonly DomainError ProviderNotAvailable =
        DomainError.Validation(
            "identity.provider_not_available",
            "That sign-in provider is not available.");

    /// <summary>The provider returned no email address.</summary>
    /// <remarks>
    /// Possible when a Microsoft account has no mail-enabled identity. There is
    /// nothing to key the user on, so the sign-in cannot proceed.
    /// </remarks>
    public static readonly DomainError ExternalEmailMissing =
        DomainError.Validation("identity.external_email_missing", "That provider did not supply an email address.");

    /// <summary>
    /// The provider did not vouch for the address, so it cannot create an
    /// account or be linked to one.
    /// </summary>
    /// <remarks>
    /// Most often a Microsoft work account whose tenant has not verified the
    /// address's domain. A user already linked through this provider is
    /// unaffected: a returning sign-in matches on the provider's subject, not
    /// the address.
    /// </remarks>
    public static readonly DomainError ExternalEmailUnverified =
        DomainError.Validation(
            "identity.external_email_unverified",
            "That provider has not verified your email address.");

    /// <summary>
    /// An account already holds the address but never verified it, so another
    /// provider may not join it.
    /// </summary>
    /// <remarks>
    /// Linking would hand that account to whoever signs in now, or leave the
    /// one who created it with access to the new user's data. Neither side can
    /// be shown to own the address, so the link is refused rather than guessed.
    /// </remarks>
    public static readonly DomainError AccountEmailUnverified =
        DomainError.Conflict(
            "identity.account_email_unverified",
            "An account already uses this address but has not verified it.");

    /// <summary>The provider returned an address that failed validation.</summary>
    /// <param name="detail">The validation failure from <see cref="Email.Create"/>.</param>
    /// <returns>The error.</returns>
    public static DomainError ExternalEmailInvalid(string detail) =>
        DomainError.Validation("identity.external_email_invalid", detail);
}
