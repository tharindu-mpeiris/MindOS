namespace MindOs.Service.Application.Features.Authentication.Ports;

/// <summary>
/// Records when a session was last used, for the idle timeout.
/// </summary>
/// <remarks>
/// <para>
/// Backed by Redis rather than the sessions table. Every authenticated request
/// is activity, so persisting it would mean a row update per request — the
/// single most expensive thing the API could do on its hottest path, to
/// maintain a value that only matters to the minute.
/// </para>
/// <para>
/// The cached instant is therefore the authority while it is present, and the
/// stored <c>last_seen_at</c> is the fallback. It is written through to the
/// database on refresh, which happens about as often as the access token
/// expires, so a cache loss costs at most one access-token lifetime of
/// recorded activity.
/// </para>
/// </remarks>
public interface ISessionActivityTracker
{
    /// <summary>Records that a session was just used.</summary>
    /// <param name="sessionId">The session.</param>
    /// <param name="seenAt">When it was used.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the activity is recorded.</returns>
    Task TouchAsync(Guid sessionId, DateTimeOffset seenAt, CancellationToken cancellationToken = default);

    /// <summary>
    /// Reads the last recorded activity, or <see langword="null"/> when nothing
    /// is cached and the caller should fall back to the stored value.
    /// </summary>
    /// <param name="sessionId">The session.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The instant, or <see langword="null"/>.</returns>
    Task<DateTimeOffset?> GetLastSeenAsync(Guid sessionId, CancellationToken cancellationToken = default);

    /// <summary>Forgets a session's activity, on sign-out or revocation.</summary>
    /// <param name="sessionId">The session.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the entry is gone.</returns>
    Task ClearAsync(Guid sessionId, CancellationToken cancellationToken = default);
}
