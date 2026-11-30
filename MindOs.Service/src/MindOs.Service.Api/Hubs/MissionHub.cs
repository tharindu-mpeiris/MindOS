using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using MindOs.Service.Application.Abstractions.Realtime;
using MindOs.Service.Application.Features.Missions;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Infrastructure.Authentication;

namespace MindOs.Service.Api.Hubs;

/// <summary>
/// Pushes live mission state to the HUD.
/// </summary>
/// <remarks>
/// <para>
/// Replaces the legacy <c>/mission</c> Socket.IO namespace. The event names are
/// unchanged, so the client contract survived the move.
/// </para>
/// <para>
/// Clients are grouped per mission rather than per user. A mission is what a
/// delta belongs to, and grouping by user would push one mission's gauges to a
/// client watching another.
/// </para>
/// </remarks>
[Authorize]
public sealed class MissionHub : Hub
{
    /// <summary>The route the hub is mapped at.</summary>
    public const string Route = "/hubs/mission";

    private readonly IMissionRepository _missions;
    private readonly IMissionSnapshotBuilder _snapshots;

    /// <summary>Initialises the hub.</summary>
    /// <param name="missions">Mission repository.</param>
    /// <param name="snapshots">Builds the snapshot pushed on connect.</param>
    public MissionHub(IMissionRepository missions, IMissionSnapshotBuilder snapshots)
    {
        _missions = missions;
        _snapshots = snapshots;
    }

    /// <summary>The group every client watching one mission belongs to.</summary>
    /// <param name="missionId">The mission.</param>
    /// <returns>The group name.</returns>
    public static string GroupFor(Guid missionId) => $"mission:{missionId:N}";

    /// <inheritdoc />
    public override async Task OnConnectedAsync()
    {
        await base.OnConnectedAsync();

        await Clients.Caller.SendAsync(
            RealtimeEvents.ConnectionReady,
            Context.ConnectionAborted);

        // Join and push the user's live mission straight away, so a client that
        // connects without naming one still renders.
        var userId = Context.User.GetUserId();

        if (userId is null)
        {
            return;
        }

        var mission = await _missions.FindLiveForUserAsync(
            userId.Value,
            Context.ConnectionAborted);

        if (mission is null)
        {
            return;
        }

        await JoinAndSendSnapshotAsync(mission.Id, userId.Value);
    }

    /// <summary>
    /// Switches the connection to watch a specific mission.
    /// </summary>
    /// <remarks>
    /// The ownership check is repeated here and not assumed from the connect
    /// path: a client can call this at any time with any id, and the group it
    /// would otherwise join is the one that receives that mission's deltas.
    /// </remarks>
    /// <param name="missionId">The mission to watch.</param>
    /// <returns>A task that completes once the snapshot is sent.</returns>
    public async Task Watch(Guid missionId)
    {
        var userId = Context.User.GetUserId();

        if (userId is null)
        {
            return;
        }

        await JoinAndSendSnapshotAsync(missionId, userId.Value);
    }

    /// <summary>Stops watching a mission.</summary>
    /// <param name="missionId">The mission.</param>
    /// <returns>A task that completes once the group is left.</returns>
    public Task Unwatch(Guid missionId) =>
        Groups.RemoveFromGroupAsync(Context.ConnectionId, GroupFor(missionId), Context.ConnectionAborted);

    private async Task JoinAndSendSnapshotAsync(Guid missionId, Guid userId)
    {
        var mission = await _missions.FindForUserAsync(missionId, userId, Context.ConnectionAborted);

        // A mission that is not this user's is simply not joined. Reporting
        // why would confirm that the id exists.
        if (mission is null)
        {
            return;
        }

        await Groups.AddToGroupAsync(
            Context.ConnectionId,
            GroupFor(missionId),
            Context.ConnectionAborted);

        var snapshot = await _snapshots.BuildAsync(mission, Context.ConnectionAborted);

        await Clients.Caller.SendAsync(
            RealtimeEvents.Mission.Snapshot,
            snapshot,
            Context.ConnectionAborted);
    }
}
