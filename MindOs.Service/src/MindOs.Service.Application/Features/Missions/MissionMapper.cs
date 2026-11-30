using MindOs.Service.Application.Features.Missions.Dtos;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Application.Features.Missions;

/// <summary>
/// Projects mission aggregates onto the HUD contracts.
/// </summary>
/// <remarks>
/// Hand-written rather than generated. The projections are not field-for-field
/// copies — elapsed time and progress are computed against the clock, and the
/// objective list is flattened out of its phase — so a mapping generator would
/// need as much configuration as this is code.
/// </remarks>
public static class MissionMapper
{
    /// <summary>
    /// Captions and units for the gauge row.
    /// </summary>
    /// <remarks>
    /// Part of the contract rather than the client's business: the gauges and
    /// what they measure are decided here, and the HUD renders what it is told.
    /// </remarks>
    public static IReadOnlyDictionary<MissionMetricKey, MetricMetaDto> MetricMeta { get; } =
        new Dictionary<MissionMetricKey, MetricMetaDto>
        {
            [MissionMetricKey.FocusIntensity] =
                new("FOCUS INTENSITY", "%", "Single-objective lock held"),
            [MissionMetricKey.PathConfidence] =
                new("PATH CONFIDENCE", "%", "Relevant routes only"),
            [MissionMetricKey.ToolThroughput] =
                new("TOOL THROUGHPUT", "/s", "Calls per second, live"),
            [MissionMetricKey.Heartbeat] =
                new("HEARTBEAT", "", "Turn latency band"),
        };

    /// <summary>Projects the mission header.</summary>
    /// <param name="mission">The mission.</param>
    /// <returns>The header.</returns>
    public static MissionDto ToDto(Mission mission)
    {
        ArgumentNullException.ThrowIfNull(mission);

        return new MissionDto(
            mission.Id,
            mission.Title,
            mission.Directive,
            mission.Scope,
            mission.Accent,
            mission.Status,
            mission.FocusLockPct,
            mission.AgentId,
            mission.SessionId,
            mission.StartedAt,
            mission.EndedAt);
    }

    /// <summary>Projects a phase, including its derived timings.</summary>
    /// <param name="phase">The phase.</param>
    /// <param name="now">Current instant, for the elapsed and progress figures.</param>
    /// <returns>The phase.</returns>
    public static MissionPhaseDto ToDto(MissionPhase phase, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(phase);

        return new MissionPhaseDto(
            phase.Id,
            phase.Key,
            phase.Label,
            phase.Title,
            phase.Ordinal,
            phase.Status,
            phase.DurationSec,
            phase.ElapsedSeconds(now),
            phase.ProgressPercent(now),
            [.. phase.Objectives.OrderBy(objective => objective.Ordinal).Select(ToDto)]);
    }

    /// <summary>Projects an objective.</summary>
    /// <param name="objective">The objective.</param>
    /// <returns>The objective.</returns>
    public static MissionObjectiveDto ToDto(MissionObjective objective)
    {
        ArgumentNullException.ThrowIfNull(objective);

        return new MissionObjectiveDto(
            objective.Id,
            objective.Label,
            objective.Ordinal,
            objective.Status);
    }

    /// <summary>Projects a signal.</summary>
    /// <param name="signal">The signal.</param>
    /// <returns>The signal.</returns>
    public static MissionSignalDto ToDto(MissionSignal signal)
    {
        ArgumentNullException.ThrowIfNull(signal);

        return new MissionSignalDto(
            signal.Id,
            signal.Key,
            signal.Label,
            signal.Group,
            signal.State,
            signal.UpdatedAt);
    }

    /// <summary>Projects a log line.</summary>
    /// <param name="missionEvent">The entry.</param>
    /// <returns>The entry.</returns>
    public static MissionEventDto ToDto(MissionEvent missionEvent)
    {
        ArgumentNullException.ThrowIfNull(missionEvent);

        return new MissionEventDto(
            missionEvent.Id,
            missionEvent.Level,
            missionEvent.Tag,
            missionEvent.Text,
            missionEvent.OccurredAt);
    }

    /// <summary>Projects the mission summary used by the list.</summary>
    /// <param name="mission">The mission.</param>
    /// <returns>The summary.</returns>
    public static MissionSummaryDto ToSummary(Mission mission)
    {
        ArgumentNullException.ThrowIfNull(mission);

        return new MissionSummaryDto(
            mission.Id,
            mission.Title,
            mission.Status,
            mission.StartedAt,
            mission.EndedAt);
    }

    /// <summary>Projects the solution-path graph.</summary>
    /// <param name="mission">The mission.</param>
    /// <returns>The graph.</returns>
    public static SolutionPathDto ToPathDto(Mission mission)
    {
        ArgumentNullException.ThrowIfNull(mission);

        return new SolutionPathDto(
            [
                .. mission.PathNodes.Select(node => new SolutionPathNodeDto(
                    node.Id,
                    node.Label,
                    node.Relevance,
                    node.Position.X,
                    node.Position.Y,
                    node.Score)),
            ],
            [
                .. mission.PathEdges.Select(edge => new SolutionPathEdgeDto(
                    edge.Id,
                    edge.SourceId,
                    edge.TargetId,
                    edge.Relevance)),
            ],
            mission.RelevantPathPercent);
    }

    /// <summary>
    /// Builds the gauge row from a mission's recent samples.
    /// </summary>
    /// <remarks>
    /// Every gauge appears, whether or not it has been sampled. A HUD that
    /// hides a gauge until its first reading would reflow the row mid-mission,
    /// so an unsampled gauge reads zero with an empty sparkline instead.
    /// </remarks>
    /// <param name="samples">Recent samples, oldest first within each key.</param>
    /// <param name="now">Current instant, used where a gauge has no readings.</param>
    /// <returns>One entry per gauge, in declaration order.</returns>
    public static IReadOnlyList<MissionMetricDto> ToMetricDtos(
        IReadOnlyList<MissionMetricSample> samples,
        DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(samples);

        var byKey = samples
            .GroupBy(sample => sample.Key)
            .ToDictionary(group => group.Key, group => group.OrderBy(s => s.CapturedAt).ToList());

        return
        [
            .. Enum.GetValues<MissionMetricKey>().Select(key =>
            {
                if (!byKey.TryGetValue(key, out var readings) || readings.Count == 0)
                {
                    return new MissionMetricDto(key, 0, [], now);
                }

                var latest = readings[^1];

                return new MissionMetricDto(
                    key,
                    latest.Value,
                    [.. readings.Select(reading => reading.Value)],
                    latest.CapturedAt);
            }),
        ];
    }
}
