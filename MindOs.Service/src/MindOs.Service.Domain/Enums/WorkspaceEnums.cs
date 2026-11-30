namespace MindOs.Service.Domain.Enums;

/// <summary>Lifecycle of a to-do item.</summary>
/// <remarks>
/// Named <c>TaskItemStatus</c> rather than <c>TaskStatus</c>, and the aggregate
/// <c>TaskItem</c> rather than <c>Task</c>, because both would otherwise collide
/// with <see cref="System.Threading.Tasks"/> types that implicit usings bring
/// into every file. The PostgreSQL enum is still named <c>TaskStatus</c> and the
/// wire format still serialises the member names, so neither the database nor
/// the client sees this rename.
/// </remarks>
public enum TaskItemStatus
{
    /// <summary>Not started.</summary>
    Todo = 0,

    /// <summary>Being worked on.</summary>
    InProgress = 1,

    /// <summary>Finished.</summary>
    Done = 2,

    /// <summary>Abandoned.</summary>
    Cancelled = 3,
}

/// <summary>How urgent a to-do item is.</summary>
public enum TaskItemPriority
{
    /// <summary>Can wait indefinitely.</summary>
    Low = 0,

    /// <summary>Normal priority.</summary>
    Medium = 1,

    /// <summary>Should be done soon.</summary>
    High = 2,

    /// <summary>Needs doing now.</summary>
    Urgent = 3,
}
