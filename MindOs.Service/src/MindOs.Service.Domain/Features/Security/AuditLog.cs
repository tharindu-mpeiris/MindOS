using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Security;

/// <summary>
/// A record of something that changed, who changed it, and what it looked like
/// before and after.
/// </summary>
/// <remarks>
/// Append-only and never updated. An audit entry that can be edited is not an
/// audit entry.
/// </remarks>
public sealed class AuditLog : AggregateRoot<Guid>
{
    private AuditLog(
        Guid id,
        Guid userId,
        AuditActor actor,
        string action,
        string resource,
        Guid? turnId,
        string? before,
        string? after,
        DateTimeOffset createdAt)
        : base(id)
    {
        UserId = userId;
        Actor = actor;
        Action = action;
        Resource = resource;
        TurnId = turnId;
        Before = before;
        After = after;
        Metadata = "{}";
        CreatedAt = createdAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private AuditLog()
    {
        Action = string.Empty;
        Resource = string.Empty;
        Metadata = "{}";
    }

    /// <summary>The user whose data was affected.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Who performed the action.</summary>
    public AuditActor Actor { get; private set; }

    /// <summary>What was done, as a stable verb such as <c>mission.advance</c>.</summary>
    public string Action { get; private set; }

    /// <summary>
    /// What it was done to, as a type-and-id reference such as
    /// <c>mission:0193...</c>.
    /// </summary>
    public string Resource { get; private set; }

    /// <summary>
    /// The turn that caused it, when an agent did.
    /// </summary>
    /// <remarks>
    /// What makes an agent's action traceable to the conversation that prompted
    /// it, which is the question actually asked after an agent does something
    /// unexpected.
    /// </remarks>
    public Guid? TurnId { get; private set; }

    /// <summary>State before the change, as JSONB.</summary>
    public string? Before { get; private set; }

    /// <summary>State after the change, as JSONB.</summary>
    public string? After { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <summary>When it was recorded.</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Records an action.</summary>
    /// <param name="userId">The affected user.</param>
    /// <param name="actor">Who did it.</param>
    /// <param name="action">What was done.</param>
    /// <param name="resource">What it was done to.</param>
    /// <param name="now">Current instant.</param>
    /// <param name="turnId">Causing turn, if an agent acted.</param>
    /// <param name="before">Prior state, as JSON.</param>
    /// <param name="after">Resulting state, as JSON.</param>
    /// <returns>The entry.</returns>
    public static AuditLog Record(
        Guid userId,
        AuditActor actor,
        string action,
        string resource,
        DateTimeOffset now,
        Guid? turnId = null,
        string? before = null,
        string? after = null) =>
        new(Guid.CreateVersion7(), userId, actor, action, resource, turnId, before, after, now);
}
