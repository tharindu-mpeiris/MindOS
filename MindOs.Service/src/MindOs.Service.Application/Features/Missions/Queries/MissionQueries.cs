using MindOs.Service.Application.Abstractions.Caching;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Missions.Dtos;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Constants;
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Application.Features.Missions.Queries;

/*
  The three reads the HUD and the mission list make.

  Note what is and is not cached. The list is cached: it changes only when a
  mission is created, renamed or deleted, and each of those evicts it. The
  snapshot is not, even though it is the most expensive read here — an active
  mission changes several times a second, so an entry would be stale before it
  was written, and evicting it on every gauge sample would cost more than the
  query it replaced.
*/

/// <summary>Returns everything the HUD renders for one mission.</summary>
/// <param name="MissionId">The mission.</param>
public sealed record GetMissionSnapshotQuery(Guid MissionId) : IQuery<MissionSnapshotDto>;

/// <summary>Handles <see cref="GetMissionSnapshotQuery"/>.</summary>
internal sealed class GetMissionSnapshotHandler
    : IQueryHandler<GetMissionSnapshotQuery, MissionSnapshotDto>
{
    private readonly IMissionRepository _missions;
    private readonly IMissionSnapshotBuilder _snapshots;
    private readonly ICurrentUser _currentUser;

    public GetMissionSnapshotHandler(
        IMissionRepository missions,
        IMissionSnapshotBuilder snapshots,
        ICurrentUser currentUser)
    {
        _missions = missions;
        _snapshots = snapshots;
        _currentUser = currentUser;
    }

    /// <inheritdoc />
    public async Task<Result<MissionSnapshotDto>> HandleAsync(
        GetMissionSnapshotQuery query,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        var loaded = await _missions.LoadForUserAsync(
            query.MissionId,
            _currentUser.RequireUserId(),
            cancellationToken);

        return loaded.IsFailure
            ? Result.Failure<MissionSnapshotDto>(loaded.Error)
            : Result.Success(await _snapshots.BuildAsync(loaded.Value, cancellationToken));
    }
}

/// <summary>
/// Returns the user's live mission, or a failure when there is none.
/// </summary>
/// <remarks>
/// What the HUD asks for on connect. Reported as not-found rather than an empty
/// success, so the client renders an explicit "no mission" state instead of an
/// empty HUD that looks like a loading failure.
/// </remarks>
public sealed record GetActiveMissionQuery : IQuery<MissionSnapshotDto>;

/// <summary>Handles <see cref="GetActiveMissionQuery"/>.</summary>
internal sealed class GetActiveMissionHandler
    : IQueryHandler<GetActiveMissionQuery, MissionSnapshotDto>
{
    private readonly IMissionRepository _missions;
    private readonly IMissionSnapshotBuilder _snapshots;
    private readonly ICurrentUser _currentUser;

    public GetActiveMissionHandler(
        IMissionRepository missions,
        IMissionSnapshotBuilder snapshots,
        ICurrentUser currentUser)
    {
        _missions = missions;
        _snapshots = snapshots;
        _currentUser = currentUser;
    }

    /// <inheritdoc />
    public async Task<Result<MissionSnapshotDto>> HandleAsync(
        GetActiveMissionQuery query,
        CancellationToken cancellationToken)
    {
        var mission = await _missions.FindLiveForUserAsync(
            _currentUser.RequireUserId(),
            cancellationToken);

        return mission is null
            ? Result.Failure<MissionSnapshotDto>(MissionErrors.NotFound)
            : Result.Success(await _snapshots.BuildAsync(mission, cancellationToken));
    }
}

/// <summary>Lists the user's missions, newest first.</summary>
/// <param name="Limit">
/// How many to return. Clamped to the pagination ceiling, so a caller asking
/// for everything gets a valid page rather than an error — and the database
/// never sees an unbounded read.
/// </param>
public sealed record ListMissionsQuery(int Limit = PaginationDefaults.DefaultLimit)
    : IQuery<IReadOnlyList<MissionSummaryDto>>, ICacheableQuery
{
    /// <inheritdoc />
    public string CacheKey => $"missions:list:{EffectiveLimit}";

    /// <inheritdoc />
    public TimeSpan CacheDuration => TimeSpan.FromMinutes(2);

    /// <summary>The requested limit, clamped into range.</summary>
    public int EffectiveLimit =>
        Math.Clamp(Limit, 1, PaginationDefaults.MaxLimit);
}

/// <summary>Handles <see cref="ListMissionsQuery"/>.</summary>
internal sealed class ListMissionsHandler
    : IQueryHandler<ListMissionsQuery, IReadOnlyList<MissionSummaryDto>>
{
    private readonly IMissionRepository _missions;
    private readonly ICurrentUser _currentUser;

    public ListMissionsHandler(IMissionRepository missions, ICurrentUser currentUser)
    {
        _missions = missions;
        _currentUser = currentUser;
    }

    /// <inheritdoc />
    public async Task<Result<IReadOnlyList<MissionSummaryDto>>> HandleAsync(
        ListMissionsQuery query,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        var missions = await _missions.ListForUserAsync(
            _currentUser.RequireUserId(),
            query.EffectiveLimit,
            cancellationToken);

        return Result.Success<IReadOnlyList<MissionSummaryDto>>(
            [.. missions.Select(MissionMapper.ToSummary)]);
    }
}
