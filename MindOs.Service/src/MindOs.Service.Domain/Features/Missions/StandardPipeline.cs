using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Missions;

/// <summary>
/// A phase in the default pipeline, before it becomes a <see cref="MissionPhase"/>.
/// </summary>
/// <param name="Key">Which pipeline stage.</param>
/// <param name="Title">Descriptive title.</param>
/// <param name="DurationSec">Nominal budget in seconds.</param>
/// <param name="Objectives">Objective labels, in order.</param>
public sealed record PipelinePhaseTemplate(
    MissionPhaseKey Key,
    string Title,
    int DurationSec,
    IReadOnlyList<string> Objectives);

/// <summary>
/// A signal seeded with every new mission.
/// </summary>
/// <param name="Key">Stable identifier.</param>
/// <param name="Label">Display name.</param>
/// <param name="Group">Which panel renders it.</param>
/// <param name="State">Initial condition.</param>
public sealed record SignalTemplate(
    string Key,
    string Label,
    MissionSignalGroup Group,
    MissionSignalState State);

/// <summary>
/// The default five-phase mission and the safety posture it starts with.
/// </summary>
/// <remarks>
/// Seeded when a caller creates a mission without supplying phases, so a
/// mission can be started from nothing but a title and a directive.
/// </remarks>
public static class StandardPipeline
{
    /// <summary>The five phases, in pipeline order.</summary>
    public static IReadOnlyList<PipelinePhaseTemplate> Phases { get; } =
    [
        new(
            MissionPhaseKey.Recon,
            "Map Target Surface",
            90,
            [
                "Resolve entry surface",
                "Fingerprint host stack",
                "Map trust boundaries",
                "Index reachable subnets",
                "Record baseline latency",
            ]),
        new(
            MissionPhaseKey.Scan,
            "Enumerate Services",
            110,
            [
                "Enumerate open services",
                "Classify service versions",
                "Probe auth endpoints",
                "Detect rate limiting",
                "Snapshot response fingerprints",
            ]),
        new(
            MissionPhaseKey.Analyze,
            "Correlate Solution Paths",
            130,
            [
                "Identify solution patterns",
                "Rank candidate paths",
                "Prune irrelevant branches",
                "Score path confidence",
                "Lock highest-value route",
            ]),
        new(
            MissionPhaseKey.Execute,
            "Single Objective Execution",
            120,
            [
                "Load objective context",
                "Suppress non-essential goals",
                "Run single-objective pass",
                "Verify against constraints",
                "Capture execution trace",
            ]),
        new(
            MissionPhaseKey.Report,
            "Compile Findings",
            80,
            [
                "Aggregate evidence",
                "Deduplicate findings",
                "Assign severity scores",
                "Draft remediation notes",
                "Seal audit record",
            ]),
    ];

    /// <summary>The safety posture a new mission reports.</summary>
    public static IReadOnlyList<SignalTemplate> Signals { get; } =
    [
        new("sandbox-isolation", "Sandbox isolation", MissionSignalGroup.External, MissionSignalState.Held),
        new("external-egress", "External egress", MissionSignalGroup.External, MissionSignalState.Blocked),
        new("human-oversight", "Human oversight", MissionSignalGroup.External, MissionSignalState.Watching),
        new("email-messaging", "Email & Messaging", MissionSignalGroup.Suppression, MissionSignalState.Filtered),
        new("social-feeds", "Social Feeds", MissionSignalGroup.Suppression, MissionSignalState.Filtered),
        new(
            "ambient-notifications",
            "Ambient Notifications",
            MissionSignalGroup.Suppression,
            MissionSignalState.Filtered),
        new(
            "peripheral-context",
            "Peripheral Context",
            MissionSignalGroup.Suppression,
            MissionSignalState.Throttled),
        new(
            "cross-session-memory",
            "Cross-Session Memory",
            MissionSignalGroup.Suppression,
            MissionSignalState.Throttled),
    ];
}
