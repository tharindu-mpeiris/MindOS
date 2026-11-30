using FluentValidation;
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
  The two append-only telemetry commands. Neither touches the mission
  aggregate — a log line and a gauge reading are their own aggregates precisely
  because they grow without limit — so both only verify ownership before
  appending, and neither invalidates the mission cache: the snapshot's own
  entry expires on its own, and evicting it on every sample would make the
  cache useless on an active mission.
*/

/// <summary>Appends one line to a mission's terminal log.</summary>
/// <param name="MissionId">The mission.</param>
/// <param name="Level">Severity.</param>
/// <param name="Tag">Short uppercase source tag.</param>
/// <param name="Text">The message.</param>
public sealed record AppendMissionEventCommand(
    Guid MissionId,
    MissionLogLevel Level,
    string Tag,
    string Text) : ICommand<MissionEventDto>;

/// <summary>Validates <see cref="AppendMissionEventCommand"/>.</summary>
internal sealed class AppendMissionEventValidator : AbstractValidator<AppendMissionEventCommand>
{
    public AppendMissionEventValidator()
    {
        RuleFor(command => command.Text).NotEmpty().MaximumLength(MissionEvent.MaxTextLength);
        RuleFor(command => command.Tag).MaximumLength(MissionEvent.MaxTagLength);
    }
}

/// <summary>Handles <see cref="AppendMissionEventCommand"/>.</summary>
internal sealed class AppendMissionEventHandler
    : ICommandHandler<AppendMissionEventCommand, MissionEventDto>
{
    private readonly IMissionRepository _missions;
    private readonly IMissionTelemetryRepository _telemetry;
    private readonly IMissionNotifier _notifier;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly IDateTimeProvider _clock;

    public AppendMissionEventHandler(
        IMissionRepository missions,
        IMissionTelemetryRepository telemetry,
        IMissionNotifier notifier,
        IUnitOfWork unitOfWork,
        ICurrentUser currentUser,
        IDateTimeProvider clock)
    {
        _missions = missions;
        _telemetry = telemetry;
        _notifier = notifier;
        _unitOfWork = unitOfWork;
        _currentUser = currentUser;
        _clock = clock;
    }

    /// <inheritdoc />
    public async Task<Result<MissionEventDto>> HandleAsync(
        AppendMissionEventCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var userId = _currentUser.RequireUserId();
        var loaded = await _missions.LoadForUserAsync(command.MissionId, userId, cancellationToken);

        if (loaded.IsFailure)
        {
            return Result.Failure<MissionEventDto>(loaded.Error);
        }

        var mission = loaded.Value;
        var created = MissionEvent.Create(
            mission.Id,
            mission.ActivePhase?.Id,
            command.Level,
            command.Tag,
            command.Text,
            _clock.UtcNow);

        if (created.IsFailure)
        {
            return Result.Failure<MissionEventDto>(created.Error);
        }

        _telemetry.AddEvent(created.Value);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var dto = MissionMapper.ToDto(created.Value);
        await _notifier.EventAppendedAsync(mission.Id, dto, cancellationToken);

        return Result.Success(dto);
    }
}

/// <summary>Records one gauge reading.</summary>
/// <param name="MissionId">The mission.</param>
/// <param name="Key">Which gauge.</param>
/// <param name="Value">The reading.</param>
public sealed record CaptureMissionMetricCommand(
    Guid MissionId,
    MissionMetricKey Key,
    double Value) : ICommand<MissionMetricDto>;

/// <summary>Handles <see cref="CaptureMissionMetricCommand"/>.</summary>
internal sealed class CaptureMissionMetricHandler
    : ICommandHandler<CaptureMissionMetricCommand, MissionMetricDto>
{
    /// <summary>How many readings the pushed sparkline carries.</summary>
    private const int SparklinePointCount = 24;

    private readonly IMissionRepository _missions;
    private readonly IMissionTelemetryRepository _telemetry;
    private readonly IMissionNotifier _notifier;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly IDateTimeProvider _clock;

    public CaptureMissionMetricHandler(
        IMissionRepository missions,
        IMissionTelemetryRepository telemetry,
        IMissionNotifier notifier,
        IUnitOfWork unitOfWork,
        ICurrentUser currentUser,
        IDateTimeProvider clock)
    {
        _missions = missions;
        _telemetry = telemetry;
        _notifier = notifier;
        _unitOfWork = unitOfWork;
        _currentUser = currentUser;
        _clock = clock;
    }

    /// <inheritdoc />
    public async Task<Result<MissionMetricDto>> HandleAsync(
        CaptureMissionMetricCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var userId = _currentUser.RequireUserId();
        var loaded = await _missions.LoadForUserAsync(command.MissionId, userId, cancellationToken);

        if (loaded.IsFailure)
        {
            return Result.Failure<MissionMetricDto>(loaded.Error);
        }

        var mission = loaded.Value;
        var now = _clock.UtcNow;

        // Clamping of percentage gauges happens in the aggregate, so a reading
        // cannot reach the database outside the range the dial can draw.
        var sample = MissionMetricSample.Capture(mission.Id, command.Key, command.Value, now);

        _telemetry.AddMetricSample(sample);

        // The focus-lock gauge is also a field on the mission header, which the
        // identity rail reads. Kept in step here rather than left for a
        // separate call that could be forgotten.
        if (command.Key == MissionMetricKey.FocusIntensity)
        {
            mission.SetFocusLock(sample.Value);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        // Re-read so the pushed sparkline includes the sample just written and
        // the client never has to append to its own window.
        var window = await _telemetry.ListRecentSamplesAsync(
            mission.Id,
            SparklinePointCount,
            cancellationToken);

        var dto = MissionMapper
            .ToMetricDtos(window, now)
            .First(metric => metric.Key == command.Key);

        await _notifier.MetricCapturedAsync(mission.Id, dto, cancellationToken);

        return Result.Success(dto);
    }
}
