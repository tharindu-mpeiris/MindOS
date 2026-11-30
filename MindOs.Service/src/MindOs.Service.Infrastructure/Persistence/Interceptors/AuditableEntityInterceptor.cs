using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Infrastructure.Persistence.Interceptors;

/// <summary>
/// Stamps <see cref="IAuditableEntity.CreatedAt"/> and
/// <see cref="IAuditableEntity.UpdatedAt"/> on every save.
/// </summary>
/// <remarks>
/// <para>
/// Reproduces what Prisma's <c>@default(now())</c> and <c>@updatedAt</c> did,
/// but from the application's injected clock rather than the database's. That
/// matters because the rest of the domain — session expiry, memory decay, phase
/// progress — reads the same clock, and timestamps from two different clocks
/// are not comparable.
/// </para>
/// <para>
/// One instant is read per save and applied to every row in it, so entities
/// written together are not separated by a few microseconds of iteration.
/// </para>
/// </remarks>
public sealed class AuditableEntityInterceptor : SaveChangesInterceptor
{
    private readonly IDateTimeProvider _clock;

    /// <summary>Initialises the interceptor.</summary>
    /// <param name="clock">The clock to stamp from.</param>
    public AuditableEntityInterceptor(IDateTimeProvider clock) => _clock = clock;

    /// <inheritdoc />
    public override InterceptionResult<int> SavingChanges(
        DbContextEventData eventData,
        InterceptionResult<int> result)
    {
        ArgumentNullException.ThrowIfNull(eventData);

        Stamp(eventData.Context);

        return base.SavingChanges(eventData, result);
    }

    /// <inheritdoc />
    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData,
        InterceptionResult<int> result,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(eventData);

        Stamp(eventData.Context);

        return base.SavingChangesAsync(eventData, result, cancellationToken);
    }

    private void Stamp(DbContext? context)
    {
        if (context is null)
        {
            return;
        }

        var now = _clock.UtcNow;

        foreach (var entry in context.ChangeTracker.Entries<IAuditableEntity>())
        {
            switch (entry.State)
            {
                case EntityState.Added:
                    entry.Entity.CreatedAt = now;
                    entry.Entity.UpdatedAt = now;
                    break;

                case EntityState.Modified:
                    // CreatedAt is left alone deliberately. Marking the whole
                    // entity modified would otherwise rewrite it on every
                    // update and lose when the row first appeared.
                    entry.Entity.UpdatedAt = now;
                    break;

                default:
                    break;
            }
        }
    }
}
