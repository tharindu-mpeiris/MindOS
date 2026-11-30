using Microsoft.EntityFrameworkCore;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Infrastructure.Persistence.Repositories;

/// <summary>EF Core implementation of <see cref="IMissionRepository"/>.</summary>
internal sealed class MissionRepository : Repository<Mission, Guid>, IMissionRepository
{
    /// <summary>The statuses that count as a mission still being in play.</summary>
    private static readonly MissionStatus[] LiveStatuses =
        [MissionStatus.Planned, MissionStatus.Running, MissionStatus.Paused];

    public MissionRepository(MindOsDbContext context) : base(context)
    {
    }

    /// <inheritdoc />
    public async Task<Mission?> FindForUserAsync(
        Guid missionId,
        Guid userId,
        CancellationToken cancellationToken = default) =>
        await WithAggregate()
            .FirstOrDefaultAsync(
                mission => mission.Id == missionId && mission.UserId == userId,
                cancellationToken);

    /// <inheritdoc />
    public async Task<Mission?> FindLiveForUserAsync(
        Guid userId,
        CancellationToken cancellationToken = default) =>
        await WithAggregate()
            .Where(mission => mission.UserId == userId && LiveStatuses.Contains(mission.Status))
            // Newest first, so a stray older mission left unfinished does not
            // shadow the one the user just started.
            .OrderByDescending(mission => mission.StartedAt)
            .FirstOrDefaultAsync(cancellationToken);

    /// <inheritdoc />
    public async Task<bool> HasLiveMissionAsync(
        Guid userId,
        CancellationToken cancellationToken = default) =>
        await Set.AnyAsync(
            mission => mission.UserId == userId && LiveStatuses.Contains(mission.Status),
            cancellationToken);

    /// <inheritdoc />
    public async Task<IReadOnlyList<Mission>> ListForUserAsync(
        Guid userId,
        int limit,
        CancellationToken cancellationToken = default) =>
        // No Include and no tracking: the list projection reads four scalar
        // columns, and loading each mission's phases and path graph to show a
        // title would be the most expensive query in the feature.
        await Set
            .AsNoTracking()
            .Where(mission => mission.UserId == userId)
            .OrderByDescending(mission => mission.StartedAt)
            .Take(limit)
            .ToListAsync(cancellationToken);

    /// <summary>
    /// The mission with the rest of its aggregate loaded.
    /// </summary>
    /// <remarks>
    /// <para>
    /// Split queries, not a single join. The aggregate has four collections
    /// hanging off one root, and a single statement would multiply them into
    /// one another — five phases with five objectives, eight signals and a
    /// twenty-node path graph becomes thousands of duplicated rows for the
    /// same data.
    /// </para>
    /// <para>
    /// Tracked, because every command here mutates through the aggregate.
    /// </para>
    /// </remarks>
    private IQueryable<Mission> WithAggregate() =>
        Set
            .AsSplitQuery()
            .Include(mission => mission.Phases)
                .ThenInclude(phase => phase.Objectives)
            .Include(mission => mission.Signals)
            .Include(mission => mission.PathNodes)
            .Include(mission => mission.PathEdges);
}
