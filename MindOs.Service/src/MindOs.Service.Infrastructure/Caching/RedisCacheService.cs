using System.Text.Json;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MindOs.Service.Application.Abstractions.Caching;
using MindOs.Service.Infrastructure.Configuration;
using StackExchange.Redis;

namespace MindOs.Service.Infrastructure.Caching;

/// <summary>
/// Redis-backed <see cref="ICacheService"/>.
/// </summary>
/// <remarks>
/// <para>
/// A cache miss must never fail a request. Every operation here catches
/// connection faults, logs them and behaves as though the entry were absent, so
/// Redis going away degrades the service to uncached rather than down.
/// </para>
/// <para>
/// Prefix eviction needs <see cref="IConnectionMultiplexer"/> rather than
/// <see cref="IDistributedCache"/>, which has no way to enumerate keys. The
/// scan is server-side and cursored, so it does not block Redis the way
/// <c>KEYS</c> would.
/// </para>
/// </remarks>
internal sealed partial class RedisCacheService : ICacheService
{
    private static readonly JsonSerializerOptions SerializerOptions = new(JsonSerializerDefaults.Web);

    private readonly IDistributedCache _cache;
    private readonly IConnectionMultiplexer _connection;
    private readonly CacheOptions _options;
    private readonly ILogger<RedisCacheService> _logger;

    /// <summary>Initialises the cache service.</summary>
    /// <param name="cache">The distributed cache.</param>
    /// <param name="connection">The Redis connection, for prefix eviction.</param>
    /// <param name="options">Cache configuration.</param>
    /// <param name="logger">Log sink.</param>
    public RedisCacheService(
        IDistributedCache cache,
        IConnectionMultiplexer connection,
        IOptions<CacheOptions> options,
        ILogger<RedisCacheService> logger)
    {
        ArgumentNullException.ThrowIfNull(options);

        _cache = cache;
        _connection = connection;
        _options = options.Value;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<TValue?> GetAsync<TValue>(string key, CancellationToken cancellationToken = default)
    {
        try
        {
            var payload = await _cache.GetStringAsync(Qualify(key), cancellationToken);

            return payload is null
                ? default
                : JsonSerializer.Deserialize<TValue>(payload, SerializerOptions);
        }
        catch (Exception exception) when (IsCacheFault(exception))
        {
            LogDegraded(exception, key);
            return default;
        }
    }

    /// <inheritdoc />
    public async Task SetAsync<TValue>(
        string key,
        TValue value,
        TimeSpan? expiration = null,
        CancellationToken cancellationToken = default)
    {
        try
        {
            var payload = JsonSerializer.Serialize(value, SerializerOptions);

            await _cache.SetStringAsync(
                Qualify(key),
                payload,
                new DistributedCacheEntryOptions
                {
                    AbsoluteExpirationRelativeToNow = expiration ?? _options.DefaultExpiration,
                },
                cancellationToken);
        }
        catch (Exception exception) when (IsCacheFault(exception))
        {
            LogDegraded(exception, key);
        }
    }

    /// <inheritdoc />
    public async Task<TValue> GetOrCreateAsync<TValue>(
        string key,
        Func<CancellationToken, Task<TValue>> factory,
        TimeSpan? expiration = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(factory);

        var cached = await GetAsync<TValue>(key, cancellationToken);

        if (cached is not null)
        {
            return cached;
        }

        var produced = await factory(cancellationToken);

        // A null result is not cached. Caching absence needs a sentinel to
        // distinguish "known to be missing" from "not looked up", and nothing
        // here needs that distinction enough to pay for it.
        if (produced is not null)
        {
            await SetAsync(key, produced, expiration, cancellationToken);
        }

        return produced;
    }

    /// <inheritdoc />
    public async Task RemoveAsync(string key, CancellationToken cancellationToken = default)
    {
        try
        {
            await _cache.RemoveAsync(Qualify(key), cancellationToken);
        }
        catch (Exception exception) when (IsCacheFault(exception))
        {
            LogDegraded(exception, key);
        }
    }

    /// <inheritdoc />
    public async Task RemoveByPrefixAsync(string prefix, CancellationToken cancellationToken = default)
    {
        try
        {
            var qualified = Qualify(prefix);

            foreach (var endpoint in _connection.GetEndPoints())
            {
                var server = _connection.GetServer(endpoint);

                // Replicas mirror the primary, so deleting through them would
                // fail; and a cluster reports every node here.
                if (server.IsReplica || !server.IsConnected)
                {
                    continue;
                }

                var database = _connection.GetDatabase();

                await foreach (var key in server
                    .KeysAsync(database.Database, pattern: $"{qualified}*")
                    .WithCancellation(cancellationToken))
                {
                    await database.KeyDeleteAsync(key);
                }
            }
        }
        catch (Exception exception) when (IsCacheFault(exception))
        {
            LogDegraded(exception, prefix);
        }
    }

    private static bool IsCacheFault(Exception exception) =>
        exception is RedisException
            or RedisTimeoutException
            or TimeoutException
            or JsonException
            or InvalidOperationException;

    private string Qualify(string key) => $"{_options.InstanceName}{key}";

    /// <remarks>
    /// Source-generated rather than a <c>LogWarning</c> call: the message
    /// template is parsed at compile time and the arguments are not boxed, so a
    /// cache outage that fires this on every request does not also allocate on
    /// every request.
    /// </remarks>
    [LoggerMessage(
        EventId = 1000,
        Level = LogLevel.Warning,
        Message = "Cache unavailable for key {CacheKey}; continuing without it.")]
    private partial void LogDegraded(Exception exception, string cacheKey);
}
