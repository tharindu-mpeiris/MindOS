using Microsoft.EntityFrameworkCore;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Infrastructure.Persistence.Repositories;

/// <summary>EF Core implementation of <see cref="IUserSessionRepository"/>.</summary>
internal sealed class UserSessionRepository : Repository<UserSession, Guid>, IUserSessionRepository
{
    private readonly IDateTimeProvider _clock;

    /// <summary>Initialises the repository.</summary>
    /// <param name="context">The tracked context.</param>
    /// <param name="clock">The clock, for filtering out expired sessions.</param>
    public UserSessionRepository(MindOsDbContext context, IDateTimeProvider clock)
        : base(context) => _clock = clock;

    /// <inheritdoc />
    public async Task<UserSession?> FindByRefreshTokenHashAsync(
        string refreshTokenHash,
        CancellationToken cancellationToken = default) =>
        await Set.FirstOrDefaultAsync(
            session => session.RefreshTokenHash == refreshTokenHash
                       || session.PreviousRefreshTokenHash == refreshTokenHash,
            cancellationToken);

    /// <inheritdoc />
    public async Task<IReadOnlyList<UserSession>> ListActiveAsync(
        Guid userId,
        CancellationToken cancellationToken = default)
    {
        var now = _clock.UtcNow;

        // The absolute expiry is filtered in SQL; the idle timeout is not,
        // because it depends on cached activity the database cannot see. The
        // caller applies that.
        return await Set
            .AsNoTracking()
            .Where(session =>
                session.UserId == userId
                && session.RevokedAt == null
                && session.ExpiresAt > now)
            .OrderByDescending(session => session.LastSeenAt)
            .ToListAsync(cancellationToken);
    }

    /// <inheritdoc />
    public async Task<int> RevokeAllAsync(
        Guid userId,
        SessionRevocationReason reason,
        Guid? exceptSessionId = null,
        CancellationToken cancellationToken = default)
    {
        var sessions = await Set
            .Where(session =>
                session.UserId == userId
                && session.RevokedAt == null
                && (exceptSessionId == null || session.Id != exceptSessionId))
            .ToListAsync(cancellationToken);

        var now = _clock.UtcNow;

        // Loaded and revoked through the aggregate rather than with a bulk
        // ExecuteUpdate, so the audit interceptor stamps them and the domain
        // decides what revocation means.
        foreach (var session in sessions)
        {
            session.Revoke(now, reason);
        }

        return sessions.Count;
    }
}
