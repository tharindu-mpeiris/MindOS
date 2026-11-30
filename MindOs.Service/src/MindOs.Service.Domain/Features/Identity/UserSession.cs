using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Identity;

/// <summary>
/// One signed-in session, and the refresh-token family that keeps it alive.
/// </summary>
/// <remarks>
/// <para>
/// An aggregate of its own rather than part of <see cref="User"/>: sessions are
/// created, touched and revoked far more often than the user changes, and
/// loading a user to validate a token would be the hottest query in the system.
/// </para>
/// <para>
/// Two independent expiries, which is what the idle-logoff requirement needs:
/// <see cref="ExpiresAt"/> is an absolute ceiling the session cannot outlive
/// however active it is, and <see cref="LastSeenAt"/> plus the configured idle
/// window ends a session that has gone quiet. Only the absolute one is stored
/// as a deadline; the idle check is computed, so changing the idle window takes
/// effect immediately for every live session instead of only for new ones.
/// </para>
/// <para>
/// The refresh token itself is never stored. Only
/// <see cref="RefreshTokenHash"/> is, so a database disclosure does not hand an
/// attacker usable tokens.
/// </para>
/// </remarks>
public sealed class UserSession : AggregateRoot<Guid>, IAuditableEntity
{
    private UserSession(
        Guid id,
        Guid userId,
        string refreshTokenHash,
        DateTimeOffset issuedAt,
        DateTimeOffset expiresAt,
        string? ipAddress,
        string? userAgent)
        : base(id)
    {
        UserId = userId;
        RefreshTokenHash = refreshTokenHash;
        IssuedAt = issuedAt;
        ExpiresAt = expiresAt;
        LastSeenAt = issuedAt;
        IpAddress = ipAddress;
        UserAgent = userAgent;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private UserSession() => RefreshTokenHash = string.Empty;

    /// <summary>The signed-in user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>
    /// SHA-256 of the current refresh token, hex-encoded.
    /// </summary>
    public string RefreshTokenHash { get; private set; }

    /// <summary>
    /// Hash of the token this one replaced, kept so a replay can be recognised.
    /// </summary>
    /// <remarks>
    /// This is what makes reuse detectable rather than merely suspected. The
    /// realistic attack is a single-step replay: a token is stolen, the genuine
    /// client refreshes first and rotates it, and the attacker then presents
    /// the token it captured. Without the previous hash that presentation is
    /// indistinguishable from an unknown token, so the session would be left
    /// running for the attacker's next attempt.
    /// </remarks>
    public string? PreviousRefreshTokenHash { get; private set; }

    /// <summary>When the session began.</summary>
    public DateTimeOffset IssuedAt { get; private set; }

    /// <summary>
    /// Absolute ceiling. The session ends here regardless of activity, so a
    /// continuously active client still has to re-authenticate eventually.
    /// </summary>
    public DateTimeOffset ExpiresAt { get; private set; }

    /// <summary>
    /// Last time the session was used. The idle timeout is measured from here.
    /// </summary>
    public DateTimeOffset LastSeenAt { get; private set; }

    /// <summary>When the session was revoked, if it was.</summary>
    public DateTimeOffset? RevokedAt { get; private set; }

    /// <summary>Why the session was revoked, if it was.</summary>
    public SessionRevocationReason? RevocationReason { get; private set; }

    /// <summary>Client address at sign-in, for the session list.</summary>
    public string? IpAddress { get; private set; }

    /// <summary>Client user agent at sign-in, for the session list.</summary>
    public string? UserAgent { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Whether the session has been revoked.</summary>
    public bool IsRevoked => RevokedAt is not null;

    /// <summary>Opens a session.</summary>
    /// <param name="userId">The signed-in user.</param>
    /// <param name="refreshTokenHash">Hash of the issued refresh token.</param>
    /// <param name="now">Current instant.</param>
    /// <param name="absoluteLifetime">How long the session may live at most.</param>
    /// <param name="ipAddress">Client address.</param>
    /// <param name="userAgent">Client user agent.</param>
    /// <returns>The session.</returns>
    public static UserSession Open(
        Guid userId,
        string refreshTokenHash,
        DateTimeOffset now,
        TimeSpan absoluteLifetime,
        string? ipAddress,
        string? userAgent)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(refreshTokenHash);

        return new UserSession(
            Guid.CreateVersion7(),
            userId,
            refreshTokenHash,
            now,
            now.Add(absoluteLifetime),
            ipAddress,
            userAgent);
    }

    /// <summary>
    /// Whether the session may still be used.
    /// </summary>
    /// <param name="now">Current instant.</param>
    /// <param name="idleTimeout">
    /// How long a session may go unused before it is treated as ended.
    /// </param>
    /// <returns><see langword="true"/> when the session is still valid.</returns>
    public bool IsActive(DateTimeOffset now, TimeSpan idleTimeout) =>
        !IsRevoked && now < ExpiresAt && now - LastSeenAt < idleTimeout;

    /// <summary>
    /// Why the session is not usable, or <see langword="null"/> when it is.
    /// </summary>
    /// <remarks>
    /// Separate from <see cref="IsActive"/> so the API can tell the client
    /// whether it was signed out for being idle — which the UI announces — or
    /// for a reason it should not explain in detail.
    /// </remarks>
    /// <param name="now">Current instant.</param>
    /// <param name="idleTimeout">The configured idle window.</param>
    /// <returns>The reason, or <see langword="null"/>.</returns>
    public SessionRevocationReason? GetInactiveReason(DateTimeOffset now, TimeSpan idleTimeout)
    {
        if (IsRevoked)
        {
            return RevocationReason ?? SessionRevocationReason.SignedOut;
        }

        if (now >= ExpiresAt)
        {
            return SessionRevocationReason.Expired;
        }

        if (now - LastSeenAt >= idleTimeout)
        {
            return SessionRevocationReason.IdleTimeout;
        }

        return null;
    }

    /// <summary>
    /// Records activity, deferring the idle timeout.
    /// </summary>
    /// <param name="now">Current instant.</param>
    public void Touch(DateTimeOffset now) => LastSeenAt = now;

    /// <summary>
    /// Replaces the refresh token with a new one.
    /// </summary>
    /// <remarks>
    /// Rotation on every refresh is what makes reuse detectable: a token that
    /// no longer matches the stored hash has either been replaced already or
    /// was stolen, and the caller revokes the session either way rather than
    /// trying to tell the two apart.
    /// </remarks>
    /// <param name="refreshTokenHash">Hash of the newly issued token.</param>
    /// <param name="now">Current instant.</param>
    public void RotateRefreshToken(string refreshTokenHash, DateTimeOffset now)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(refreshTokenHash);

        PreviousRefreshTokenHash = RefreshTokenHash;
        RefreshTokenHash = refreshTokenHash;
        LastSeenAt = now;
    }

    /// <summary>
    /// Whether a presented token is the one this session has already rotated
    /// away from.
    /// </summary>
    /// <param name="refreshTokenHash">Hash of the presented token.</param>
    /// <returns><see langword="true"/> when the token has been replayed.</returns>
    public bool IsReplayOf(string refreshTokenHash) =>
        PreviousRefreshTokenHash is not null
        && string.Equals(PreviousRefreshTokenHash, refreshTokenHash, StringComparison.Ordinal);

    /// <summary>Ends the session.</summary>
    /// <param name="now">Current instant.</param>
    /// <param name="reason">Why it ended.</param>
    public void Revoke(DateTimeOffset now, SessionRevocationReason reason)
    {
        if (IsRevoked)
        {
            return;
        }

        RevokedAt = now;
        RevocationReason = reason;
    }
}
