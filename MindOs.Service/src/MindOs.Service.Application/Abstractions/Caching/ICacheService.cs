namespace MindOs.Service.Application.Abstractions.Caching;

/// <summary>
/// Distributed cache, backed by Redis.
/// </summary>
/// <remarks>
/// An abstraction rather than a direct <c>IDistributedCache</c> dependency for
/// two reasons: handlers stay unit-testable without a Redis instance, and
/// serialisation plus the cache-aside dance live in one implementation instead
/// of being re-typed at every call site.
/// </remarks>
public interface ICacheService
{
    /// <summary>Reads an entry.</summary>
    /// <typeparam name="TValue">The cached type.</typeparam>
    /// <param name="key">Cache key.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The value, or <see langword="null"/> on a miss.</returns>
    Task<TValue?> GetAsync<TValue>(string key, CancellationToken cancellationToken = default);

    /// <summary>Writes an entry.</summary>
    /// <typeparam name="TValue">The cached type.</typeparam>
    /// <param name="key">Cache key.</param>
    /// <param name="value">The value.</param>
    /// <param name="expiration">Time to live; the configured default when omitted.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the entry is written.</returns>
    Task SetAsync<TValue>(
        string key,
        TValue value,
        TimeSpan? expiration = null,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Returns the cached value, or produces it with <paramref name="factory"/>
    /// and caches that.
    /// </summary>
    /// <remarks>
    /// The one method most call sites should use: it is the whole cache-aside
    /// pattern, so no handler re-implements get-miss-create-set and no handler
    /// forgets the set.
    /// </remarks>
    /// <typeparam name="TValue">The cached type.</typeparam>
    /// <param name="key">Cache key.</param>
    /// <param name="factory">Produces the value on a miss.</param>
    /// <param name="expiration">Time to live; the configured default when omitted.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The cached or freshly produced value.</returns>
    Task<TValue> GetOrCreateAsync<TValue>(
        string key,
        Func<CancellationToken, Task<TValue>> factory,
        TimeSpan? expiration = null,
        CancellationToken cancellationToken = default);

    /// <summary>Evicts one entry.</summary>
    /// <param name="key">Cache key.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the entry is gone.</returns>
    Task RemoveAsync(string key, CancellationToken cancellationToken = default);

    /// <summary>
    /// Evicts every entry whose key starts with <paramref name="prefix"/>.
    /// </summary>
    /// <remarks>
    /// How a write invalidates the reads it affects: a mission mutation evicts
    /// <c>mission:{id}:</c> and every projection under it, without having to
    /// know which ones exist.
    /// </remarks>
    /// <param name="prefix">Key prefix.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the entries are gone.</returns>
    Task RemoveByPrefixAsync(string prefix, CancellationToken cancellationToken = default);
}
