using System.Collections.Concurrent;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Application.Features.Missions.Dtos;
using MindOs.Service.Application.Features.Missions.Ports;

namespace MindOs.Service.Integration.Tests;

/// <summary>
/// The signed-in user, settable by the test.
/// </summary>
/// <remarks>
/// These tests enter at the dispatcher rather than through HTTP, so there is no
/// request to carry a principal. A registered singleton the test writes to is
/// simpler than standing up a web host just to produce a bearer token, and it
/// makes "what happens when another user asks for this mission" a one-line
/// change rather than a second sign-in.
/// </remarks>
internal sealed class TestCurrentUser : ICurrentUser
{
    /// <inheritdoc />
    public Guid? UserId { get; set; }

    /// <inheritdoc />
    public string? Email { get; set; }

    /// <inheritdoc />
    public bool IsAuthenticated => UserId is not null;

    /// <inheritdoc />
    public Guid RequireUserId() =>
        UserId ?? throw new InvalidOperationException("No user is set on the test context.");
}

/// <summary>
/// Records the realtime frames a handler pushed, instead of sending them.
/// </summary>
/// <remarks>
/// Recording rather than no-op on purpose. Whether the right delta reached the
/// hub is part of what these handlers do — a mission that advances in the
/// database but pushes nothing leaves every connected HUD stale, and a silent
/// double is exactly what would let that pass.
/// </remarks>
internal sealed class RecordingMissionNotifier : IMissionNotifier
{
    private readonly ConcurrentQueue<(string Event, Guid MissionId)> _pushes = new();

    /// <summary>Every frame pushed, in order.</summary>
    public IReadOnlyList<(string Event, Guid MissionId)> Pushes => [.. _pushes];

    /// <summary>Forgets everything recorded so far.</summary>
    public void Clear() => _pushes.Clear();

    /// <summary>How many frames of one kind were pushed for a mission.</summary>
    /// <param name="eventName">The event name.</param>
    /// <param name="missionId">The mission.</param>
    /// <returns>The count.</returns>
    public int CountOf(string eventName, Guid missionId) =>
        _pushes.Count(push => push.Event == eventName && push.MissionId == missionId);

    /// <inheritdoc />
    public Task MissionPatchedAsync(MissionDto mission, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(mission);
        _pushes.Enqueue(("mission:patch", mission.Id));

        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task EventAppendedAsync(
        Guid missionId,
        MissionEventDto entry,
        CancellationToken cancellationToken = default)
    {
        _pushes.Enqueue(("mission:event", missionId));
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task MetricCapturedAsync(
        Guid missionId,
        MissionMetricDto metric,
        CancellationToken cancellationToken = default)
    {
        _pushes.Enqueue(("mission:metric", missionId));
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task PhaseAdvancedAsync(
        Guid missionId,
        IReadOnlyList<MissionPhaseDto> phases,
        int activePhaseIndex,
        CancellationToken cancellationToken = default)
    {
        _pushes.Enqueue(("mission:phase", missionId));
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task ObjectiveChangedAsync(
        Guid missionId,
        Guid phaseId,
        MissionObjectiveDto objective,
        CancellationToken cancellationToken = default)
    {
        _pushes.Enqueue(("mission:objective", missionId));
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task SignalChangedAsync(
        Guid missionId,
        MissionSignalDto signal,
        CancellationToken cancellationToken = default)
    {
        _pushes.Enqueue(("mission:signal", missionId));
        return Task.CompletedTask;
    }
}
