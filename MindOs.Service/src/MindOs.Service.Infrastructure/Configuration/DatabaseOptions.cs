using System.ComponentModel.DataAnnotations;

namespace MindOs.Service.Infrastructure.Configuration;

/// <summary>PostgreSQL connection and resilience settings.</summary>
public sealed class DatabaseOptions
{
    /// <summary>Configuration section name.</summary>
    public const string SectionName = "Database";

    /// <summary>Npgsql connection string.</summary>
    [Required(AllowEmptyStrings = false)]
    public string ConnectionString { get; init; } = string.Empty;

    /// <summary>How many times a transient failure is retried.</summary>
    public int MaxRetryCount { get; init; } = 3;

    /// <summary>Longest a single command may run.</summary>
    public TimeSpan CommandTimeout { get; init; } = TimeSpan.FromSeconds(30);

    /// <summary>
    /// Whether EF logs parameter values and shows them in exception messages.
    /// </summary>
    /// <remarks>
    /// Off by default and must stay off outside development: parameters carry
    /// note bodies, transcripts and token hashes, and this would put them in
    /// the logs.
    /// </remarks>
    public bool EnableSensitiveDataLogging { get; init; }

    /// <summary>
    /// Whether EF runs its model and query correctness checks.
    /// </summary>
    /// <remarks>
    /// Useful in development, where it turns a silently client-evaluated query
    /// into a thrown error. It costs per-query work, so it is not on in
    /// production.
    /// </remarks>
    public bool EnableDetailedErrors { get; init; }
}
