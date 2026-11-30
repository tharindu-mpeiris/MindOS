using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Identity;

/// <summary>
/// A short-lived, single-use token sent out of band — to confirm an email
/// address or to complete a sign-in link.
/// </summary>
/// <remarks>
/// Not tied to a user by foreign key. The token is issued against an
/// <see cref="Identifier"/> (normally an email address) which may not have a
/// user yet, which is exactly the case when the token is what creates one.
/// </remarks>
public sealed class VerificationToken : AggregateRoot<Guid>, IAuditableEntity
{
    private VerificationToken(
        Guid id,
        string identifier,
        string valueHash,
        DateTimeOffset expiresAt)
        : base(id)
    {
        Identifier = identifier;
        ValueHash = valueHash;
        ExpiresAt = expiresAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private VerificationToken()
    {
        Identifier = string.Empty;
        ValueHash = string.Empty;
    }

    /// <summary>What the token verifies, normally an email address.</summary>
    public string Identifier { get; private set; }

    /// <summary>
    /// SHA-256 of the issued token, hex-encoded.
    /// </summary>
    /// <remarks>
    /// The token itself is never stored, for the same reason a password is not:
    /// a database disclosure would otherwise hand over working sign-in links.
    /// </remarks>
    public string ValueHash { get; private set; }

    /// <summary>When the token stops being accepted.</summary>
    public DateTimeOffset ExpiresAt { get; private set; }

    /// <summary>When the token was redeemed, if it has been.</summary>
    public DateTimeOffset? ConsumedAt { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Issues a token.</summary>
    /// <param name="identifier">What it verifies.</param>
    /// <param name="valueHash">Hash of the issued token.</param>
    /// <param name="now">Current instant.</param>
    /// <param name="lifetime">How long it stays valid.</param>
    /// <returns>The token.</returns>
    public static VerificationToken Issue(
        string identifier,
        string valueHash,
        DateTimeOffset now,
        TimeSpan lifetime)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(identifier);
        ArgumentException.ThrowIfNullOrWhiteSpace(valueHash);

        return new VerificationToken(
            Guid.CreateVersion7(),
            identifier.Trim().ToLowerInvariant(),
            valueHash,
            now.Add(lifetime));
    }

    /// <summary>Whether the token can still be redeemed.</summary>
    /// <param name="now">Current instant.</param>
    /// <returns><see langword="true"/> when it is unused and unexpired.</returns>
    public bool IsRedeemable(DateTimeOffset now) => ConsumedAt is null && now < ExpiresAt;

    /// <summary>
    /// Marks the token used.
    /// </summary>
    /// <remarks>
    /// Recorded rather than deleted so a second presentation can be told apart
    /// from a token that never existed — the first is a replay worth noticing.
    /// </remarks>
    /// <param name="now">Current instant.</param>
    public void Consume(DateTimeOffset now) => ConsumedAt ??= now;
}
