using Microsoft.Extensions.Logging;
using MindOs.Service.Application.Abstractions.Caching;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Missions.Dtos;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Application.Features.Missions.Commands;

/// <summary>
/// Closes the active phase and opens the next, completing the mission when the
/// pipeline is exhausted.
/// </summary>
/// <param name="MissionId">The mission.</param>
/// <param name="Complete">
/// <see langword="true"/> marks the active phase done, <see langword="false"/>
/// marks it skipped.
/// </param>
public sealed record AdvanceMissionCommand(Guid MissionId, bool Complete = true)
    : ICommand<IReadOnlyList<MissionPhaseDto>>;

/// <summary>Handles <see cref="AdvanceMissionCommand"/>.</summary>
internal sealed partial class AdvanceMissionHandler
    : ICommandHandler<AdvanceMissionCommand, IReadOnlyList<MissionPhaseDto>>
{
    private readonly IMissionRepository _missions;
    private readonly IMissionTelemetryRepository _telemetry;
    private readonly IMissionNotifier _notifier;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly IDateTimeProvider _clock;
    private readonly ICacheService _cache;
    private readonly ILogger<AdvanceMissionHandler> _logger;

    public AdvanceMissionHandler(
        IMissionRepository missions,
        IMissionTelemetryRepository telemetry,
        IMissionNotifier notifier,
        IUnitOfWork unitOfWork,
        ICurrentUser currentUser,
        IDateTimeProvider clock,
        ICacheService cache,
        ILogger<AdvanceMissionHandler> logger)
    {
        _missions = missions;
        _telemetry = telemetry;
        _notifier = notifier;
        _unitOfWork = unitOfWork;
        _currentUser = currentUser;
        _clock = clock;
        _cache = cache;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<Result<IReadOnlyList<MissionPhaseDto>>> HandleAsync(
        AdvanceMissionCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var userId = _currentUser.RequireUserId();
        var now = _clock.UtcNow;

        var loaded = await _missions.LoadForUserAsync(command.MissionId, userId, cancellationToken);

        if (loaded.IsFailure)
        {
            return Result.Failure<IReadOnlyList<MissionPhaseDto>>(loaded.Error);
        }

        var mission = loaded.Value;
        // Captured before the advance, because advancing is what closes it.
        var closing = mission.ActivePhase;

        var advanced = mission.Advance(command.Complete, now);

        if (advanced.IsFailure)
        {
            return Result.Failure<IReadOnlyList<MissionPhaseDto>>(advanced.Error);
        }

        AppendTransitionLog(mission, closing, command.Complete, now);

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await _cache.RemoveByPrefixAsync(CacheKeys.MissionPrefix(userId, mission.Id), cancellationToken);

        var phases = mission.Phases
            .OrderBy(phase => phase.Ordinal)
            .Select(phase => MissionMapper.ToDto(phase, now))
            .ToList();

        // Pushed after the commit, so a client cannot render a pipeline state
        // the database rolled back.
        await _notifier.PhaseAdvancedAsync(
            mission.Id,
            phases,
            mission.ActivePhaseIndex,
            cancellationToken);

        if (mission.Status == MissionStatus.Completed)
        {
            await _notifier.MissionPatchedAsync(MissionMapper.ToDto(mission), cancellationToken);
        }

        LogAdvanced(mission.Id, mission.ActivePhaseIndex, mission.Status);

        return Result.Success<IReadOnlyList<MissionPhaseDto>>(phases);
    }

    /// <summary>
    /// Writes the terminal lines a phase transition produces.
    /// </summary>
    /// <remarks>
    /// Two lines, not one: the phase that closed and the phase that opened are
    /// separate facts, and a reader scanning the log for "when did ANALYZE
    /// start" should find it as its own entry.
    /// </remarks>
    private void AppendTransitionLog(
        Mission mission,
        MissionPhase? closed,
        bool completed,
        DateTimeOffset now)
    {
        if (closed is not null)
        {
            Append(
                mission.Id,
                closed.Id,
                completed ? MissionLogLevel.Ok : MissionLogLevel.Warn,
                closed.Label,
                completed ? $"{closed.Title} complete" : $"{closed.Title} skipped",
                now);
        }

        if (mission.ActivePhase is { } next)
        {
            Append(mission.Id, next.Id, MissionLogLevel.Run, next.Label, $"{next.Title} started", now);
            return;
        }

        if (mission.Status == MissionStatus.Completed)
        {
            Append(mission.Id, null, MissionLogLevel.Ok, "MISSION", "Pipeline complete", now);
        }
    }

    private void Append(
        Guid missionId,
        Guid? phaseId,
        MissionLogLevel level,
        string tag,
        string text,
        DateTimeOffset now)
    {
        var entry = MissionEvent.Create(missionId, phaseId, level, tag, text, now);

        if (entry.IsSuccess)
        {
            _telemetry.AddEvent(entry.Value);
        }
    }

    [LoggerMessage(
        EventId = 3001,
        Level = LogLevel.Information,
        Message = "Mission {MissionId} advanced to phase index {ActivePhaseIndex}; status {Status}.")]
    private partial void LogAdvanced(Guid missionId, int activePhaseIndex, MissionStatus status);
}
