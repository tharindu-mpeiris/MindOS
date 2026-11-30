using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Identity;

/// <summary>
/// A link between a <see cref="User"/> and one external identity provider,
/// holding the tokens that provider issued.
/// </summary>
/// <remarks>
/// Part of the <see cref="User"/> aggregate rather than an aggregate of its own:
/// an account has no meaning without the user it identifies, and linking or
/// unlinking one is a change to that user's identity.
/// </remarks>
public sealed class UserAccount : Entity<Guid>, IAuditableEntity
{
    private UserAccount(
        Guid id,
        Guid userId,
        AuthProvider provider,
        string externalId)
        : base(id)
    {
        UserId = userId;
        Provider = provider;
        ExternalId = externalId;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private UserAccount()
    {
        ExternalId = string.Empty;
    }

    /// <summary>The user this account identifies.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Which provider issued it.</summary>
    public AuthProvider Provider { get; private set; }

    /// <summary>
    /// The provider's own identifier for the user — the OIDC <c>sub</c> claim.
    /// </summary>
    /// <remarks>
    /// Matched on together with <see cref="Provider"/>, never on email. An email
    /// can change or be reassigned at the provider; <c>sub</c> is stable, which
    /// is what makes it safe to use as the account's identity.
    /// </remarks>
    public string ExternalId { get; private set; }

    /// <summary>The provider's access token, when one was issued.</summary>
    public string? AccessToken { get; private set; }

    /// <summary>The provider's refresh token, when one was issued.</summary>
    public string? RefreshToken { get; private set; }

    /// <summary>The provider's id token, when one was issued.</summary>
    public string? IdToken { get; private set; }

    /// <summary>When <see cref="AccessToken"/> expires.</summary>
    public DateTimeOffset? AccessTokenExpiresAt { get; private set; }

    /// <summary>When <see cref="RefreshToken"/> expires.</summary>
    public DateTimeOffset? RefreshTokenExpiresAt { get; private set; }

    /// <summary>Scopes the provider granted, space-separated as issued.</summary>
    public string? Scope { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Links a provider account to a user.</summary>
    /// <param name="userId">The user.</param>
    /// <param name="provider">The provider.</param>
    /// <param name="externalId">The provider's subject identifier.</param>
    /// <returns>The link.</returns>
    internal static UserAccount Link(Guid userId, AuthProvider provider, string externalId) =>
        new(Guid.CreateVersion7(), userId, provider, externalId);

    /// <summary>
    /// Replaces the stored provider tokens after a sign-in or refresh.
    /// </summary>
    /// <param name="accessToken">The access token, if issued.</param>
    /// <param name="refreshToken">
    /// The refresh token, if issued. A provider that omits it on a repeat
    /// sign-in must not blank the one already held, so a null is ignored.
    /// </param>
    /// <param name="idToken">The id token, if issued.</param>
    /// <param name="accessTokenExpiresAt">Access token expiry.</param>
    /// <param name="refreshTokenExpiresAt">Refresh token expiry.</param>
    /// <param name="scope">Granted scopes.</param>
    internal void StoreTokens(
        string? accessToken,
        string? refreshToken,
        string? idToken,
        DateTimeOffset? accessTokenExpiresAt,
        DateTimeOffset? refreshTokenExpiresAt,
        string? scope)
    {
        AccessToken = accessToken;
        IdToken = idToken;
        AccessTokenExpiresAt = accessTokenExpiresAt;
        Scope = scope;

        // Google only returns a refresh token on the first consent. Overwriting
        // with null on every later sign-in would lose the ability to refresh.
        if (refreshToken is not null)
        {
            RefreshToken = refreshToken;
            RefreshTokenExpiresAt = refreshTokenExpiresAt;
        }
    }
}
