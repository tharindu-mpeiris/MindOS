using FluentValidation;
using Microsoft.Extensions.Logging;
using MindOs.Service.Application.Abstractions.Caching;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Missions.Dtos;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Application.Features.Missions.Commands;

/// <summary>
/// Starts a mission, seeding its pipeline and signal panel.
/// </summary>
/// <param name="Title">Short name.</param>
/// <param name="Directive">What the mission is to achieve.</param>
/// <param name="Scope">Operating constraints.</param>
/// <param name="Accent">
/// Six-digit hex colour, or null for the HUD's default cyan.
/// </param>
/// <param name="AgentId">Assigned agent, if any.</param>
/// <param name="SessionId">Owning conversation, if any.</param>
/// <param name="StartImmediately">
/// Whether to activate the first phase now rather than leaving the mission
/// planned.
/// </param>
public sealed record CreateMissionCommand(
    string Title,
    string Directive,
    string? Scope,
    string? Accent,
    Guid? AgentId,
    Guid? SessionId,
    bool StartImmediately = true) : ICommand<MissionSnapshotDto>;

/// <summary>Validates <see cref="CreateMissionCommand"/>.</summary>
/// <remarks>
/// The lengths match the column widths, so an over-long title is refused with a
/// readable message instead of a truncation or a database error.
/// </remarks>
internal sealed class CreateMissionValidator : AbstractValidator<CreateMissionCommand>
{
    public CreateMissionValidator()
    {
        RuleFor(command => command.Title).NotEmpty().MaximumLength(200);
        RuleFor(command => command.Directive).NotEmpty().MaximumLength(600);
        RuleFor(command => command.Scope).MaximumLength(300);

        RuleFor(command => command.Accent)
            .Matches("^#[0-9a-fA-F]{6}$")
            .When(command => command.Accent is not null)
            .WithMessage("The accent must be a 6-digit hex colour, such as #22d3ee.");
    }
}

/// <summary>Handles <see cref="CreateMissionCommand"/>.</summary>
internal sealed partial class CreateMissionHandler
    : ICommandHandler<CreateMissionCommand, MissionSnapshotDto>
{
    private readonly IMissionRepository _missions;
    private readonly IMissionTelemetryRepository _telemetry;
    private readonly IMissionSnapshotBuilder _snapshots;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly IDateTimeProvider _clock;
    private readonly ICacheService _cache;
    private readonly ILogger<CreateMissionHandler> _logger;

    public CreateMissionHandler(
        IMissionRepository missions,
        IMissionTelemetryRepository telemetry,
        IMissionSnapshotBuilder snapshots,
        IUnitOfWork unitOfWork,
        ICurrentUser currentUser,
        IDateTimeProvider clock,
        ICacheService cache,
        ILogger<CreateMissionHandler> logger)
    {
        _missions = missions;
        _telemetry = telemetry;
        _snapshots = snapshots;
        _unitOfWork = unitOfWork;
        _currentUser = currentUser;
        _clock = clock;
        _cache = cache;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<Result<MissionSnapshotDto>> HandleAsync(
        CreateMissionCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var userId = _currentUser.RequireUserId();
        var now = _clock.UtcNow;

        // One live mission per user. The HUD renders exactly one and
        // single-objective focus is the product's premise, so a second is
        // refused rather than queued.
        if (await _missions.HasLiveMissionAsync(userId, cancellationToken))
        {
            return Result.Failure<MissionSnapshotDto>(MissionErrors.AlreadyRunning);
        }

        var created = Mission.Create(
            userId,
            command.Title,
            command.Directive,
            command.Scope,
            command.Accent,
            command.AgentId,
            command.SessionId,
            phases: null,
            now);

        if (created.IsFailure)
        {
            return Result.Failure<MissionSnapshotDto>(created.Error);
        }

        var mission = created.Value;

        if (command.StartImmediately)
        {
            var started = mission.Start(now);

            if (started.IsFailure)
            {
                return Result.Failure<MissionSnapshotDto>(started.Error);
            }
        }

        _missions.Add(mission);

        // The first log line is written here rather than left to the caller, so
        // a mission's terminal is never empty on the frame it first renders.
        var opened = MissionEvent.Create(
            mission.Id,
            mission.ActivePhase?.Id,
            Domain.Enums.MissionLogLevel.Run,
            "MISSION",
            $"Mission opened: {mission.Title}",
            now);

        if (opened.IsSuccess)
        {
            _telemetry.AddEvent(opened.Value);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await _cache.RemoveByPrefixAsync(CacheKeys.UserPrefix(userId), cancellationToken);

        LogCreated(mission.Id, userId);

        return Result.Success(await _snapshots.BuildAsync(mission, cancellationToken));
    }

    [LoggerMessage(
        EventId = 3000,
        Level = LogLevel.Information,
        Message = "Mission {MissionId} created for user {UserId}.")]
    private partial void LogCreated(Guid missionId, Guid userId);
}
