using Microsoft.EntityFrameworkCore;
using MindOs.Service.Application.Features.Voice.Ports;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Voice;

namespace MindOs.Service.Infrastructure.Persistence.Repositories;

/// <summary>EF Core implementation of <see cref="IVoiceSessionRepository"/>.</summary>
internal sealed class VoiceSessionRepository : Repository<VoiceSession, Guid>, IVoiceSessionRepository
{
    /// <summary>Statuses short of a terminal state.</summary>
    private static readonly VoiceSessionStatus[] OpenStatuses =
    [
        VoiceSessionStatus.Provisioning,
        VoiceSessionStatus.Connecting,
        VoiceSessionStatus.Active,
        VoiceSessionStatus.Reconnecting,
    ];

    public VoiceSessionRepository(MindOsDbContext context) : base(context)
    {
    }

    /// <inheritdoc />
    public async Task<VoiceSession?> FindForUserAsync(
        Guid sessionId,
        Guid userId,
        CancellationToken cancellationToken = default) =>
        await Set.FirstOrDefaultAsync(
            session => session.Id == sessionId && session.UserId == userId,
            cancellationToken);

    /// <inheritdoc />
    public async Task<IReadOnlyList<VoiceSession>> ListOpenForUserAsync(
        Guid userId,
        CancellationToken cancellationToken = default) =>
        // Served by the (user_id, started_at) index; a user has at most a
        // handful of open rows, normally zero or one.
        await Set
            .Where(session => session.UserId == userId && OpenStatuses.Contains(session.Status))
            .ToListAsync(cancellationToken);

    /// <inheritdoc />
    public async Task<IReadOnlyList<VoiceSession>> ListAbandonedAsync(
        DateTimeOffset connectingStartedBefore,
        DateTimeOffset openStartedBefore,
        int limit,
        CancellationToken cancellationToken = default) =>
        // Served by the status index: open rows are a small minority of the
        // table, so filtering on status first keeps the sweep cheap as
        // history grows.
        await Set
            .Where(session => OpenStatuses.Contains(session.Status)
                && (session.StartedAt < openStartedBefore
                    || (session.Status == VoiceSessionStatus.Connecting
                        && session.StartedAt < connectingStartedBefore)))
            .OrderBy(session => session.StartedAt)
            .Take(limit)
            .ToListAsync(cancellationToken);
}
