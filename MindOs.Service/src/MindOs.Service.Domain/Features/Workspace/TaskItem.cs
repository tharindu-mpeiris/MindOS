using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Workspace;

/// <summary>
/// A to-do item.
/// </summary>
/// <remarks>
/// Named <c>TaskItem</c> rather than <c>Task</c> to avoid colliding with
/// <see cref="System.Threading.Tasks.Task"/>, which implicit usings bring into
/// every file. The table is still <c>tasks</c>.
/// </remarks>
public sealed class TaskItem : AggregateRoot<Guid>, IAuditableEntity
{
    private TaskItem(
        Guid id,
        Guid userId,
        string title,
        string? description,
        TaskItemPriority priority,
        DateTimeOffset? dueAt,
        IReadOnlyList<string> tags)
        : base(id)
    {
        UserId = userId;
        Title = title;
        Description = description;
        Priority = priority;
        DueAt = dueAt;
        Tags = tags;
        Status = TaskItemStatus.Todo;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private TaskItem()
    {
        Title = string.Empty;
        Tags = [];
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>What needs doing.</summary>
    public string Title { get; private set; }

    /// <summary>Optional detail.</summary>
    public string? Description { get; private set; }

    /// <summary>Current state.</summary>
    public TaskItemStatus Status { get; private set; }

    /// <summary>How urgent it is.</summary>
    public TaskItemPriority Priority { get; private set; }

    /// <summary>When it is due, if it has a deadline.</summary>
    public DateTimeOffset? DueAt { get; private set; }

    /// <summary>When it was completed, if it was.</summary>
    public DateTimeOffset? CompletedAt { get; private set; }

    /// <summary>Free-form labels, stored as a PostgreSQL text array.</summary>
    public IReadOnlyList<string> Tags { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Whether the item is past its deadline and still open.</summary>
    /// <param name="now">Current instant.</param>
    /// <returns><see langword="true"/> when overdue.</returns>
    public bool IsOverdue(DateTimeOffset now) =>
        DueAt is not null
        && Status is TaskItemStatus.Todo or TaskItemStatus.InProgress
        && now > DueAt.Value;

    /// <summary>Creates an item.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="title">What needs doing.</param>
    /// <param name="description">Optional detail.</param>
    /// <param name="priority">How urgent, or null for medium.</param>
    /// <param name="dueAt">Deadline, if any.</param>
    /// <param name="tags">Labels.</param>
    /// <returns>The item.</returns>
    public static TaskItem Create(
        Guid userId,
        string title,
        string? description,
        TaskItemPriority? priority,
        DateTimeOffset? dueAt,
        IReadOnlyList<string>? tags) =>
        new(
            Guid.CreateVersion7(),
            userId,
            title.Trim(),
            description,
            priority ?? TaskItemPriority.Medium,
            dueAt,
            tags ?? []);

    /// <summary>Moves the item to a new state.</summary>
    /// <param name="status">The new state.</param>
    /// <param name="now">Current instant.</param>
    public void SetStatus(TaskItemStatus status, DateTimeOffset now)
    {
        Status = status;

        // Reopening clears the completion stamp, so a reopened item does not
        // report a completion date in the past.
        CompletedAt = status is TaskItemStatus.Done ? now : null;
    }

    /// <summary>Edits the item's fields.</summary>
    /// <param name="title">New title, or null to leave unchanged.</param>
    /// <param name="description">New detail, or null to leave unchanged.</param>
    /// <param name="priority">New priority, or null to leave unchanged.</param>
    /// <param name="dueAt">New deadline, or null to leave unchanged.</param>
    /// <param name="tags">New labels, or null to leave unchanged.</param>
    public void Update(
        string? title,
        string? description,
        TaskItemPriority? priority,
        DateTimeOffset? dueAt,
        IReadOnlyList<string>? tags)
    {
        if (!string.IsNullOrWhiteSpace(title))
        {
            Title = title.Trim();
        }

        if (description is not null)
        {
            Description = description;
        }

        if (priority is not null)
        {
            Priority = priority.Value;
        }

        if (dueAt is not null)
        {
            DueAt = dueAt;
        }

        if (tags is not null)
        {
            Tags = tags;
        }
    }
}
