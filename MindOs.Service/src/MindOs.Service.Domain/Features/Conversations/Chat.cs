using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Conversations;

/// <summary>
/// A typed conversation thread.
/// </summary>
/// <remarks>
/// Messages are a separate aggregate: a long thread holds thousands, and
/// appending one must not require loading the rest.
/// </remarks>
public sealed class Chat : AggregateRoot<Guid>, IAuditableEntity
{
    /// <summary>Title given to a thread before it has been named.</summary>
    public const string UntitledTitle = "New chat";

    /// <summary>Longest title accepted.</summary>
    public const int MaxTitleLength = 200;

    private Chat(Guid id, Guid userId, string title, string model)
        : base(id)
    {
        UserId = userId;
        Title = title;
        Model = model;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private Chat()
    {
        Title = UntitledTitle;
        Model = string.Empty;
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Thread title, shown in the chat list.</summary>
    public string Title { get; private set; }

    /// <summary>
    /// The model this thread's turns run on.
    /// </summary>
    /// <remarks>
    /// Captured per thread so changing the account default does not rewrite the
    /// history of an existing conversation. Supplied by the caller from
    /// configuration; the legacy column still defaults to <c>gpt-5.5</c>, left
    /// behind by the move to Gemini.
    /// </remarks>
    public string Model { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Opens a thread.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="title">Title, or null for <see cref="UntitledTitle"/>.</param>
    /// <param name="model">The configured default model.</param>
    /// <returns>The thread.</returns>
    public static Chat Create(Guid userId, string? title, string model)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(model);

        var resolved = string.IsNullOrWhiteSpace(title) ? UntitledTitle : title.Trim();

        if (resolved.Length > MaxTitleLength)
        {
            resolved = resolved[..MaxTitleLength];
        }

        return new Chat(Guid.CreateVersion7(), userId, resolved, model);
    }

    /// <summary>Renames the thread.</summary>
    /// <param name="title">The new title.</param>
    public void Rename(string title)
    {
        if (string.IsNullOrWhiteSpace(title))
        {
            return;
        }

        Title = title.Length > MaxTitleLength ? title.Trim()[..MaxTitleLength] : title.Trim();
    }
}
