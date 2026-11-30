namespace MindOs.Service.Domain.Enums;

/// <summary>Lifecycle of a mission.</summary>
public enum MissionStatus
{
    /// <summary>Created but not started.</summary>
    Planned = 0,

    /// <summary>Executing.</summary>
    Running = 1,

    /// <summary>Suspended, resumable.</summary>
    Paused = 2,

    /// <summary>Finished successfully.</summary>
    Completed = 3,

    /// <summary>Stopped deliberately before completion.</summary>
    Aborted = 4,

    /// <summary>Stopped by an error.</summary>
    Failed = 5,
}

/// <summary>
/// The fixed pipeline every mission walks, in order.
/// </summary>
/// <remarks>
/// Declaration order is pipeline order, and the HUD renders the phases in it.
/// Inserting a member in the middle therefore reorders the pipeline.
/// </remarks>
public enum MissionPhaseKey
{
    /// <summary>Map the target surface.</summary>
    Recon = 0,

    /// <summary>Enumerate services.</summary>
    Scan = 1,

    /// <summary>Correlate solution paths.</summary>
    Analyze = 2,

    /// <summary>Single-objective execution.</summary>
    Execute = 3,

    /// <summary>Compile findings.</summary>
    Report = 4,
}

/// <summary>State of one phase within a mission's pipeline.</summary>
public enum MissionPhaseStatus
{
    /// <summary>Not yet reached.</summary>
    Pending = 0,

    /// <summary>Currently executing. At most one phase per mission.</summary>
    Active = 1,

    /// <summary>Completed.</summary>
    Done = 2,

    /// <summary>Passed over without executing.</summary>
    Skipped = 3,
}

/// <summary>State of one objective within a phase.</summary>
public enum MissionObjectiveStatus
{
    /// <summary>Waiting to run.</summary>
    Queued = 0,

    /// <summary>Executing.</summary>
    Running = 1,

    /// <summary>Completed.</summary>
    Done = 2,

    /// <summary>Did not complete.</summary>
    Failed = 3,
}

/// <summary>Severity of a mission terminal-log line.</summary>
public enum MissionLogLevel
{
    /// <summary>A step succeeded.</summary>
    Ok = 0,

    /// <summary>A step started.</summary>
    Run = 1,

    /// <summary>Informational.</summary>
    Info = 2,

    /// <summary>Something needs attention but did not stop the mission.</summary>
    Warn = 3,

    /// <summary>A failure.</summary>
    Error = 4,
}

/// <summary>The gauges on the HUD's metric row.</summary>
public enum MissionMetricKey
{
    /// <summary>Single-objective lock held, as a percentage.</summary>
    FocusIntensity = 0,

    /// <summary>Confidence in the chosen route, as a percentage.</summary>
    PathConfidence = 1,

    /// <summary>Tool calls per second.</summary>
    ToolThroughput = 2,

    /// <summary>Turn-latency band.</summary>
    Heartbeat = 3,
}

/// <summary>Which HUD panel a signal is rendered in.</summary>
public enum MissionSignalGroup
{
    /// <summary>Safety posture: isolation, egress, oversight.</summary>
    External = 0,

    /// <summary>Context sources deliberately held back.</summary>
    Suppression = 1,
}

/// <summary>
/// Condition of a mission signal. External and suppression signals share one
/// vocabulary because they render identically — a dot, a label and a state word.
/// </summary>
public enum MissionSignalState
{
    /// <summary>Constraint is being enforced.</summary>
    Held = 0,

    /// <summary>Traffic is denied outright.</summary>
    Blocked = 1,

    /// <summary>Observed but not intervened on.</summary>
    Watching = 2,

    /// <summary>Partially admitted through a filter.</summary>
    Filtered = 3,

    /// <summary>Admitted at a reduced rate.</summary>
    Throttled = 4,

    /// <summary>Operating below normal capability.</summary>
    Degraded = 5,
}

/// <summary>How a node or edge of the solution-path search space is classified.</summary>
public enum PathRelevance
{
    /// <summary>On the chosen route.</summary>
    Relevant = 0,

    /// <summary>Still a candidate.</summary>
    Exploring = 1,

    /// <summary>Ruled out.</summary>
    Pruned = 2,
}
