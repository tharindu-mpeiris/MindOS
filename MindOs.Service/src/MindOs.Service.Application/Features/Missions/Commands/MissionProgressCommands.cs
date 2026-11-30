using FluentValidation;
using MindOs.Service.Application.Abstractions.Caching;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Missions.Dtos;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Application.Features.Missions.Commands;

/*
  The two commands that move a mission's contents without touching its
  lifecycle: an objective changing state, and a signal changing condition.
  Both load, mutate through the aggregate, commit, then push one row.
*/

/// <summary>Moves one objective to a new state.</summary>
/// <param name="MissionId">The mission.</param>
/// <param name="ObjectiveId">The objective.</param>
/// <param name="Status">The new state.</param>
public sealed record SetObjectiveStatusCommand(
    Guid MissionId,
    Guid ObjectiveId,
    MissionObjectiveStatus Status) : ICommand<MissionObjectiveDto>;

/// <summary>Handles <see cref="SetObjectiveStatusCommand"/>.</summary>
internal sealed class SetObjectiveStatusHandler
    : ICommandHandler<SetObjectiveStatusCommand, MissionObjectiveDto>
{
    private readonly IMissionRepository _missions;
    private readonly IMissionNotifier _notifier;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly IDateTimeProvider _clock;
    private readonly ICacheService _cache;

    public SetObjectiveStatusHandler(
        IMissionRepository missions,
        IMissionNotifier notifier,
        IUnitOfWork unitOfWork,
        ICurrentUser currentUser,
        IDateTimeProvider clock,
        ICacheService cache)
    {
        _missions = missions;
        _notifier = notifier;
        _unitOfWork = unitOfWork;
        _currentUser = currentUser;
        _clock = clock;
        _cache = cache;
    }

    /// <inheritdoc />
    public async Task<Result<MissionObjectiveDto>> HandleAsync(
        SetObjectiveStatusCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var userId = _currentUser.RequireUserId();
        var loaded = await _missions.LoadForUserAsync(command.MissionId, userId, cancellationToken);

        if (loaded.IsFailure)
        {
            return Result.Failure<MissionObjectiveDto>(loaded.Error);
        }

        var mission = loaded.Value;

        // The aggregate finds the objective and applies the move, so the
        // handler never reaches past the root into a child entity.
        var changed = mission.SetObjectiveStatus(
            command.ObjectiveId,
            command.Status,
            _clock.UtcNow);

        if (changed.IsFailure)
        {
            return Result.Failure<MissionObjectiveDto>(changed.Error);
        }

        var phase = changed.Value;
        var objective = phase.Objectives.First(candidate => candidate.Id == command.ObjectiveId);

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await _cache.RemoveByPrefixAsync(CacheKeys.MissionPrefix(userId, mission.Id), cancellationToken);

        var dto = MissionMapper.ToDto(objective);

        // The phase id travels with it: the HUD groups objectives by phase, so
        // a bare objective would have to be searched for to be placed.
        await _notifier.ObjectiveChangedAsync(mission.Id, phase.Id, dto, cancellationToken);

        return Result.Success(dto);
    }
}

/// <summary>Sets a signal, creating the row on first use.</summary>
/// <param name="MissionId">The mission.</param>
/// <param name="Key">Stable identifier within the mission.</param>
/// <param name="Label">Display name.</param>
/// <param name="Group">Which panel renders it.</param>
/// <param name="State">The observed condition.</param>
public sealed record SetMissionSignalCommand(
    Guid MissionId,
    string Key,
    string Label,
    MissionSignalGroup Group,
    MissionSignalState State) : ICommand<MissionSignalDto>;

/// <summary>Validates <see cref="SetMissionSignalCommand"/>.</summary>
internal sealed class SetMissionSignalValidator : AbstractValidator<SetMissionSignalCommand>
{
    public SetMissionSignalValidator()
    {
        RuleFor(command => command.Key).NotEmpty().MaximumLength(60);
        RuleFor(command => command.Label).NotEmpty().MaximumLength(120);
    }
}

/// <summary>Handles <see cref="SetMissionSignalCommand"/>.</summary>
internal sealed class SetMissionSignalHandler
    : ICommandHandler<SetMissionSignalCommand, MissionSignalDto>
{
    private readonly IMissionRepository _missions;
    private readonly IMissionNotifier _notifier;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly IDateTimeProvider _clock;
    private readonly ICacheService _cache;

    public SetMissionSignalHandler(
        IMissionRepository missions,
        IMissionNotifier notifier,
        IUnitOfWork unitOfWork,
        ICurrentUser currentUser,
        IDateTimeProvider clock,
        ICacheService cache)
    {
        _missions = missions;
        _notifier = notifier;
        _unitOfWork = unitOfWork;
        _currentUser = currentUser;
        _clock = clock;
        _cache = cache;
    }

    /// <inheritdoc />
    public async Task<Result<MissionSignalDto>> HandleAsync(
        SetMissionSignalCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var userId = _currentUser.RequireUserId();
        var loaded = await _missions.LoadForUserAsync(command.MissionId, userId, cancellationToken);

        if (loaded.IsFailure)
        {
            return Result.Failure<MissionSignalDto>(loaded.Error);
        }

        var mission = loaded.Value;

        // An upsert keyed on the signal's own key, so a caller reports the
        // condition it observed without first checking whether the row exists.
        var signal = mission.SetSignal(
            command.Key,
            command.Label,
            command.Group,
            command.State,
            _clock.UtcNow);

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await _cache.RemoveByPrefixAsync(CacheKeys.MissionPrefix(userId, mission.Id), cancellationToken);

        var dto = MissionMapper.ToDto(signal);
        await _notifier.SignalChangedAsync(mission.Id, dto, cancellationToken);

        return Result.Success(dto);
    }
}
