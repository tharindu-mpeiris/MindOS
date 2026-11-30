using MindOs.Service.Application.Features.Missions.Dtos;

namespace MindOs.Service.Application.Features.Missions.Ports;

/// <summary>
/// Pushes mission changes to the clients watching one.
/// </summary>
/// <remarks>
/// <para>
/// A port, so handlers can be tested without a hub, and so the application
/// layer never references SignalR. The implementation lives in the API layer
/// alongside the hub itself.
/// </para>
/// <para>
/// Every method here corresponds to one of the realtime event names in
/// <c>RealtimeEvents.Mission</c>. The snapshot is pushed once on connect;
/// everything after it is a delta, so moving one gauge does not resend a
/// mission.
/// </para>
/// </remarks>
public interface IMissionNotifier
{
    /// <summary>Pushes the mission header after its fields changed.</summary>
    /// <param name="mission">The updated header.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the frame is sent.</returns>
    Task MissionPatchedAsync(MissionDto mission, CancellationToken cancellationToken = default);

    /// <summary>Pushes one terminal-log line.</summary>
    /// <param name="missionId">The mission.</param>
    /// <param name="entry">The line.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the frame is sent.</returns>
    Task EventAppendedAsync(
        Guid missionId,
        MissionEventDto entry,
        CancellationToken cancellationToken = default);

    /// <summary>Pushes one gauge reading.</summary>
    /// <param name="missionId">The mission.</param>
    /// <param name="metric">The reading, with its trailing window.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the frame is sent.</returns>
    Task MetricCapturedAsync(
        Guid missionId,
        MissionMetricDto metric,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Pushes the whole pipeline after it advanced.
    /// </summary>
    /// <remarks>
    /// The pipeline rather than the one phase that changed: advancing closes
    /// one phase and opens the next, so two rows move and the index shifts.
    /// Sending both halves separately would let the HUD paint a frame with no
    /// active phase at all.
    /// </remarks>
    /// <param name="missionId">The mission.</param>
    /// <param name="phases">The pipeline, in order.</param>
    /// <param name="activePhaseIndex">Index of the active phase, or -1.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the frame is sent.</returns>
    Task PhaseAdvancedAsync(
        Guid missionId,
        IReadOnlyList<MissionPhaseDto> phases,
        int activePhaseIndex,
        CancellationToken cancellationToken = default);

    /// <summary>Pushes one objective that changed status.</summary>
    /// <param name="missionId">The mission.</param>
    /// <param name="phaseId">The phase it belongs to.</param>
    /// <param name="objective">The objective.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the frame is sent.</returns>
    Task ObjectiveChangedAsync(
        Guid missionId,
        Guid phaseId,
        MissionObjectiveDto objective,
        CancellationToken cancellationToken = default);

    /// <summary>Pushes one signal that changed state.</summary>
    /// <param name="missionId">The mission.</param>
    /// <param name="signal">The signal.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the frame is sent.</returns>
    Task SignalChangedAsync(
        Guid missionId,
        MissionSignalDto signal,
        CancellationToken cancellationToken = default);
}
