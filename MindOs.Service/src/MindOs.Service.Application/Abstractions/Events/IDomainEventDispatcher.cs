using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Abstractions.Events;

/// <summary>
/// Publishes domain events once the transaction that produced them has
/// committed.
/// </summary>
/// <remarks>
/// Called by the unit of work after the commit, never before. An event
/// published early describes a change that may still be rolled back, which is
/// how a client ends up rendering state the database never held.
/// </remarks>
public interface IDomainEventDispatcher
{
    /// <summary>Publishes a batch of events.</summary>
    /// <param name="domainEvents">The events, in the order they were raised.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once every handler has run.</returns>
    Task DispatchAsync(
        IReadOnlyCollection<IDomainEvent> domainEvents,
        CancellationToken cancellationToken = default);
}

/// <summary>
/// Reacts to one kind of domain event.
/// </summary>
/// <remarks>
/// Named <c>Listener</c> rather than <c>Handler</c> because a type whose name
/// ends in <c>EventHandler</c> is expected to be a delegate.
/// </remarks>
/// <typeparam name="TEvent">The event type.</typeparam>
public interface IDomainEventListener<in TEvent>
    where TEvent : IDomainEvent
{
    /// <summary>Reacts to the event.</summary>
    /// <param name="domainEvent">The event.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes when the reaction is done.</returns>
    Task HandleAsync(TEvent domainEvent, CancellationToken cancellationToken);
}
