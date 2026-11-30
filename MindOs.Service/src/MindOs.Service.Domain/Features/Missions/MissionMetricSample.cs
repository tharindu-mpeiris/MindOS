using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Missions;

/// <summary>
/// One reading of one mission gauge.
/// </summary>
/// <remarks>
/// An aggregate root of its own for the same reason as
/// <see cref="MissionEvent"/>: this is an unbounded time series, sampled
/// continuously while a mission runs, and the HUD reads a trailing window of it
/// rather than the whole history.
/// </remarks>
public sealed class MissionMetricSample : AggregateRoot<Guid>
{
    private MissionMetricSample(
        Guid id,
        Guid missionId,
        MissionMetricKey key,
        double value,
        DateTimeOffset capturedAt)
        : base(id)
    {
        MissionId = missionId;
        Key = key;
        Value = value;
        CapturedAt = capturedAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private MissionMetricSample()
    {
    }

    /// <summary>The mission this sample belongs to.</summary>
    public Guid MissionId { get; private set; }

    /// <summary>Which gauge was read.</summary>
    public MissionMetricKey Key { get; private set; }

    /// <summary>
    /// The reading. Percentage gauges are 0–100; throughput is calls per second.
    /// </summary>
    public double Value { get; private set; }

    /// <summary>When the reading was taken.</summary>
    public DateTimeOffset CapturedAt { get; private set; }

    /// <summary>Records a sample.</summary>
    /// <param name="missionId">Owning mission.</param>
    /// <param name="key">Which gauge.</param>
    /// <param name="value">The reading.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The sample.</returns>
    public static MissionMetricSample Capture(
        Guid missionId,
        MissionMetricKey key,
        double value,
        DateTimeOffset now)
    {
        // Percentage gauges are clamped at the boundary rather than trusted.
        // The HUD draws these as filled arcs, and a value outside 0-100 would
        // render as an overflowing dial rather than as obviously bad data.
        var normalized = key is MissionMetricKey.FocusIntensity or MissionMetricKey.PathConfidence
            ? Math.Clamp(value, 0, 100)
            : value;

        return new MissionMetricSample(Guid.CreateVersion7(), missionId, key, normalized, now);
    }
}
