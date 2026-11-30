using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Identity;

/// <summary>
/// A person who signs in and owns content.
/// </summary>
/// <remarks>
/// <para>
/// The aggregate covers identity only: the profile, the linked provider
/// accounts and the settings row. It deliberately has no navigation to notes,
/// chats, missions or the other twenty owned tables. Those are separate
/// aggregates that reference <see cref="Entity{TId}.Id"/>, because loading a
/// user should never be able to drag the user's entire corpus into memory —
/// which the legacy Prisma model, with twenty-one relations on <c>User</c>,
/// made a single <c>include</c> away.
/// </para>
/// <para>
/// Identifiers are UUID v7: time-ordered, so inserts land at the end of the
/// primary-key index instead of scattering across it the way v4 does.
/// </para>
/// </remarks>
public sealed class User : AggregateRoot<Guid>, IAuditableEntity
{
    private readonly List<UserAccount> _accounts = [];

    private User(Guid id, Email email, string? name, string? image)
        : base(id)
    {
        Email = email;
        Name = name;
        Image = image;
        Role = UserRole.User;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private User() => Email = null!;

    /// <summary>The user's validated, normalised email address.</summary>
    public Email Email { get; private set; }

    /// <summary>Display name, as supplied by the provider.</summary>
    public string? Name { get; private set; }

    /// <summary>Avatar URL, as supplied by the provider.</summary>
    public string? Image { get; private set; }

    /// <summary>Whether the address has been confirmed.</summary>
    public bool EmailVerified { get; private set; }

    /// <summary>What the user is permitted to do.</summary>
    public UserRole Role { get; private set; }

    /// <summary>The user's preferences. Always present.</summary>
    public UserSettings Settings { get; private set; } = null!;

    /// <summary>The external provider accounts linked to this user.</summary>
    public IReadOnlyList<UserAccount> Accounts => _accounts.AsReadOnly();

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>
    /// Creates a user from a successful external sign-in, with their settings
    /// row and the provider link already in place.
    /// </summary>
    /// <param name="email">The address asserted by the provider.</param>
    /// <param name="name">Display name from the provider.</param>
    /// <param name="image">Avatar URL from the provider.</param>
    /// <param name="provider">Which provider authenticated them.</param>
    /// <param name="externalId">The provider's subject identifier.</param>
    /// <param name="emailVerified">
    /// Whether the provider vouched for the address. Sign-in refuses to
    /// provision on an unverified one, so this is true on that path; it stays a
    /// parameter because trusting it unconditionally would let a provider that
    /// does not verify addresses hand over an unverified one.
    /// </param>
    /// <param name="defaultChatModel">Configured default conversational model.</param>
    /// <returns>The user.</returns>
    public static User CreateFromExternalSignIn(
        Email email,
        string? name,
        string? image,
        AuthProvider provider,
        string externalId,
        bool emailVerified,
        string defaultChatModel)
    {
        ArgumentNullException.ThrowIfNull(email);
        ArgumentException.ThrowIfNullOrWhiteSpace(externalId);
        ArgumentException.ThrowIfNullOrWhiteSpace(defaultChatModel);

        var user = new User(Guid.CreateVersion7(), email, name, image)
        {
            EmailVerified = emailVerified,
        };

        user.Settings = UserSettings.CreateDefault(user.Id, defaultChatModel);
        user._accounts.Add(UserAccount.Link(user.Id, provider, externalId));

        return user;
    }

    /// <summary>Finds the link for a provider, if this user has one.</summary>
    /// <param name="provider">The provider.</param>
    /// <param name="externalId">The provider's subject identifier.</param>
    /// <returns>The link, or <see langword="null"/>.</returns>
    public UserAccount? FindAccount(AuthProvider provider, string externalId) =>
        _accounts.Find(a => a.Provider == provider &&
                            string.Equals(a.ExternalId, externalId, StringComparison.Ordinal));

    /// <summary>
    /// Records a sign-in through a provider, linking the account on first use
    /// and refreshing the stored tokens on every use.
    /// </summary>
    /// <param name="provider">The provider.</param>
    /// <param name="externalId">The provider's subject identifier.</param>
    /// <param name="accessToken">The access token, if issued.</param>
    /// <param name="refreshToken">The refresh token, if issued.</param>
    /// <param name="idToken">The id token, if issued.</param>
    /// <param name="accessTokenExpiresAt">Access token expiry.</param>
    /// <param name="refreshTokenExpiresAt">Refresh token expiry.</param>
    /// <param name="scope">Granted scopes.</param>
    /// <returns>The account that was linked or updated.</returns>
    public UserAccount RecordSignIn(
        AuthProvider provider,
        string externalId,
        string? accessToken,
        string? refreshToken,
        string? idToken,
        DateTimeOffset? accessTokenExpiresAt,
        DateTimeOffset? refreshTokenExpiresAt,
        string? scope)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(externalId);

        var account = FindAccount(provider, externalId);

        if (account is null)
        {
            // A second provider for an address that already has a user: link it
            // rather than creating a duplicate user, so signing in with Google
            // and with Microsoft on one address reaches the same content.
            account = UserAccount.Link(Id, provider, externalId);
            _accounts.Add(account);
        }

        account.StoreTokens(
            accessToken,
            refreshToken,
            idToken,
            accessTokenExpiresAt,
            refreshTokenExpiresAt,
            scope);

        return account;
    }

    /// <summary>Updates the profile fields a provider supplies.</summary>
    /// <param name="name">Display name, or null to leave unchanged.</param>
    /// <param name="image">Avatar URL, or null to leave unchanged.</param>
    public void UpdateProfile(string? name, string? image)
    {
        if (!string.IsNullOrWhiteSpace(name))
        {
            Name = name;
        }

        if (!string.IsNullOrWhiteSpace(image))
        {
            Image = image;
        }
    }

    /// <summary>Marks the email address as confirmed.</summary>
    public void MarkEmailVerified() => EmailVerified = true;

    /// <summary>Changes what the user is permitted to do.</summary>
    /// <param name="role">The new role.</param>
    public void ChangeRole(UserRole role) => Role = role;
}
