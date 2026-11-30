using Microsoft.AspNetCore.SignalR;
using MindOs.Service.Application.Abstractions.Realtime;
using MindOs.Service.Application.Features.Missions.Dtos;
using MindOs.Service.Application.Features.Missions.Ports;

namespace MindOs.Service.Api.Hubs;

/// <summary>
/// Pushes mission deltas through <see cref="MissionHub"/>.
/// </summary>
/// <remarks>
/// The adapter for <see cref="IMissionNotifier"/>, in the API layer because it
/// is the only place that knows SignalR exists. Handlers depend on the port, so
/// they can be tested without a hub.
/// </remarks>
internal sealed class MissionNotifier : IMissionNotifier
{
    private readonly IHubContext<MissionHub> _hub;

    public MissionNotifier(IHubContext<MissionHub> hub) => _hub = hub;

    /// <inheritdoc />
    public Task MissionPatchedAsync(MissionDto mission, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(mission);

        return Send(mission.Id, RealtimeEvents.Mission.Patch, mission);
    }

    /// <inheritdoc />
    public Task EventAppendedAsync(
        Guid missionId,
        MissionEventDto entry,
        CancellationToken cancellationToken = default) =>
        Send(missionId, RealtimeEvents.Mission.Event, entry);

    /// <inheritdoc />
    public Task MetricCapturedAsync(
        Guid missionId,
        MissionMetricDto metric,
        CancellationToken cancellationToken = default) =>
        Send(missionId, RealtimeEvents.Mission.Metric, metric);

    /// <inheritdoc />
    public Task PhaseAdvancedAsync(
        Guid missionId,
        IReadOnlyList<MissionPhaseDto> phases,
        int activePhaseIndex,
        CancellationToken cancellationToken = default) =>
        Send(
            missionId,
            RealtimeEvents.Mission.Phase,
            new { missionId, phases, activePhaseIndex });

    /// <inheritdoc />
    public Task ObjectiveChangedAsync(
        Guid missionId,
        Guid phaseId,
        MissionObjectiveDto objective,
        CancellationToken cancellationToken = default) =>
        Send(
            missionId,
            RealtimeEvents.Mission.Objective,
            new { missionId, phaseId, objective });

    /// <inheritdoc />
    public Task SignalChangedAsync(
        Guid missionId,
        MissionSignalDto signal,
        CancellationToken cancellationToken = default) =>
        Send(missionId, RealtimeEvents.Mission.Signal, signal);

    /// <summary>
    /// Sends one frame to everyone watching a mission.
    /// </summary>
    /// <remarks>
    /// The cancellation token is deliberately not forwarded. It belongs to the
    /// HTTP request that caused the change, and that request completes as soon
    /// as it has committed — passing it would cancel the push for clients that
    /// are still connected and still waiting for it.
    /// </remarks>
    private Task Send<TPayload>(Guid missionId, string eventName, TPayload payload) =>
        _hub.Clients
            .Group(MissionHub.GroupFor(missionId))
            .SendAsync(eventName, payload, CancellationToken.None);
}
