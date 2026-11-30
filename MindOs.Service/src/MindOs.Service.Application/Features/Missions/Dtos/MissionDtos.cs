using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Application.Features.Missions.Dtos;

/*
  Mission Control contracts — the single source of truth for the HUD.

  One rule governs this file: a DTO never carries a colour. The design these
  types came from expressed every state as a literal hex ('#4ade80' for done,
  '#f87171' for blocked, …) repeated across some forty call sites. Here a state
  is a status enum and the mapping to a colour happens exactly once, in the web
  token layer. That is what lets the accent be re-tinted at runtime without
  touching the API.

  The one exception is Mission.Accent, which is the mission's own theme rather
  than a classification of a state.
*/

/// <summary>The mission header.</summary>
/// <param name="Id">The mission.</param>
/// <param name="Title">Short name shown in the header.</param>
/// <param name="Directive">What the mission is to achieve.</param>
/// <param name="Scope">Operating constraints, shown beside the directive.</param>
/// <param name="Accent">Six-digit hex colour the HUD tints this mission with.</param>
/// <param name="Status">Lifecycle state.</param>
/// <param name="FocusLockPct">How tightly a single objective is held, 0–100.</param>
/// <param name="AgentId">The agent running it, if assigned.</param>
/// <param name="SessionId">The conversation it belongs to, if any.</param>
/// <param name="StartedAt">When it was created.</param>
/// <param name="EndedAt">When it reached a terminal state.</param>
public sealed record MissionDto(
    Guid Id,
    string Title,
    string Directive,
    string Scope,
    string Accent,
    MissionStatus Status,
    double FocusLockPct,
    Guid? AgentId,
    Guid? SessionId,
    DateTimeOffset StartedAt,
    DateTimeOffset? EndedAt);

/// <summary>One unit of work inside a phase.</summary>
/// <param name="Id">The objective.</param>
/// <param name="Label">Short description.</param>
/// <param name="Ordinal">Position within the phase.</param>
/// <param name="Status">Current state.</param>
public sealed record MissionObjectiveDto(
    Guid Id,
    string Label,
    int Ordinal,
    MissionObjectiveStatus Status);

/// <summary>One stage of the pipeline.</summary>
/// <param name="Id">The phase.</param>
/// <param name="Key">Which pipeline stage.</param>
/// <param name="Label">Short pipeline caption.</param>
/// <param name="Title">Descriptive title.</param>
/// <param name="Ordinal">Position in the pipeline.</param>
/// <param name="Status">Current state.</param>
/// <param name="DurationSec">Nominal budget in seconds.</param>
/// <param name="ElapsedSec">Seconds since the phase became active.</param>
/// <param name="ProgressPct">
/// 0–100, derived server-side so every client agrees rather than each computing
/// its own from a start time and a clock that may differ.
/// </param>
/// <param name="Objectives">The objectives in this phase, in order.</param>
public sealed record MissionPhaseDto(
    Guid Id,
    MissionPhaseKey Key,
    string Label,
    string Title,
    int Ordinal,
    MissionPhaseStatus Status,
    int DurationSec,
    int ElapsedSec,
    int ProgressPct,
    IReadOnlyList<MissionObjectiveDto> Objectives);

/// <summary>One line in the terminal log.</summary>
/// <param name="Id">The entry.</param>
/// <param name="Level">Severity, which the HUD maps to a tone.</param>
/// <param name="Tag">Short uppercase source tag.</param>
/// <param name="Text">The message.</param>
/// <param name="OccurredAt">When it happened.</param>
public sealed record MissionEventDto(
    Guid Id,
    MissionLogLevel Level,
    string Tag,
    string Text,
    DateTimeOffset OccurredAt);

/// <summary>One gauge, with the trailing window its sparkline is drawn from.</summary>
/// <param name="Key">Which gauge.</param>
/// <param name="Value">Latest reading.</param>
/// <param name="History">Oldest to newest trailing window.</param>
/// <param name="CapturedAt">When the latest reading was taken.</param>
public sealed record MissionMetricDto(
    MissionMetricKey Key,
    double Value,
    IReadOnlyList<double> History,
    DateTimeOffset CapturedAt);

/// <summary>One row in the external-posture or suppression panel.</summary>
/// <param name="Id">The signal.</param>
/// <param name="Key">Stable identifier within the mission.</param>
/// <param name="Label">Display name.</param>
/// <param name="Group">Which panel renders it.</param>
/// <param name="State">The observed condition.</param>
/// <param name="UpdatedAt">When the state last changed.</param>
public sealed record MissionSignalDto(
    Guid Id,
    string Key,
    string Label,
    MissionSignalGroup Group,
    MissionSignalState State,
    DateTimeOffset UpdatedAt);

