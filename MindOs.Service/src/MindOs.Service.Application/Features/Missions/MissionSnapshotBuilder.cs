using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Authentication;
using MindOs.Service.Application.Features.Missions.Dtos;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Application.Features.Missions;

/// <summary>
/// Assembles the complete HUD snapshot for a mission.
/// </summary>
/// <remarks>
/// A single place that joins the aggregate with its telemetry, because both the
/// create command and the snapshot query need the same result and the client
/// must never assemble it itself. The previous API had the same arrangement for
/// the same reason.
/// </remarks>
public interface IMissionSnapshotBuilder
{
    /// <summary>Builds the snapshot.</summary>
    /// <param name="mission">The mission, with its phases and path loaded.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The snapshot.</returns>
    Task<MissionSnapshotDto> BuildAsync(Mission mission, CancellationToken cancellationToken = default);
}

/// <inheritdoc />
internal sealed class MissionSnapshotBuilder : IMissionSnapshotBuilder
{
    /// <summary>How many log lines the terminal holds.</summary>
    /// <remarks>
    /// Enough to fill the panel and scroll a little. The terminal is a live
    /// tail, not an archive — the full history is queried separately when
    /// somebody wants it.
    /// </remarks>
    private const int TerminalLineCount = 50;

    /// <summary>How many readings each sparkline draws.</summary>
    private const int SparklinePointCount = 24;

    private readonly IMissionTelemetryRepository _telemetry;
    private readonly IDateTimeProvider _clock;
    private readonly UserProvisioningPolicy _provisioning;

    public MissionSnapshotBuilder(
        IMissionTelemetryRepository telemetry,
        IDateTimeProvider clock,
        UserProvisioningPolicy provisioning)
    {
        _telemetry = telemetry;
        _clock = clock;
        _provisioning = provisioning;
    }

    /// <inheritdoc />
    public async Task<MissionSnapshotDto> BuildAsync(
        Mission mission,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(mission);

        var now = _clock.UtcNow;

        var events = await _telemetry.ListRecentEventsAsync(
            mission.Id,
            TerminalLineCount,
            cancellationToken);

        var samples = await _telemetry.ListRecentSamplesAsync(
            mission.Id,
            SparklinePointCount,
            cancellationToken);

        var phases = mission.Phases
            .OrderBy(phase => phase.Ordinal)
            .Select(phase => MissionMapper.ToDto(phase, now))
            .ToList();

        return new MissionSnapshotDto(
            MissionMapper.ToDto(mission),
            BuildIdentity(mission),
            phases,
            mission.ActivePhaseIndex,
            MissionMapper.ToMetricDtos(samples, now),
            [.. mission.Signals.Select(MissionMapper.ToDto)],
            [.. events.Select(MissionMapper.ToDto)],
            MissionMapper.ToPathDto(mission),
            mission.UptimeSeconds(now));
    }

    /// <summary>
    /// Builds the identity block for the left rail.
    /// </summary>
    /// <remarks>
    /// Derived from the mission and configuration for now. When the agent slice
    /// lands this reads the assigned agent's name, model and tool allowance
    /// instead; the shape it returns does not change, so the HUD does not.
    /// </remarks>
    private AgentIdentityDto BuildIdentity(Mission mission) =>
        new(
            mission.AgentId is null ? "MINDOS" : "MINDOS-A",
            [
                new AgentSpecDto("MODEL", _provisioning.ChatModel),
                new AgentSpecDto("MODE", mission.AgentId is null ? "DIRECT" : "AGENT"),
                new AgentSpecDto("FOCUS", $"{mission.FocusLockPct:0}% LOCK"),
                new AgentSpecDto("ROUTES", $"{mission.RelevantPathPercent:0}% RELEVANT"),
            ]);
}
