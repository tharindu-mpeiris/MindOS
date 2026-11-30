namespace MindOs.Service.Domain.Features.Agents;

/// <summary>
/// What a turn is doing right now.
/// </summary>
/// <remarks>
/// Stored as free text in the legacy schema; modelled as an enum here so an
/// unknown state cannot be written. The member names derive to the same wire
/// values the old rows used (<c>CONTEXT_BUILD</c>, <c>TOOL_EXEC</c>, …).
/// </remarks>
public enum TurnState
{
    /// <summary>Nothing in flight.</summary>
    Idle = 0,

    /// <summary>Waiting for the user to finish speaking.</summary>
    Listening = 1,

    /// <summary>Converting speech to text.</summary>
    Transcribing = 2,

    /// <summary>Assembling the prompt context.</summary>
    ContextBuild = 3,

    /// <summary>The model is reasoning.</summary>
    Reasoning = 4,

    /// <summary>A tool is executing.</summary>
    ToolExec = 5,

    /// <summary>Waiting for the user to approve a write or external tool.</summary>
    AwaitingConfirm = 6,

    /// <summary>Producing the reply text.</summary>
    Responding = 7,

    /// <summary>Speaking the reply.</summary>
    Speaking = 8,

    /// <summary>The user cut the turn off.</summary>
    Interrupted = 9,

    /// <summary>Retrying after a recoverable failure.</summary>
    Recovering = 10,

    /// <summary>Moving the session to another agent.</summary>
    Handoff = 11,

    /// <summary>The turn failed.</summary>
    Failed = 12,
}
