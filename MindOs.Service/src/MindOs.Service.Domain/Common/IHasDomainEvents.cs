namespace MindOs.Service.Domain.Common;

/// <summary>
/// Exposes an aggregate's raised events without naming its identifier type.
/// </summary>
/// <remarks>
/// Exists because the unit of work collects events from every tracked
/// aggregate at once, and <see cref="AggregateRoot{TId}"/> is generic — there
/// is no closed type it could cast the change tracker's entries to.
/// </remarks>
public interface IHasDomainEvents
{
    /// <summary>Events raised since the aggregate was loaded.</summary>
    IReadOnlyList<IDomainEvent> DomainEvents { get; }

    /// <summary>Clears the recorded events once they have been dispatched.</summary>
    void ClearDomainEvents();
}
