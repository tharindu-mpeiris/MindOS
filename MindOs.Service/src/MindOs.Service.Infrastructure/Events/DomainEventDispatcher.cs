using System.Collections.Concurrent;
using Microsoft.Extensions.DependencyInjection;
using MindOs.Service.Application.Abstractions.Events;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Infrastructure.Events;

/// <summary>
/// Resolves and invokes the listeners registered for each event.
/// </summary>
/// <remarks>
/// Events are dispatched in the order they were raised, and a listener that
/// throws stops the batch. That is deliberate: these run after the commit, so a
/// failing listener means the write succeeded but a reaction to it did not, and
/// swallowing that would hide it.
/// </remarks>
internal sealed class DomainEventDispatcher : IDomainEventDispatcher
{
    private static readonly ConcurrentDictionary<Type, Type> ListenerTypes = new();

    private readonly IServiceProvider _serviceProvider;

    /// <summary>Initialises the dispatcher.</summary>
    /// <param name="serviceProvider">Scope the listeners are resolved from.</param>
    public DomainEventDispatcher(IServiceProvider serviceProvider) =>
        _serviceProvider = serviceProvider;

    /// <inheritdoc />
    public async Task DispatchAsync(
        IReadOnlyCollection<IDomainEvent> domainEvents,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(domainEvents);

        foreach (var domainEvent in domainEvents)
        {
            var listenerType = ListenerTypes.GetOrAdd(
                domainEvent.GetType(),
                static eventType => typeof(IDomainEventListener<>).MakeGenericType(eventType));

            foreach (var listener in _serviceProvider.GetServices(listenerType))
            {
                if (listener is null)
                {
                    continue;
                }

                await InvokeAsync(listener, domainEvent, cancellationToken);
            }
        }
    }

    private static Task InvokeAsync(object listener, IDomainEvent domainEvent, CancellationToken cancellationToken)
    {
        // The closed interface is known only at run time, so the call goes
        // through the resolved listener's single method rather than a cast.
        var method = listener.GetType().GetMethod(nameof(IDomainEventListener<IDomainEvent>.HandleAsync))
            ?? throw new InvalidOperationException(
                $"'{listener.GetType()}' does not expose a HandleAsync method.");

        return (Task?)method.Invoke(listener, [domainEvent, cancellationToken])
            ?? Task.CompletedTask;
    }
}
