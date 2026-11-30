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
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Application.Features.Missions.Commands;

/*
  The two commands that change a mission's own lifecycle, rather than its
  contents. Grouped because they share a shape — load, mutate, push the header —
  and separating them would duplicate ten lines of constructor for no gain.
*/

/// <summary>Edits a mission's header fields, or moves it to a new status.</summary>
/// <param name="MissionId">The mission.</param>
/// <param name="Title">New title, or null to leave unchanged.</param>
/// <param name="Directive">New directive, or null to leave unchanged.</param>
/// <param name="Scope">New scope, or null to leave unchanged.</param>
/// <param name="Accent">New accent, or null to leave unchanged.</param>
/// <param name="Status">
/// A lifecycle move. Only pause, resume and the terminal states are accepted;
/// the pipeline is what advances a mission, not a status write.
/// </param>
public sealed record UpdateMissionCommand(
    Guid MissionId,
    string? Title,
    string? Directive,
    string? Scope,
    string? Accent,
    MissionStatus? Status) : ICommand<MissionDto>;

/// <summary>Validates <see cref="UpdateMissionCommand"/>.</summary>
internal sealed class UpdateMissionValidator : AbstractValidator<UpdateMissionCommand>
{
    public UpdateMissionValidator()
    {
        RuleFor(command => command.Title).MaximumLength(200);
        RuleFor(command => command.Directive).MaximumLength(600);
        RuleFor(command => command.Scope).MaximumLength(300);

        RuleFor(command => command.Accent)
            .Matches("^#[0-9a-fA-F]{6}$")
            .When(command => command.Accent is not null)
            .WithMessage("The accent must be a 6-digit hex colour, such as #22d3ee.");
    }
}

/// <summary>Handles <see cref="UpdateMissionCommand"/>.</summary>
internal sealed class UpdateMissionHandler : ICommandHandler<UpdateMissionCommand, MissionDto>
{
    private readonly IMissionRepository _missions;
    private readonly IMissionNotifier _notifier;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly IDateTimeProvider _clock;
    private readonly ICacheService _cache;

    public UpdateMissionHandler(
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
    public async Task<Result<MissionDto>> HandleAsync(
        UpdateMissionCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var userId = _currentUser.RequireUserId();
        var loaded = await _missions.LoadForUserAsync(command.MissionId, userId, cancellationToken);

        if (loaded.IsFailure)
        {
            return Result.Failure<MissionDto>(loaded.Error);
        }

        var mission = loaded.Value;

        var updated = mission.UpdateHeader(
            command.Title,
            command.Directive,
            command.Scope,
            command.Accent);

        if (updated.IsFailure)
        {
            return Result.Failure<MissionDto>(updated.Error);
        }

        if (command.Status is { } status)
        {
            var moved = ApplyStatus(mission, status);

            if (moved.IsFailure)
            {
                return Result.Failure<MissionDto>(moved.Error);
            }
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await _cache.RemoveByPrefixAsync(CacheKeys.MissionPrefix(userId, mission.Id), cancellationToken);

        var dto = MissionMapper.ToDto(mission);
        await _notifier.MissionPatchedAsync(dto, cancellationToken);

        return Result.Success(dto);
    }

    /// <summary>
    /// Translates a requested status into the domain operation that produces it.
    /// </summary>
    /// <remarks>
    /// The status is not assigned directly. Each move has its own rules —
    /// stopping closes the open phase, completing is reached by advancing past
    /// the last one — and letting a caller write the field would skip them.
    /// </remarks>
    private Result ApplyStatus(Domain.Features.Missions.Mission mission, MissionStatus status)
    {
        var now = _clock.UtcNow;

        return status switch
        {
            MissionStatus.Running => mission.Start(now),
            MissionStatus.Paused => mission.Pause(),
            MissionStatus.Aborted => mission.Stop(now, failed: false),
            MissionStatus.Failed => mission.Stop(now, failed: true),

            // Planned is where a mission starts and cannot be returned to;
            // Completed is reached by advancing through the pipeline.
            _ => Result.Failure(MissionErrors.NotMutable),
        };
    }
}

/// <summary>Deletes a mission and everything recorded against it.</summary>
/// <param name="MissionId">The mission.</param>
public sealed record DeleteMissionCommand(Guid MissionId) : ICommand;

/// <summary>Handles <see cref="DeleteMissionCommand"/>.</summary>
internal sealed class DeleteMissionHandler : ICommandHandler<DeleteMissionCommand>
{
    private readonly IMissionRepository _missions;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly ICacheService _cache;

    public DeleteMissionHandler(
        IMissionRepository missions,
        IUnitOfWork unitOfWork,
        ICurrentUser currentUser,
        ICacheService cache)
    {
        _missions = missions;
        _unitOfWork = unitOfWork;
        _currentUser = currentUser;
        _cache = cache;
    }

    /// <inheritdoc />
    public async Task<Result> HandleAsync(
        DeleteMissionCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var userId = _currentUser.RequireUserId();
        var loaded = await _missions.LoadForUserAsync(command.MissionId, userId, cancellationToken);

        if (loaded.IsFailure)
        {
            return Result.Failure(loaded.Error);
        }

        // The phases, objectives, signals, path, log lines and samples all go
        // with it by cascade — declared on the foreign keys rather than swept
        // up here, so a row cannot be orphaned by a delete that took a
        // different route.
        _missions.Remove(loaded.Value);

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await _cache.RemoveByPrefixAsync(CacheKeys.UserPrefix(userId), cancellationToken);

        return Result.Success();
    }
}
