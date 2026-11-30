using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Security;

/// <summary>
/// A third-party secret held on the user's behalf, stored encrypted.
/// </summary>
/// <remarks>
/// <para>
/// The plaintext never appears on this entity. <see cref="Ciphertext"/> holds
/// the encrypted bytes and <see cref="KeyId"/> names the key that encrypted
/// them, so keys can be rotated without re-encrypting every row at once: a
/// credential is re-wrapped the next time it is used.
/// </para>
/// <para>
/// There is deliberately no property that returns the secret. Decryption is a
/// separate infrastructure concern that takes the ciphertext and the key id,
/// which keeps the plaintext out of anything that serialises an entity.
/// </para>
/// </remarks>
public sealed class Credential : AggregateRoot<Guid>, IAuditableEntity
{
    private Credential(
        Guid id,
        Guid userId,
        string name,
        CredentialKind kind,
        byte[] ciphertext,
        string keyId,
        IReadOnlyList<string> scopes,
        DateTimeOffset? expiresAt)
        : base(id)
    {
        UserId = userId;
        Name = name;
        Kind = kind;
        Ciphertext = ciphertext;
        KeyId = keyId;
        Scopes = scopes;
        ExpiresAt = expiresAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private Credential()
    {
        Name = string.Empty;
        Ciphertext = [];
        KeyId = string.Empty;
        Scopes = [];
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>What the credential is for.</summary>
    public string Name { get; private set; }

    /// <summary>How it authenticates.</summary>
    public CredentialKind Kind { get; private set; }

    /// <summary>The encrypted secret.</summary>
    public byte[] Ciphertext { get; private set; }

    /// <summary>Which key encrypted <see cref="Ciphertext"/>.</summary>
    public string KeyId { get; private set; }

    /// <summary>What the credential is permitted to do.</summary>
    public IReadOnlyList<string> Scopes { get; private set; }

    /// <summary>When it stops working, if it expires.</summary>
    public DateTimeOffset? ExpiresAt { get; private set; }

    /// <summary>When it was last used.</summary>
    public DateTimeOffset? LastUsedAt { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Whether the credential has expired.</summary>
    /// <param name="now">Current instant.</param>
    /// <returns><see langword="true"/> when it is past its expiry.</returns>
    public bool IsExpired(DateTimeOffset now) => ExpiresAt is not null && now >= ExpiresAt.Value;

    /// <summary>Stores a credential.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="name">What it is for.</param>
    /// <param name="kind">How it authenticates.</param>
    /// <param name="ciphertext">The encrypted secret.</param>
    /// <param name="keyId">Which key encrypted it.</param>
    /// <param name="scopes">What it may do.</param>
    /// <param name="expiresAt">When it stops working.</param>
    /// <returns>The credential.</returns>
    public static Credential Create(
        Guid userId,
        string name,
        CredentialKind kind,
        byte[] ciphertext,
        string keyId,
        IReadOnlyList<string>? scopes,
        DateTimeOffset? expiresAt)
    {
        ArgumentNullException.ThrowIfNull(ciphertext);
        ArgumentException.ThrowIfNullOrWhiteSpace(keyId);

        return new Credential(
            Guid.CreateVersion7(),
            userId,
            name.Trim(),
            kind,
            ciphertext,
            keyId,
            scopes ?? [],
            expiresAt);
    }

    /// <summary>Replaces the stored secret, for a refresh or a rotation.</summary>
    /// <param name="ciphertext">The newly encrypted secret.</param>
    /// <param name="keyId">Which key encrypted it.</param>
    /// <param name="expiresAt">New expiry.</param>
    public void Rewrap(byte[] ciphertext, string keyId, DateTimeOffset? expiresAt)
    {
        ArgumentNullException.ThrowIfNull(ciphertext);
        ArgumentException.ThrowIfNullOrWhiteSpace(keyId);

        Ciphertext = ciphertext;
        KeyId = keyId;
        ExpiresAt = expiresAt;
    }

    /// <summary>Notes that the credential was used.</summary>
    /// <param name="now">Current instant.</param>
    public void RecordUse(DateTimeOffset now) => LastUsedAt = now;
}
