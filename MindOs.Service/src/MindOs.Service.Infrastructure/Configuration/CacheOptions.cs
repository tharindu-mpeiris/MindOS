using System.ComponentModel.DataAnnotations;

namespace MindOs.Service.Infrastructure.Configuration;

/// <summary>Redis connection and cache policy.</summary>
public sealed class CacheOptions
{
    /// <summary>Configuration section name.</summary>
    public const string SectionName = "Cache";

    /// <summary>Redis connection string.</summary>
    [Required(AllowEmptyStrings = false)]
    public string ConnectionString { get; init; } = string.Empty;

    /// <summary>
    /// Prefix on every key this service writes.
    /// </summary>
    /// <remarks>
    /// Namespaces the instance so a shared Redis can serve more than one
    /// environment, and makes prefix eviction safe — a flush scoped to this
    /// prefix cannot reach another service's keys.
    /// </remarks>
    public string InstanceName { get; init; } = "mindos:";

    /// <summary>Time to live applied when a caller does not specify one.</summary>
    public TimeSpan DefaultExpiration { get; init; } = TimeSpan.FromMinutes(5);
}
