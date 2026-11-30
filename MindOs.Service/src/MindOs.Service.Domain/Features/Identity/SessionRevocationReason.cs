namespace MindOs.Service.Domain.Features.Identity;

/// <summary>
/// Why a session stopped being usable.
/// </summary>
/// <remarks>
/// Surfaced to the client so the sign-in screen can say what happened. Only
/// <see cref="IdleTimeout"/> and <see cref="Expired"/> are explained in the UI;
/// the others are reported as a plain signed-out state, because telling a
/// caller that their token was flagged for reuse tells an attacker the same
/// thing.
/// </remarks>
public enum SessionRevocationReason
{
    /// <summary>The user signed out.</summary>
    SignedOut = 0,

    /// <summary>The absolute session lifetime elapsed.</summary>
    Expired = 1,

    /// <summary>The session went unused for longer than the idle window.</summary>
    IdleTimeout = 2,

    /// <summary>
    /// A refresh token was presented that had already been rotated, which means
    /// the family is compromised.
    /// </summary>
    TokenReuseDetected = 3,

    /// <summary>An administrator or a password change invalidated it.</summary>
    RevokedByAdministrator = 4,
}
