using System.Globalization;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Missions;

/// <summary>
/// One run of the agent against a directive, and everything the HUD renders
/// about it.
/// </summary>
/// <remarks>
/// <para>
/// The aggregate covers the bounded parts of a mission: its phases and their
/// objectives, the signal panel, and the solution-path graph. The log lines and
/// the metric samples are separate aggregates because both grow without limit
/// while the mission runs.
/// </para>
/// <para>
/// No property here carries a colour except <see cref="Accent"/>, which is the
/// mission's own theme. Statuses are returned as enums and the client resolves
/// them to tones, which is what lets the HUD be re-tinted without an API
/// change.
/// </para>
/// </remarks>
public sealed class Mission : AggregateRoot<Guid>, IAuditableEntity
{
    /// <summary>The cyan the HUD is tinted with unless a mission overrides it.</summary>
    public const string DefaultAccent = "#22d3ee";

    /// <summary>Focus-lock percentage a mission starts at.</summary>
    public const double DefaultFocusLockPct = 96;

    private readonly List<MissionPhase> _phases = [];
    private readonly List<MissionSignal> _signals = [];
    private readonly List<MissionPathNode> _pathNodes = [];
    private readonly List<MissionPathEdge> _pathEdges = [];

    private Mission(
        Guid id,
        Guid userId,
        string title,
        string directive,
        string scope,
        string accent,
        Guid? agentId,
        Guid? sessionId,
        DateTimeOffset startedAt)
        : base(id)
    {
        UserId = userId;
        Title = title;
        Directive = directive;
        Scope = scope;
        Accent = accent;
        AgentId = agentId;
        SessionId = sessionId;
        Status = MissionStatus.Planned;
        FocusLockPct = DefaultFocusLockPct;
        Metadata = "{}";
        StartedAt = startedAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private Mission()
    {
        Title = string.Empty;
        Directive = string.Empty;
        Scope = string.Empty;
        Accent = DefaultAccent;
        Metadata = "{}";
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>The agent running the mission, if one is assigned.</summary>
    public Guid? AgentId { get; private set; }

    /// <summary>The conversation session the mission belongs to, if any.</summary>
    public Guid? SessionId { get; private set; }

    /// <summary>Short name shown in the header.</summary>
    public string Title { get; private set; }

    /// <summary>What the mission is to achieve.</summary>
    public string Directive { get; private set; }

    /// <summary>Operating constraints, shown beside the directive.</summary>
    public string Scope { get; private set; }

    /// <summary>Six-digit hex colour the HUD tints this mission with.</summary>
    public string Accent { get; private set; }

    /// <summary>Lifecycle state.</summary>
    public MissionStatus Status { get; private set; }

    /// <summary>How tightly the agent is holding a single objective, 0–100.</summary>
    public double FocusLockPct { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <summary>When the mission was created.</summary>
    public DateTimeOffset StartedAt { get; private set; }

    /// <summary>When the mission reached a terminal state.</summary>
    public DateTimeOffset? EndedAt { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>The pipeline, in order.</summary>
    public IReadOnlyList<MissionPhase> Phases => _phases.AsReadOnly();

    /// <summary>The signal panel rows.</summary>
    public IReadOnlyList<MissionSignal> Signals => _signals.AsReadOnly();

    /// <summary>The solution-path nodes.</summary>
    public IReadOnlyList<MissionPathNode> PathNodes => _pathNodes.AsReadOnly();

    /// <summary>The solution-path edges.</summary>
    public IReadOnlyList<MissionPathEdge> PathEdges => _pathEdges.AsReadOnly();

    /// <summary>Whether the mission can still change.</summary>
    public bool IsMutable =>
        Status is MissionStatus.Planned or MissionStatus.Running or MissionStatus.Paused;

    /// <summary>
    /// The phase currently running, or <see langword="null"/>.
    /// </summary>
    public MissionPhase? ActivePhase =>
        _phases.Find(phase => phase.Status == MissionPhaseStatus.Active);

    /// <summary>
    /// Index of the active phase in pipeline order, or -1 when none is running.
    /// </summary>
    /// <remarks>
    /// In pipeline order, not the backing list's. Consumers render the phases
    /// sorted by ordinal, so an index into the unsorted collection would point
    /// at a different phase than the one actually running.
    /// </remarks>
    public int ActivePhaseIndex
    {
        get
        {
            var active = ActivePhase;

            return active is null
                ? -1
                : _phases.Count(phase => phase.Ordinal < active.Ordinal);
        }
    }

    /// <summary>
    /// Share of path nodes classified relevant, 0–100.
    /// </summary>
    public int RelevantPathPercent => _pathNodes.Count == 0
        ? 0
        : _pathNodes.Count(n => n.Relevance == PathRelevance.Relevant) * 100 / _pathNodes.Count;

    /// <summary>Seconds since the mission was created.</summary>
    /// <param name="now">Current instant.</param>
    /// <returns>Seconds elapsed, clamped at zero.</returns>
    public int UptimeSeconds(DateTimeOffset now)
    {
        var until = EndedAt ?? now;
        var seconds = (until - StartedAt).TotalSeconds;

        return seconds <= 0 ? 0 : (int)seconds;
    }

    /// <summary>
    /// Creates a planned mission, seeding its pipeline and signal panel.
    /// </summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="title">Short name.</param>
    /// <param name="directive">What the mission is to achieve.</param>
    /// <param name="scope">Operating constraints.</param>
    /// <param name="accent">
    /// Six-digit hex colour, or null for <see cref="DefaultAccent"/>.
    /// </param>
    /// <param name="agentId">Assigned agent, if any.</param>
    /// <param name="sessionId">Owning conversation session, if any.</param>
    /// <param name="phases">
    /// The pipeline to seed, or null for <see cref="StandardPipeline.Phases"/>.
    /// </param>
    /// <param name="now">Current instant.</param>
    /// <returns>The mission, or a validation failure.</returns>
    public static Result<Mission> Create(
        Guid userId,
        string title,
        string directive,
        string? scope,
        string? accent,
        Guid? agentId,
        Guid? sessionId,
        IReadOnlyList<PipelinePhaseTemplate>? phases,
        DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(title) || string.IsNullOrWhiteSpace(directive))
        {
            return Result.Failure<Mission>(MissionErrors.TitleRequired);
        }

        var resolvedAccent = accent ?? DefaultAccent;

        if (!IsHexColour(resolvedAccent))
        {
            return Result.Failure<Mission>(MissionErrors.AccentInvalid);
        }

        var mission = new Mission(
            Guid.CreateVersion7(),
            userId,
            title.Trim(),
            directive.Trim(),
            scope?.Trim() ?? string.Empty,
            resolvedAccent.ToLowerInvariant(),
            agentId,
            sessionId,
            now);

        var templates = phases is { Count: > 0 } ? phases : StandardPipeline.Phases;
        var ordinal = 0;

        foreach (var template in templates)
        {
            mission._phases.Add(MissionPhase.Create(
                mission.Id,
                template.Key,
                template.Title,
                ordinal++,
                template.DurationSec,
                template.Objectives));
        }

        foreach (var signal in StandardPipeline.Signals)
        {
            mission._signals.Add(MissionSignal.Create(
                mission.Id,
                signal.Key,
                signal.Label,
                signal.Group,
                signal.State,
                now));
        }

        return Result.Success(mission);
    }

    /// <summary>
    /// Starts the mission, activating the first phase.
    /// </summary>
    /// <param name="now">Current instant.</param>
    /// <returns>Success, or a failure when the mission has already finished.</returns>
    public Result Start(DateTimeOffset now)
    {
        if (!IsMutable)
        {
            return Result.Failure(MissionErrors.NotMutable);
        }

        Status = MissionStatus.Running;

        // Resuming a paused mission must not restart the pipeline, so only a
        // mission with nothing active gets its next pending phase activated.
        if (ActivePhaseIndex < 0)
        {
            NextPendingPhase()?.Activate(now);
        }

        return Result.Success();
    }

    /// <summary>
    /// Closes the active phase and activates the next, completing the mission
    /// when the pipeline is exhausted.
    /// </summary>
    /// <param name="completed">
    /// <see langword="true"/> marks the active phase done,
    /// <see langword="false"/> marks it skipped.
    /// </param>
    /// <param name="now">Current instant.</param>
    /// <returns>Success, or the failure that stopped it.</returns>
    public Result Advance(bool completed, DateTimeOffset now)
    {
        if (!IsMutable)
        {
            return Result.Failure(MissionErrors.NotMutable);
        }

        var active = ActivePhase;

        if (active is null)
        {
            return Result.Failure(MissionErrors.NoActivePhase);
        }

        active.Close(completed, now);

        var next = NextPendingPhase();

        if (next is null)
        {
            Status = MissionStatus.Completed;
            EndedAt = now;
        }
        else
        {
            next.Activate(now);
        }

        return Result.Success();
    }

    /// <summary>Changes one objective's state.</summary>
    /// <param name="objectiveId">The objective.</param>
    /// <param name="status">The new state.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The phase the objective belongs to, or a failure.</returns>
    public Result<MissionPhase> SetObjectiveStatus(
        Guid objectiveId,
        MissionObjectiveStatus status,
        DateTimeOffset now)
    {
        if (!IsMutable)
        {
            return Result.Failure<MissionPhase>(MissionErrors.NotMutable);
        }

        foreach (var phase in _phases)
        {
            var objective = phase.FindObjective(objectiveId);

            if (objective is null)
            {
                continue;
            }

            objective.SetStatus(status, now);
            return Result.Success(phase);
        }

        return Result.Failure<MissionPhase>(MissionErrors.ObjectiveNotFound);
    }

    /// <summary>
    /// Sets a signal, creating the row on first use.
    /// </summary>
    /// <param name="key">Stable identifier.</param>
    /// <param name="label">Display name.</param>
    /// <param name="group">Which panel renders it.</param>
    /// <param name="state">The observed condition.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The signal.</returns>
    public MissionSignal SetSignal(
        string key,
        string label,
        MissionSignalGroup group,
        MissionSignalState state,
        DateTimeOffset now)
    {
        var existing = _signals.Find(s => string.Equals(s.Key, key, StringComparison.Ordinal));

        if (existing is not null)
        {
            existing.Set(label, group, state, now);
            return existing;
        }

        var signal = MissionSignal.Create(Id, key, label, group, state, now);
        _signals.Add(signal);

        return signal;
    }

    /// <summary>Updates the header fields.</summary>
    /// <param name="title">New title, or null to leave unchanged.</param>
    /// <param name="directive">New directive, or null to leave unchanged.</param>
    /// <param name="scope">New scope, or null to leave unchanged.</param>
    /// <param name="accent">New accent, or null to leave unchanged.</param>
    /// <returns>Success, or the failure that stopped it.</returns>
    public Result UpdateHeader(string? title, string? directive, string? scope, string? accent)
    {
        if (!IsMutable)
        {
            return Result.Failure(MissionErrors.NotMutable);
        }

        if (accent is not null)
        {
            if (!IsHexColour(accent))
            {
                return Result.Failure(MissionErrors.AccentInvalid);
            }

            Accent = accent.ToLowerInvariant();
        }

        if (!string.IsNullOrWhiteSpace(title))
        {
            Title = title.Trim();
        }

        if (!string.IsNullOrWhiteSpace(directive))
        {
            Directive = directive.Trim();
        }

        // Scope is clearable, so an empty string is a deliberate change rather
        // than an omission — unlike the fields above, which are required.
        if (scope is not null)
        {
            Scope = scope.Trim();
        }

        return Result.Success();
    }

    /// <summary>Records the current focus-lock reading.</summary>
    /// <param name="percent">The reading, clamped to 0–100.</param>
    public void SetFocusLock(double percent) => FocusLockPct = Math.Clamp(percent, 0, 100);

    /// <summary>Suspends the mission without ending it.</summary>
    /// <returns>Success, or the failure that stopped it.</returns>
    public Result Pause()
    {
        if (!IsMutable)
        {
            return Result.Failure(MissionErrors.NotMutable);
        }

        Status = MissionStatus.Paused;
        return Result.Success();
    }

    /// <summary>Ends the mission before completion.</summary>
    /// <param name="now">Current instant.</param>
    /// <param name="failed">
    /// <see langword="true"/> when an error ended it, which records
    /// <see cref="MissionStatus.Failed"/> rather than
    /// <see cref="MissionStatus.Aborted"/>.
    /// </param>
    /// <returns>Success, or the failure that stopped it.</returns>
    public Result Stop(DateTimeOffset now, bool failed)
    {
        if (!IsMutable)
        {
            return Result.Failure(MissionErrors.NotMutable);
        }

        Status = failed ? MissionStatus.Failed : MissionStatus.Aborted;
        EndedAt = now;

        // Leave a half-finished phase as skipped rather than active, so the
        // pipeline does not keep reporting progress on a mission that stopped.
        ActivePhase?.Close(completed: false, now);

        return Result.Success();
    }

    /// <summary>Adds a node to the solution-path graph.</summary>
    /// <param name="label">Short description.</param>
    /// <param name="x">Normalised horizontal position.</param>
    /// <param name="y">Normalised vertical position.</param>
    /// <param name="score">Ranking score.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The node.</returns>
    public MissionPathNode AddPathNode(string label, double x, double y, double score, DateTimeOffset now)
    {
        var node = MissionPathNode.Create(Id, label, MissionPathPoint.Clamped(x, y), score, now);
        _pathNodes.Add(node);

        return node;
    }

    /// <summary>Links two solution-path nodes.</summary>
    /// <param name="sourceId">Source node.</param>
    /// <param name="targetId">Target node.</param>
    /// <returns>The edge.</returns>
    public MissionPathEdge AddPathEdge(Guid sourceId, Guid targetId)
    {
        var edge = MissionPathEdge.Create(Id, sourceId, targetId);
        _pathEdges.Add(edge);

        return edge;
    }

    /// <summary>
    /// The pending phase with the lowest ordinal, or <see langword="null"/>
    /// when the pipeline is exhausted.
    /// </summary>
    /// <remarks>
    /// Ordered explicitly rather than taking the first match in the backing
    /// list. The list is populated by the persistence provider, which does not
    /// guarantee any order without an ORDER BY — so a plain search could
    /// activate the fourth phase after the first, skipping two and leaving the
    /// pipeline reading out of sequence.
    /// </remarks>
    private MissionPhase? NextPendingPhase() =>
        _phases
            .Where(phase => phase.Status == MissionPhaseStatus.Pending)
            .OrderBy(phase => phase.Ordinal)
            .FirstOrDefault();

    private static bool IsHexColour(string value) =>
        value.Length == 7
        && value[0] == '#'
        && int.TryParse(
            value.AsSpan(1),
            NumberStyles.HexNumber,
            CultureInfo.InvariantCulture,
            out _);
}
