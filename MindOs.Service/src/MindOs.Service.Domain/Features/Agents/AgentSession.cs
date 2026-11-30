using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Agents;

/// <summary>
/// A conversation with an agent, and the running totals for it.
/// </summary>
/// <remarks>
/// Turns are a separate aggregate. The counters here are maintained
/// incrementally as each turn closes rather than aggregated on read, because
/// the HUD shows them live and summing a long session's turns on every frame
/// would be the most expensive query in the request path.
/// </remarks>
public sealed class AgentSession : AggregateRoot<Guid>, IAuditableEntity
{
    private AgentSession(
        Guid id,
        Guid userId,
        Guid agentId,
        Guid? chatId,
        SessionModality modality,
        DateTimeOffset startedAt)
        : base(id)
    {
        UserId = userId;
        AgentId = agentId;
        ChatId = chatId;
        Modality = modality;
        Status = AgentSessionStatus.Active;
        Metadata = "{}";
        StartedAt = startedAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private AgentSession() => Metadata = "{}";

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>The agent handling the session.</summary>
    public Guid AgentId { get; private set; }

    /// <summary>The chat thread this session writes its transcript to, if any.</summary>
    public Guid? ChatId { get; private set; }

    /// <summary>Whether the user is typing or speaking.</summary>
    public SessionModality Modality { get; private set; }

    /// <summary>Lifecycle state.</summary>
    public AgentSessionStatus Status { get; private set; }

    /// <summary>Turns taken so far.</summary>
    public int TurnCount { get; private set; }

    /// <summary>Tokens consumed across every turn.</summary>
    public int TotalTokens { get; private set; }

    /// <summary>
    /// Spend across every turn, in US dollars.
    /// </summary>
    /// <remarks>
    /// <see cref="decimal"/>, not <see cref="double"/>. Per-turn costs are
    /// fractions of a cent and a session can run to thousands of turns, so
    /// binary floating point would accumulate a visible rounding error in a
    /// figure the user is billed against.
    /// </remarks>
    public decimal TotalCostUsd { get; private set; }

    /// <summary>Rolling summary used to keep context small on long sessions.</summary>
    public string? Summary { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <summary>When the session opened.</summary>
    public DateTimeOffset StartedAt { get; private set; }

    /// <summary>When the last turn completed.</summary>
    public DateTimeOffset? LastTurnAt { get; private set; }

    /// <summary>When the session closed.</summary>
    public DateTimeOffset? EndedAt { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Whether the session still accepts turns.</summary>
    public bool IsOpen => Status == AgentSessionStatus.Active;

    /// <summary>Opens a session.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="agentId">The agent handling it.</param>
    /// <param name="modality">Typed or spoken.</param>
    /// <param name="chatId">Transcript thread, if any.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The session.</returns>
    public static AgentSession Open(
        Guid userId,
        Guid agentId,
        SessionModality modality,
        Guid? chatId,
        DateTimeOffset now) =>
        new(Guid.CreateVersion7(), userId, agentId, chatId, modality, now);

    /// <summary>
    /// Folds a completed turn into the session's running totals.
    /// </summary>
    /// <param name="tokens">Tokens the turn consumed.</param>
    /// <param name="costUsd">What the turn cost.</param>
    /// <param name="now">Current instant.</param>
    public void RecordTurn(int tokens, decimal costUsd, DateTimeOffset now)
    {
        TurnCount++;
        TotalTokens += tokens;
        TotalCostUsd += costUsd;
        LastTurnAt = now;
    }

    /// <summary>Replaces the rolling summary.</summary>
    /// <param name="summary">The new summary.</param>
    public void SetSummary(string? summary) => Summary = summary;

    /// <summary>Closes the session normally.</summary>
    /// <param name="now">Current instant.</param>
    public void End(DateTimeOffset now)
    {
        if (!IsOpen)
        {
            return;
        }

        Status = AgentSessionStatus.Ended;
        EndedAt = now;
    }

    /// <summary>Closes the session because it moved to another agent.</summary>
    /// <param name="now">Current instant.</param>
    public void HandOff(DateTimeOffset now)
    {
        Status = AgentSessionStatus.HandedOff;
        EndedAt = now;
    }

    /// <summary>Closes the session because it failed.</summary>
    /// <param name="now">Current instant.</param>
    public void Fail(DateTimeOffset now)
    {
        Status = AgentSessionStatus.Failed;
        EndedAt = now;
    }
}
