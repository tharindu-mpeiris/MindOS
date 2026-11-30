using Microsoft.EntityFrameworkCore;
using MindOs.Service.Application.Abstractions.Events;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Infrastructure.Persistence;

/// <summary>
/// Commits the changes tracked by <see cref="MindOsDbContext"/> and publishes
/// the domain events they raised.
/// </summary>
internal sealed class UnitOfWork : IUnitOfWork
{
    private readonly MindOsDbContext _context;
    private readonly IDomainEventDispatcher _dispatcher;

    /// <summary>Initialises the unit of work.</summary>
    /// <param name="context">The tracked context.</param>
    /// <param name="dispatcher">Publishes domain events after the commit.</param>
    public UnitOfWork(MindOsDbContext context, IDomainEventDispatcher dispatcher)
    {
        _context = context;
        _dispatcher = dispatcher;
    }

    /// <inheritdoc />
    public async Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        // Collected before the save, because SaveChanges detaches nothing but
        // does reset state, and cleared before dispatch so a handler that
        // saves again cannot republish the same events.
        var domainEvents = DrainDomainEvents();

        var written = await _context.SaveChangesAsync(cancellationToken);

        if (domainEvents.Count > 0)
        {
            await _dispatcher.DispatchAsync(domainEvents, cancellationToken);
        }

        return written;
    }

    /// <inheritdoc />
    public async Task<TResult> ExecuteInTransactionAsync<TResult>(
        Func<CancellationToken, Task<TResult>> operation,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(operation);

        // The execution strategy owns the retry loop, so a transient failure
        // retries the whole transaction rather than half of it. Opening the
        // transaction outside the strategy is the standard way to get a
        // partially applied unit of work on a retry.
        var strategy = _context.Database.CreateExecutionStrategy();

        return await strategy.ExecuteAsync(async token =>
        {
            await using var transaction = await _context.Database.BeginTransactionAsync(token);

            var result = await operation(token);

            await transaction.CommitAsync(token);

            return result;
        }, cancellationToken);
    }

    private List<IDomainEvent> DrainDomainEvents()
    {
        var roots = _context.ChangeTracker
            .Entries()
            .Select(entry => entry.Entity)
            .OfType<IHasDomainEvents>()
            .Where(root => root.DomainEvents.Count > 0)
            .ToList();

        var events = roots.SelectMany(root => root.DomainEvents).ToList();

        foreach (var root in roots)
        {
            root.ClearDomainEvents();
        }

        return events;
    }
}
