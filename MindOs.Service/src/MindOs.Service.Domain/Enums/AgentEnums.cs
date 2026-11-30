namespace MindOs.Service.Domain.Enums;

/// <summary>Role an agent is configured to play.</summary>
public enum AgentKind
{
    /// <summary>General-purpose conversational agent.</summary>
    Assistant = 0,

    /// <summary>Classifies and routes work to another agent.</summary>
    Triage = 1,

    /// <summary>Narrow, domain-specific agent.</summary>
    Specialist = 2,
}

/// <summary>Outcome of a single agent run.</summary>
public enum AgentRunStatus
{
    /// <summary>In progress.</summary>
    Running = 0,

    /// <summary>Finished successfully.</summary>
    Succeeded = 1,

    /// <summary>Finished with an error.</summary>
    Failed = 2,

    /// <summary>Stopped before completion.</summary>
    Cancelled = 3,
}

/// <summary>Lifecycle of a conversation session with an agent.</summary>
public enum AgentSessionStatus
{
    /// <summary>Open and accepting turns.</summary>
    Active = 0,

    /// <summary>Closed normally.</summary>
    Ended = 1,

    /// <summary>Transferred to another agent or session.</summary>
    HandedOff = 2,

    /// <summary>Closed by an error.</summary>
    Failed = 3,
}

/// <summary>How the user is interacting with a session.</summary>
public enum SessionModality
{
    /// <summary>Typed.</summary>
    Text = 0,

    /// <summary>Spoken.</summary>
    Voice = 1,
}

/// <summary>What initiated a turn.</summary>
public enum TurnInputSource
{
    /// <summary>The user typed it.</summary>
    Text = 0,

    /// <summary>The user spoke it.</summary>
    Voice = 1,

    /// <summary>The platform raised it without user input.</summary>
    System = 2,
}

/// <summary>Terminal state of a turn.</summary>
public enum TurnStatus
{
    /// <summary>In progress.</summary>
    Running = 0,

    /// <summary>Produced a complete reply.</summary>
    Completed = 1,

    /// <summary>Cut short by the user, typically by speaking over it.</summary>
    Interrupted = 2,

    /// <summary>Stopped by an error.</summary>
    Failed = 3,

    /// <summary>Exceeded its wall-clock budget.</summary>
    TimedOut = 4,

    /// <summary>Transferred to another agent mid-turn.</summary>
    HandedOff = 5,
}
