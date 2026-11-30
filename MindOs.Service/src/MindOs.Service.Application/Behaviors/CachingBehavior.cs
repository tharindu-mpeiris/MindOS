using MindOs.Service.Application.Abstractions.Caching;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Behaviors;

/// <summary>
/// Serves a query from the cache when it declares itself cacheable.
/// </summary>
/// <remarks>
/// <para>
/// Opt-in: a request that does not implement <see cref="ICacheableQuery"/>
/// passes straight through. Caching everything by reflected type and arguments
/// is how a query that grows a parameter starts serving another request's
/// answer.
/// </para>
/// <para>
/// The key is prefixed with the current user. The declared key says what the
/// query is; the prefix says whose it is, and without it one user's mission
/// list would be served to the next.
/// </para>
/// <para>
/// Only successes are cached. A not-found is usually a race with a write that
/// is about to land, and remembering it would keep answering with the stale
/// absence.
/// </para>
/// </remarks>
/// <typeparam name="TRequest">The request type.</typeparam>
/// <typeparam name="TResponse">The response type, always a <see cref="Result"/>.</typeparam>
internal sealed class CachingBehavior<TRequest, TResponse> : IPipelineBehavior<TRequest, TResponse>
    where TResponse : Result
{
    private readonly ICacheService _cache;
    private readonly ICurrentUser _currentUser;

    public CachingBehavior(ICacheService cache, ICurrentUser currentUser)
    {
        _cache = cache;
        _currentUser = currentUser;
    }

    /// <inheritdoc />
    public async Task<TResponse> HandleAsync(
        TRequest request,
        PipelineContinuation<TResponse> continuation,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(continuation);

        if (request is not ICacheableQuery cacheable || _currentUser.UserId is not { } userId)
        {
            return await continuation();
        }

        var key = CacheKeys.UserPrefix(userId) + cacheable.CacheKey;

        var cached = await _cache.GetAsync<TResponse>(key, cancellationToken);

        if (cached is not null)
        {
            return cached;
        }

        var response = await continuation();

        if (response.IsSuccess)
        {
            await _cache.SetAsync(key, response, cacheable.CacheDuration, cancellationToken);
        }

        return response;
    }
}
