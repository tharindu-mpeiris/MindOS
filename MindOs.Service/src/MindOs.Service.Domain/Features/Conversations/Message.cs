using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Conversations;

/// <summary>
/// One message in a <see cref="Chat"/>.
/// </summary>
/// <remarks>
/// Immutable once written. A conversation is a record of what was said, so an
/// edit would make the transcript disagree with the context the model actually
/// received.
/// </remarks>
public sealed class Message : AggregateRoot<Guid>
{
    private Message(
        Guid id,
        Guid chatId,
        Guid userId,
        MessageRole role,
        string content,
        Guid? turnId,
        DateTimeOffset createdAt)
        : base(id)
    {
        ChatId = chatId;
        UserId = userId;
        Role = role;
        Content = content;
        TurnId = turnId;
        Metadata = "{}";
        CreatedAt = createdAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private Message()
    {
        Content = string.Empty;
        Metadata = "{}";
    }

    /// <summary>The thread this message belongs to.</summary>
    public Guid ChatId { get; private set; }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Who wrote it.</summary>
    public MessageRole Role { get; private set; }

    /// <summary>The message body.</summary>
    public string Content { get; private set; }

    /// <summary>
    /// The agent turn that produced it, when it came from the agent runtime.
    /// </summary>
    /// <remarks>
    /// What links a transcript line to its tool calls, token counts and
    /// latencies, so a slow or wrong answer can be traced back to the turn that
    /// produced it.
    /// </remarks>
    public Guid? TurnId { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <summary>When it was written.</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Appends a message.</summary>
    /// <param name="chatId">The thread.</param>
    /// <param name="userId">The owning user.</param>
    /// <param name="role">Who wrote it.</param>
    /// <param name="content">The body.</param>
    /// <param name="turnId">Originating agent turn, if any.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The message.</returns>
    public static Message Create(
        Guid chatId,
        Guid userId,
        MessageRole role,
        string content,
        Guid? turnId,
        DateTimeOffset now) =>
        new(Guid.CreateVersion7(), chatId, userId, role, content, turnId, now);

    /// <summary>Attaches or replaces the metadata document.</summary>
    /// <param name="metadata">A JSON object.</param>
    public void SetMetadata(string metadata)
    {
        if (!string.IsNullOrWhiteSpace(metadata))
        {
            Metadata = metadata;
        }
    }
}
