namespace MindOs.Service.Domain.Common;

/// <summary>
/// Consistency boundary for a cluster of entities. Only aggregate roots get a
/// repository, which is what stops callers mutating a child entity behind its
/// parent's invariants.
/// </summary>
/// <typeparam name="TId">The identifier type.</typeparam>
public abstract class AggregateRoot<TId> : Entity<TId>, IHasDomainEvents
    where TId : notnull
{
    private readonly List<IDomainEvent> _domainEvents = [];

    /// <summary>Initialises an aggregate root.</summary>
    /// <param name="id">The identifier.</param>
    protected AggregateRoot(TId id) : base(id)
    {
    }

    /// <summary>Parameterless constructor for EF Core materialisation only.</summary>
    protected AggregateRoot()
    {
    }

    /// <summary>
    /// Events raised since the aggregate was loaded, in the order they were
    /// raised.
    /// </summary>
    public IReadOnlyList<IDomainEvent> DomainEvents => _domainEvents.AsReadOnly();

    /// <summary>Records an event to be published after the commit succeeds.</summary>
    /// <param name="domainEvent">The event.</param>
    protected void Raise(IDomainEvent domainEvent)
    {
        ArgumentNullException.ThrowIfNull(domainEvent);
        _domainEvents.Add(domainEvent);
    }

    /// <summary>
    /// Clears the recorded events. Called by the unit of work once they have
    /// been dispatched.
    /// </summary>
    public void ClearDomainEvents() => _domainEvents.Clear();
}
