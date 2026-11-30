using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Agents;

/// <summary>
/// One non-conversational invocation of an agent, such as a background job.
/// </summary>
/// <remarks>
/// Distinct from <see cref="AgentTurn"/>, which is a turn inside a
/// conversation. A run has no session, no transcript and no latency budget — it
/// is the agent used as a worker rather than as an interlocutor.
/// </remarks>
public sealed class AgentRun : AggregateRoot<Guid>
{
    private AgentRun(Guid id, Guid agentId, Guid userId, string input, DateTimeOffset startedAt)
        : base(id)
    {
        AgentId = agentId;
        UserId = userId;
        Input = input;
        Steps = "[]";
        Status = AgentRunStatus.Running;
        StartedAt = startedAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private AgentRun()
    {
        Input = "{}";
        Steps = "[]";
    }

    /// <summary>The agent that ran.</summary>
    public Guid AgentId { get; private set; }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Outcome.</summary>
    public AgentRunStatus Status { get; private set; }

    /// <summary>What the run was given, as JSONB.</summary>
    public string Input { get; private set; }

    /// <summary>What the run produced, as JSONB.</summary>
    public string? Output { get; private set; }

    /// <summary>The reasoning and tool trace, as a JSONB array.</summary>
    public string Steps { get; private set; }

    /// <summary>Why it failed, when it did.</summary>
    public string? Error { get; private set; }

    /// <summary>When the run started.</summary>
    public DateTimeOffset StartedAt { get; private set; }

    /// <summary>When the run finished.</summary>
    public DateTimeOffset? EndedAt { get; private set; }

    /// <summary>Starts a run.</summary>
    /// <param name="agentId">The agent to run.</param>
    /// <param name="userId">The owning user.</param>
    /// <param name="input">Input document, as JSON.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The run.</returns>
    public static AgentRun Start(Guid agentId, Guid userId, string input, DateTimeOffset now) =>
        new(Guid.CreateVersion7(), agentId, userId, string.IsNullOrWhiteSpace(input) ? "{}" : input, now);

    /// <summary>Records a successful run.</summary>
    /// <param name="output">Output document, as JSON.</param>
    /// <param name="steps">Trace, as a JSON array.</param>
    /// <param name="now">Current instant.</param>
    public void Succeed(string? output, string? steps, DateTimeOffset now)
    {
        Status = AgentRunStatus.Succeeded;
        Output = output;
        Steps = string.IsNullOrWhiteSpace(steps) ? Steps : steps;
        EndedAt = now;
    }

    /// <summary>Records a failed run.</summary>
    /// <param name="error">Why it failed.</param>
    /// <param name="steps">Trace up to the failure, as a JSON array.</param>
    /// <param name="now">Current instant.</param>
    public void Fail(string error, string? steps, DateTimeOffset now)
    {
        Status = AgentRunStatus.Failed;
        Error = error;
        Steps = string.IsNullOrWhiteSpace(steps) ? Steps : steps;
        EndedAt = now;
    }

    /// <summary>Records a run stopped before completion.</summary>
    /// <param name="now">Current instant.</param>
    public void Cancel(DateTimeOffset now)
    {
        Status = AgentRunStatus.Cancelled;
        EndedAt = now;
    }
}
