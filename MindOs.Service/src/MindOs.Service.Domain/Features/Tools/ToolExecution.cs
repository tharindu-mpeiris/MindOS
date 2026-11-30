using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Tools;

/// <summary>
/// One attempt to run a tool on an agent's behalf, and what came of it.
/// </summary>
/// <remarks>
/// Written whether the call succeeded or not. This is the audit trail for
/// everything an agent actually did, so a failed or unconfirmed attempt is as
/// important to record as a successful one.
/// </remarks>
public sealed class ToolExecution : AggregateRoot<Guid>
{
    private ToolExecution(
        Guid id,
        Guid turnId,
        Guid userId,
        string toolName,
        ToolSource toolSource,
        SideEffectClass sideEffect,
        string arguments,
        DateTimeOffset createdAt)
        : base(id)
    {
        TurnId = turnId;
        UserId = userId;
        ToolName = toolName;
        ToolSource = toolSource;
        SideEffect = sideEffect;
        Arguments = arguments;
        Attempts = 1;
        ConfirmationRequired = sideEffect is not SideEffectClass.Read;
        CreatedAt = createdAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private ToolExecution()
    {
        ToolName = string.Empty;
        Arguments = "{}";
    }

    /// <summary>The turn that called the tool.</summary>
    public Guid TurnId { get; private set; }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Which tool was called.</summary>
    public string ToolName { get; private set; }

    /// <summary>Where its implementation came from.</summary>
    public ToolSource ToolSource { get; private set; }

    /// <summary>What it was capable of doing.</summary>
    public SideEffectClass SideEffect { get; private set; }

    /// <summary>The arguments it was called with, as JSONB.</summary>
    public string Arguments { get; private set; }

    /// <summary>What it returned, as JSONB.</summary>
    public string? Result { get; private set; }

    /// <summary>Whether the call succeeded.</summary>
    public bool Ok { get; private set; }

    /// <summary>Classification of the failure, for grouping in telemetry.</summary>
    public string? ErrorClass { get; private set; }

    /// <summary>The failure message.</summary>
    public string? ErrorMessage { get; private set; }

    /// <summary>How many times the call was attempted.</summary>
    public int Attempts { get; private set; }

    /// <summary>How long the last attempt took.</summary>
    public int? DurationMs { get; private set; }

    /// <summary>Whether the call exceeded its deadline.</summary>
    public bool TimedOut { get; private set; }

    /// <summary>
    /// Caller-supplied key that makes a retry safe to repeat.
    /// </summary>
    /// <remarks>
    /// Required for anything that writes or reaches a third party, so a retry
    /// after a timeout cannot send the same message twice.
    /// </remarks>
    public string? IdempotencyKey { get; private set; }

    /// <summary>Whether the user had to approve the call.</summary>
    public bool ConfirmationRequired { get; private set; }

    /// <summary>Whether the user approved it.</summary>
    public bool ConfirmedByUser { get; private set; }

    /// <summary>Which MCP server served the tool, when one did.</summary>
    public Guid? McpServerId { get; private set; }

    /// <summary>When the call was recorded.</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>
    /// Whether the call may proceed: either it needs no approval, or it has it.
    /// </summary>
    public bool IsAuthorised => !ConfirmationRequired || ConfirmedByUser;

    /// <summary>Records an attempt to call a tool.</summary>
    /// <param name="turnId">The calling turn.</param>
    /// <param name="userId">The owning user.</param>
    /// <param name="toolName">Which tool.</param>
    /// <param name="toolSource">Where it comes from.</param>
    /// <param name="sideEffect">What it can do.</param>
    /// <param name="arguments">Arguments, as JSON.</param>
    /// <param name="idempotencyKey">Retry-safety key.</param>
    /// <param name="mcpServerId">Serving MCP server, if any.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The execution record.</returns>
    public static ToolExecution Create(
        Guid turnId,
        Guid userId,
        string toolName,
        ToolSource toolSource,
        SideEffectClass sideEffect,
        string arguments,
        string? idempotencyKey,
        Guid? mcpServerId,
        DateTimeOffset now) =>
        new(Guid.CreateVersion7(), turnId, userId, toolName, toolSource, sideEffect, arguments, now)
        {
            IdempotencyKey = idempotencyKey,
            McpServerId = mcpServerId,
        };

    /// <summary>Records the user's approval.</summary>
    public void Confirm() => ConfirmedByUser = true;

    /// <summary>Notes a further attempt.</summary>
    public void RecordRetry() => Attempts++;

    /// <summary>Records a successful call.</summary>
    /// <param name="result">What it returned, as JSON.</param>
    /// <param name="durationMs">How long it took.</param>
    public void Succeed(string? result, int durationMs)
    {
        Ok = true;
        Result = result;
        DurationMs = durationMs;
        ErrorClass = null;
        ErrorMessage = null;
    }

    /// <summary>Records a failed call.</summary>
    /// <param name="errorClass">Classification for telemetry.</param>
    /// <param name="errorMessage">The failure message.</param>
    /// <param name="durationMs">How long it took.</param>
    /// <param name="timedOut">Whether it exceeded its deadline.</param>
    public void Fail(string errorClass, string? errorMessage, int? durationMs, bool timedOut)
    {
        Ok = false;
        ErrorClass = errorClass;
        ErrorMessage = errorMessage;
        DurationMs = durationMs;
        TimedOut = timedOut;
    }
}
