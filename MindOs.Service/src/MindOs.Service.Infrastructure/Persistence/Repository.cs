using Microsoft.EntityFrameworkCore;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Infrastructure.Persistence;

/// <summary>
/// EF Core implementation of the operations every aggregate repository shares.
/// </summary>
/// <remarks>
/// <para>
/// Feature repositories derive from this and add their own intention-named
/// queries, so the common four methods are written once here rather than
/// repeated twenty-six times.
/// </para>
/// <para>
/// Nothing here touches the database except the two reads. Writes are staged on
/// the change tracker and flushed by <see cref="IUnitOfWork"/>, which is what
/// lets a handler modify several aggregates and still commit once.
/// </para>
/// </remarks>
/// <typeparam name="TEntity">The aggregate root type.</typeparam>
/// <typeparam name="TId">The aggregate's identifier type.</typeparam>
internal abstract class Repository<TEntity, TId> : IRepository<TEntity, TId>
    where TEntity : AggregateRoot<TId>
    where TId : notnull
{
    /// <summary>Initialises the repository.</summary>
    /// <param name="context">The tracked context.</param>
    protected Repository(MindOsDbContext context) => Context = context;

    /// <summary>The tracked context, for derived queries.</summary>
    protected MindOsDbContext Context { get; }

    /// <summary>The entity set, for derived queries.</summary>
    protected DbSet<TEntity> Set => Context.Set<TEntity>();

    /// <inheritdoc />
    public virtual async Task<TEntity?> GetByIdAsync(TId id, CancellationToken cancellationToken = default) =>
        await Set.FindAsync([id], cancellationToken);

    /// <inheritdoc />
    public virtual async Task<bool> ExistsAsync(TId id, CancellationToken cancellationToken = default) =>
        await Set.AnyAsync(entity => entity.Id.Equals(id), cancellationToken);

    /// <inheritdoc />
    public void Add(TEntity entity) => Set.Add(entity);

    /// <inheritdoc />
    public void Update(TEntity entity) => Set.Update(entity);

    /// <inheritdoc />
    public void Remove(TEntity entity) => Set.Remove(entity);
}
