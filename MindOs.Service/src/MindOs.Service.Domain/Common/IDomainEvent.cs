namespace MindOs.Service.Domain.Common;

/// <summary>
/// Something that happened in the domain and that other slices may react to.
/// </summary>
/// <remarks>
/// Events are collected on the aggregate and dispatched by the unit of work
/// after the transaction commits, never before. The legacy API emitted its
/// mission and graph events inline, which meant a failed commit could still
/// have pushed a socket frame describing a change that never persisted.
/// </remarks>
public interface IDomainEvent
{
    /// <summary>When the event occurred, in UTC.</summary>
    DateTimeOffset OccurredAt { get; }
}