/// <summary>A candidate step in the solution-path search space.</summary>
/// <param name="Id">The node.</param>
/// <param name="Label">Short description.</param>
/// <param name="Relevance">How it is classified.</param>
/// <param name="X">Normalised horizontal position, 0–1.</param>
/// <param name="Y">Normalised vertical position, 0–1.</param>
/// <param name="Score">Ranking score.</param>
public sealed record SolutionPathNodeDto(
    Guid Id,
    string Label,
    PathRelevance Relevance,
    double X,
    double Y,
    double Score);

/// <summary>A link between two solution-path nodes.</summary>
/// <param name="Id">The edge.</param>
/// <param name="SourceId">Source node.</param>
/// <param name="TargetId">Target node.</param>
/// <param name="Relevance">How it is classified.</param>
public sealed record SolutionPathEdgeDto(
    Guid Id,
    Guid SourceId,
    Guid TargetId,
    PathRelevance Relevance);

/// <summary>The solution-path graph.</summary>
/// <param name="Nodes">The nodes.</param>
/// <param name="Edges">The edges.</param>
/// <param name="RelevantPct">Share of nodes classified relevant, 0–100.</param>
public sealed record SolutionPathDto(
    IReadOnlyList<SolutionPathNodeDto> Nodes,
    IReadOnlyList<SolutionPathEdgeDto> Edges,
    int RelevantPct);

/// <summary>Identity block for the left rail.</summary>
/// <param name="Callsign">The agent's display name.</param>
/// <param name="Specs">Model, mode, focus policy and efficiency, as rows.</param>
public sealed record AgentIdentityDto(string Callsign, IReadOnlyList<AgentSpecDto> Specs);

/// <summary>One row of the identity block.</summary>
/// <param name="Key">Row label.</param>
/// <param name="Value">Row value.</param>
public sealed record AgentSpecDto(string Key, string Value);

/// <summary>
/// Everything the HUD renders, assembled server-side in one place.
/// </summary>
/// <remarks>
/// Clients never join these parts themselves. Pushed once on connect, after
/// which everything is a delta — so the HUD never refetches a whole mission to
/// move one gauge.
/// </remarks>
/// <param name="Mission">The header.</param>
/// <param name="Identity">The agent identity block.</param>
/// <param name="Phases">The pipeline, in order.</param>
/// <param name="ActivePhaseIndex">Index into <paramref name="Phases"/>, or -1.</param>
/// <param name="Metrics">The gauge row.</param>
/// <param name="Signals">The signal panels.</param>
/// <param name="Events">The terminal log, newest first.</param>
/// <param name="Path">The solution-path graph.</param>
/// <param name="UptimeSec">Seconds since the mission started.</param>
public sealed record MissionSnapshotDto(
    MissionDto Mission,
    AgentIdentityDto Identity,
    IReadOnlyList<MissionPhaseDto> Phases,
    int ActivePhaseIndex,
    IReadOnlyList<MissionMetricDto> Metrics,
    IReadOnlyList<MissionSignalDto> Signals,
    IReadOnlyList<MissionEventDto> Events,
    SolutionPathDto Path,
    int UptimeSec);

/// <summary>A mission as it appears in the list.</summary>
/// <param name="Id">The mission.</param>
/// <param name="Title">Short name.</param>
/// <param name="Status">Lifecycle state.</param>
/// <param name="StartedAt">When it was created.</param>
/// <param name="EndedAt">When it finished.</param>
public sealed record MissionSummaryDto(
    Guid Id,
    string Title,
    MissionStatus Status,
    DateTimeOffset StartedAt,
    DateTimeOffset? EndedAt);

/// <summary>
/// Display metadata for the gauge row.
/// </summary>
/// <remarks>
/// Units and captions belong with the metric definition rather than scattered
/// through the components that render it — the previous client repeated them at
/// each gauge, so a renamed unit had to be found in four places.
/// </remarks>
/// <param name="Label">Caption above the gauge.</param>
/// <param name="Unit">Unit suffix, empty where the value is unitless.</param>
/// <param name="Note">The line beneath, explaining what is measured.</param>
public sealed record MetricMetaDto(string Label, string Unit, string Note);
