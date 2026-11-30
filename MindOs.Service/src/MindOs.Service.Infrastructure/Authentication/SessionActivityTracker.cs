using Microsoft.Extensions.Options;
using MindOs.Service.Application.Abstractions.Caching;
using MindOs.Service.Application.Features.Authentication;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Infrastructure.Configuration;

namespace MindOs.Service.Infrastructure.Authentication;

/// <summary>
/// Records session activity in the distributed cache.
/// </summary>
/// <remarks>
/// The entry's own time to live is the idle timeout. That makes expiry the
/// absence of the key rather than a comparison against a stored instant: a
/// session that has gone quiet simply has nothing cached, and the refresh path
/// then falls back to the stored <c>last_seen_at</c> and ends it.
/// </remarks>
internal sealed class SessionActivityTracker : ISessionActivityTracker
{
    private readonly ICacheService _cache;
    private readonly AuthenticationPolicy _policy;

    /// <summary>Initialises the tracker.</summary>
    /// <param name="cache">The distributed cache.</param>
    /// <param name="policy">Supplies the idle timeout used as the entry's lifetime.</param>
    public SessionActivityTracker(ICacheService cache, AuthenticationPolicy policy)
    {
        _cache = cache;
        _policy = policy;
    }

    /// <inheritdoc />
    public Task TouchAsync(
        Guid sessionId,
        DateTimeOffset seenAt,
        CancellationToken cancellationToken = default) =>
        _cache.SetAsync(
            CacheKeys.SessionActivity(sessionId),
            seenAt,
            // A little longer than the timeout, so a session that expires is
            // still readable once — which is what lets the refresh path report
            // "signed out for inactivity" instead of a bare rejection.
            _policy.IdleTimeout + TimeSpan.FromMinutes(1),
            cancellationToken);

    /// <inheritdoc />
    public async Task<DateTimeOffset?> GetLastSeenAsync(
        Guid sessionId,
        CancellationToken cancellationToken = default)
    {
        var seenAt = await _cache.GetAsync<DateTimeOffset?>(
            CacheKeys.SessionActivity(sessionId),
            cancellationToken);

        return seenAt;
    }

    /// <inheritdoc />
    public Task ClearAsync(Guid sessionId, CancellationToken cancellationToken = default) =>
        _cache.RemoveAsync(CacheKeys.SessionActivity(sessionId), cancellationToken);
}
