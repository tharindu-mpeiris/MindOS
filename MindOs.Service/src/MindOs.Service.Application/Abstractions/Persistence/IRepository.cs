using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Abstractions.Persistence;

/// <summary>
/// Write-side access to one aggregate type: the operations that are identical
/// for every aggregate, so they are written once here rather than copied into
/// each feature's repository.
/// </summary>
/// <remarks>
/// <para>
/// Deliberately does not expose <see cref="IQueryable{T}"/>. Leaking a queryable
/// moves query construction into the application layer and makes it impossible
/// to tell from a repository what SQL a feature can actually produce. Feature
/// repositories derive from this interface and add their own intention-named
/// read methods instead.
/// </para>
/// <para>
/// Nothing here writes to the database. Mutations are staged and flushed by
/// <see cref="IUnitOfWork.SaveChangesAsync"/>, so a handler that touches several
/// aggregates still commits once.
/// </para>
/// </remarks>
/// <typeparam name="TEntity">The aggregate root type.</typeparam>
/// <typeparam name="TId">The aggregate's identifier type.</typeparam>
public interface IRepository<TEntity, in TId>
    where TEntity : AggregateRoot<TId>
    where TId : notnull
{
    /// <summary>Loads an aggregate by id.</summary>
    /// <param name="id">The identifier.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The aggregate, or <see langword="null"/> when absent.</returns>
    Task<TEntity?> GetByIdAsync(TId id, CancellationToken cancellationToken = default);

    /// <summary>
    /// Tests existence without materialising the aggregate.
    /// </summary>
    /// <param name="id">The identifier.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns><see langword="true"/> when the row exists.</returns>
    Task<bool> ExistsAsync(TId id, CancellationToken cancellationToken = default);

    /// <summary>Stages a new aggregate for insert.</summary>
    /// <param name="entity">The aggregate.</param>
    void Add(TEntity entity);

    /// <summary>Stages an existing aggregate for update.</summary>
    /// <param name="entity">The aggregate.</param>
    void Update(TEntity entity);

    /// <summary>Stages an aggregate for delete.</summary>
    /// <param name="entity">The aggregate.</param>
    void Remove(TEntity entity);
}
