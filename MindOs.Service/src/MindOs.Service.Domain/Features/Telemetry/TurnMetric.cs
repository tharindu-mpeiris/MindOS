using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Telemetry;

/// <summary>
/// Turn statistics for one user, modality and time bucket.
/// </summary>
/// <remarks>
/// A pre-aggregated rollup, written by the background worker rather than
/// computed on read. Percentile latency over a month of turns is not a query
/// worth running per dashboard load, and the raw turns are the wrong grain to
/// keep forever.
/// </remarks>
public sealed class TurnMetric : AggregateRoot<Guid>
{
    private TurnMetric(Guid id, Guid userId, DateTimeOffset bucket, SessionModality modality)
        : base(id)
    {
        UserId = userId;
        Bucket = bucket;
        Modality = modality;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private TurnMetric()
    {
    }

    /// <summary>The user these statistics are for.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Start of the bucket this rollup covers.</summary>
    public DateTimeOffset Bucket { get; private set; }

    /// <summary>
    /// Whether these are typed or spoken turns.
    /// </summary>
    /// <remarks>
    /// Never combined. Voice turns are latency-bound in a way typed turns are
    /// not, so one blended percentile would describe neither.
    /// </remarks>
    public SessionModality Modality { get; private set; }

    /// <summary>Turns in the bucket.</summary>
    public int TurnCount { get; private set; }

    /// <summary>Turns the user spoke over.</summary>
    public int Interruptions { get; private set; }

    /// <summary>Turns that failed or timed out.</summary>
    public int Failures { get; private set; }

    /// <summary>Median time to first audio.</summary>
    public int? P50FirstAudioMs { get; private set; }

    /// <summary>95th-percentile time to first audio.</summary>
    public int? P95FirstAudioMs { get; private set; }

    /// <summary>Median time to first token.</summary>
    public int? P50TimeToFirstTokenMs { get; private set; }

    /// <summary>95th-percentile time to first token.</summary>
    public int? P95TimeToFirstTokenMs { get; private set; }

    /// <summary>Tokens consumed in the bucket.</summary>
    public int TotalTokens { get; private set; }

    /// <summary>Spend in the bucket, in US dollars.</summary>
    public decimal TotalCostUsd { get; private set; }

    /// <summary>Creates an empty rollup for a bucket.</summary>
    /// <param name="userId">The user.</param>
    /// <param name="bucket">Start of the bucket.</param>
    /// <param name="modality">Typed or spoken.</param>
    /// <returns>The rollup.</returns>
    public static TurnMetric ForBucket(Guid userId, DateTimeOffset bucket, SessionModality modality) =>
        new(Guid.CreateVersion7(), userId, bucket, modality);

    /// <summary>Replaces the rollup's figures with a freshly computed set.</summary>
    /// <param name="turnCount">Turns in the bucket.</param>
    /// <param name="interruptions">Turns interrupted.</param>
    /// <param name="failures">Turns that failed.</param>
    /// <param name="totalTokens">Tokens consumed.</param>
    /// <param name="totalCostUsd">Spend.</param>
    public void SetCounts(
        int turnCount,
        int interruptions,
        int failures,
        int totalTokens,
        decimal totalCostUsd)
    {
        TurnCount = turnCount;
        Interruptions = interruptions;
        Failures = failures;
        TotalTokens = totalTokens;
        TotalCostUsd = totalCostUsd;
    }

    /// <summary>Replaces the rollup's latency percentiles.</summary>
    /// <param name="p50FirstAudioMs">Median time to first audio.</param>
    /// <param name="p95FirstAudioMs">95th-percentile time to first audio.</param>
    /// <param name="p50TimeToFirstTokenMs">Median time to first token.</param>
    /// <param name="p95TimeToFirstTokenMs">95th-percentile time to first token.</param>
    public void SetLatencies(
        int? p50FirstAudioMs,
        int? p95FirstAudioMs,
        int? p50TimeToFirstTokenMs,
        int? p95TimeToFirstTokenMs)
    {
        P50FirstAudioMs = p50FirstAudioMs;
        P95FirstAudioMs = p95FirstAudioMs;
        P50TimeToFirstTokenMs = p50TimeToFirstTokenMs;
        P95TimeToFirstTokenMs = p95TimeToFirstTokenMs;
    }
}
