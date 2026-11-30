using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication.Ports;

/// <summary>Write-side access to the <see cref="UserSession"/> aggregate.</summary>
public interface IUserSessionRepository : IRepository<UserSession, Guid>
{
    /// <summary>
    /// Finds the session whose current <em>or</em> previous refresh-token hash
    /// matches the one presented.
    /// </summary>
    /// <remarks>
    /// Both hashes are matched on purpose. A hit on the previous hash is a
    /// replay, and the caller revokes the session for it — but it has to find
    /// the session before it can revoke it, which a current-hash-only lookup
    /// would not.
    /// </remarks>
    /// <param name="refreshTokenHash">Hash of the presented token.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The session, or <see langword="null"/>.</returns>
    Task<UserSession?> FindByRefreshTokenHashAsync(
        string refreshTokenHash,
        CancellationToken cancellationToken = default);

    /// <summary>Lists a user's live sessions, most recently used first.</summary>
    /// <param name="userId">The user.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The sessions.</returns>
    Task<IReadOnlyList<UserSession>> ListActiveAsync(
        Guid userId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Revokes every one of a user's sessions except, optionally, one.
    /// </summary>
    /// <remarks>
    /// Used by "sign out everywhere" and by token-reuse detection, where every
    /// session has to go because the leaked token's family cannot be isolated.
    /// </remarks>
    /// <param name="userId">The user.</param>
    /// <param name="reason">Why they are being revoked.</param>
    /// <param name="exceptSessionId">A session to leave alone, if any.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>How many sessions were revoked.</returns>
    Task<int> RevokeAllAsync(
        Guid userId,
        SessionRevocationReason reason,
        Guid? exceptSessionId = null,
        CancellationToken cancellationToken = default);
}
