using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Knowledge;

/// <summary>
/// A note the user wrote.
/// </summary>
public sealed class Note : AggregateRoot<Guid>, IAuditableEntity
{
    private Note(Guid id, Guid userId, string title, string content, IReadOnlyList<string> tags)
        : base(id)
    {
        UserId = userId;
        Title = title;
        Content = content;
        Tags = tags;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private Note()
    {
        Title = string.Empty;
        Content = string.Empty;
        Tags = [];
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Note title.</summary>
    public string Title { get; private set; }

    /// <summary>Note body.</summary>
    public string Content { get; private set; }

    /// <summary>Free-form labels, stored as a PostgreSQL text array.</summary>
    public IReadOnlyList<string> Tags { get; private set; }

    /// <summary>Whether the note is pinned to the top of the list.</summary>
    public bool IsPinned { get; private set; }

    /// <summary>
    /// Whether the note is archived.
    /// </summary>
    /// <remarks>
    /// Archiving hides a note from the list but keeps its embeddings, so the
    /// agent can still retrieve something the user has put away. Deleting is
    /// the operation that removes it from retrieval.
    /// </remarks>
    public bool IsArchived { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Creates a note.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="title">Title.</param>
    /// <param name="content">Body.</param>
    /// <param name="tags">Labels.</param>
    /// <returns>The note, or a validation failure.</returns>
    public static Result<Note> Create(
        Guid userId,
        string title,
        string? content,
        IReadOnlyList<string>? tags)
    {
        if (string.IsNullOrWhiteSpace(title))
        {
            return Result.Failure<Note>(
                DomainError.Validation("note.title_required", "A note needs a title."));
        }

        return Result.Success(new Note(
            Guid.CreateVersion7(),
            userId,
            title.Trim(),
            content ?? string.Empty,
            tags ?? []));
    }

    /// <summary>Edits the note.</summary>
    /// <param name="title">New title, or null to leave unchanged.</param>
    /// <param name="content">New body, or null to leave unchanged.</param>
    /// <param name="tags">New labels, or null to leave unchanged.</param>
    public void Update(string? title, string? content, IReadOnlyList<string>? tags)
    {
        if (!string.IsNullOrWhiteSpace(title))
        {
            Title = title.Trim();
        }

        // Content is clearable: an emptied note is a deliberate edit.
        if (content is not null)
        {
            Content = content;
        }

        if (tags is not null)
        {
            Tags = tags;
        }
    }

    /// <summary>Pins or unpins the note.</summary>
    /// <param name="pinned">Whether it should be pinned.</param>
    public void SetPinned(bool pinned) => IsPinned = pinned;

    /// <summary>Archives or restores the note.</summary>
    /// <param name="archived">Whether it should be archived.</param>
    public void SetArchived(bool archived) => IsArchived = archived;
}
