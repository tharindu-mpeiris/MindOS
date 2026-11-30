namespace MindOs.Service.Application.Abstractions.Persistence;

/// <summary>
/// One transactional boundary per request.
/// </summary>
/// <remarks>
/// A handler may stage changes across several repositories and commit them
/// together, which is what keeps a mission's phase advance and its emitted log
/// event in the same transaction instead of leaving the log behind if the
/// advance fails.
/// </remarks>
public interface IUnitOfWork
{
    /// <summary>
    /// Commits every staged change, then dispatches the domain events raised by
    /// the aggregates involved.
    /// </summary>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The number of rows written.</returns>
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Runs <paramref name="operation"/> inside an explicit database
    /// transaction, for the cases that need more than the implicit one
    /// <see cref="SaveChangesAsync"/> provides — several commits that must
    /// stand or fall together, or a read that must not see its own partial
    /// write.
    /// </summary>
    /// <typeparam name="TResult">The operation's result type.</typeparam>
    /// <param name="operation">The work to run.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>Whatever <paramref name="operation"/> returned.</returns>
    Task<TResult> ExecuteInTransactionAsync<TResult>(
        Func<CancellationToken, Task<TResult>> operation,
        CancellationToken cancellationToken = default);
}
