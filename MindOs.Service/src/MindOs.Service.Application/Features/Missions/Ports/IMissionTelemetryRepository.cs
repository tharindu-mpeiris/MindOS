using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Application.Features.Missions.Ports;

/// <summary>
/// Append-and-read access to a mission's log lines and gauge samples.
/// </summary>
/// <remarks>
/// One port for both because they are the same kind of thing: unbounded,
/// append-only series that belong to a mission but are not part of its
/// aggregate. Neither is ever updated, so there is no write-side beyond the
/// append.
/// </remarks>
public interface IMissionTelemetryRepository
{
    /// <summary>Stages a log line for insert.</summary>
    /// <param name="missionEvent">The entry.</param>
    void AddEvent(MissionEvent missionEvent);

    /// <summary>Stages a gauge reading for insert.</summary>
    /// <param name="sample">The sample.</param>
    void AddMetricSample(MissionMetricSample sample);

    /// <summary>
    /// Reads the most recent log lines for a mission, newest first.
    /// </summary>
    /// <param name="missionId">The mission.</param>
    /// <param name="limit">How many lines the terminal shows.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The entries.</returns>
    Task<IReadOnlyList<MissionEvent>> ListRecentEventsAsync(
        Guid missionId,
        int limit,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Reads a trailing window of gauge samples for a mission.
    /// </summary>
    /// <remarks>
    /// Returns the window per gauge rather than the last N overall, so a gauge
    /// sampled rarely is not pushed out of the result by one sampled often —
    /// which would leave its sparkline empty while the mission ran.
    /// </remarks>
    /// <param name="missionId">The mission.</param>
    /// <param name="perKeyLimit">How many readings each sparkline draws.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The samples.</returns>
    Task<IReadOnlyList<MissionMetricSample>> ListRecentSamplesAsync(
        Guid missionId,
        int perKeyLimit,
        CancellationToken cancellationToken = default);
}
