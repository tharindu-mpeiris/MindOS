using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Missions;

/// <summary>
/// One stage of a mission's pipeline, holding the objectives worked through
/// while it is active.
/// </summary>
public sealed class MissionPhase : Entity<Guid>
{
    private readonly List<MissionObjective> _objectives = [];

    private MissionPhase(
        Guid id,
        Guid missionId,
        MissionPhaseKey key,
        string label,
        string title,
        int ordinal,
        int durationSec)
        : base(id)
    {
        MissionId = missionId;
        Key = key;
        Label = label;
        Title = title;
        Ordinal = ordinal;
        DurationSec = durationSec;
        Status = MissionPhaseStatus.Pending;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private MissionPhase()
    {
        Label = string.Empty;
        Title = string.Empty;
    }

    /// <summary>The mission this phase belongs to.</summary>
    public Guid MissionId { get; private set; }

    /// <summary>Which pipeline stage this is.</summary>
    public MissionPhaseKey Key { get; private set; }

    /// <summary>Short pipeline caption; equal to <see cref="Key"/> for the standard pipeline.</summary>
    public string Label { get; private set; }

    /// <summary>Descriptive title shown in the phase header.</summary>
    public string Title { get; private set; }

    /// <summary>Position in the pipeline, zero-based.</summary>
    public int Ordinal { get; private set; }

    /// <summary>Current state.</summary>
    public MissionPhaseStatus Status { get; private set; }

    /// <summary>
    /// Nominal budget in seconds, which drives the pipeline progress bar.
    /// </summary>
    /// <remarks>
    /// A budget, not a deadline. Nothing stops a phase that exceeds it; the bar
    /// simply saturates, because a phase taking longer than expected is
    /// information rather than a failure.
    /// </remarks>
    public int DurationSec { get; private set; }

    /// <summary>When the phase became active.</summary>
    public DateTimeOffset? StartedAt { get; private set; }

    /// <summary>When the phase finished or was skipped.</summary>
    public DateTimeOffset? EndedAt { get; private set; }

    /// <summary>The objectives in this phase, in order.</summary>
    public IReadOnlyList<MissionObjective> Objectives => _objectives.AsReadOnly();

    /// <summary>Creates a pending phase with its objectives queued.</summary>
    /// <param name="missionId">Owning mission.</param>
    /// <param name="key">Pipeline stage.</param>
    /// <param name="title">Descriptive title.</param>
    /// <param name="ordinal">Position in the pipeline.</param>
    /// <param name="durationSec">Nominal budget in seconds.</param>
    /// <param name="objectiveLabels">Objectives to queue, in order.</param>
    /// <returns>The phase.</returns>
    internal static MissionPhase Create(
        Guid missionId,
        MissionPhaseKey key,
        string title,
        int ordinal,
        int durationSec,
        IEnumerable<string> objectiveLabels)
    {
        var phase = new MissionPhase(
            Guid.CreateVersion7(),
            missionId,
            key,
            EnumWireFormat.ToWire(key),
            title,
            ordinal,
            durationSec);

        var index = 0;

        foreach (var label in objectiveLabels)
        {
            phase._objectives.Add(MissionObjective.Create(missionId, phase.Id, label, index++));
        }

        return phase;
    }

    /// <summary>
    /// Elapsed seconds since the phase became active, clamped at zero.
    /// </summary>
    /// <param name="now">Current instant.</param>
    /// <returns>Seconds elapsed, or zero if the phase has not started.</returns>
    public int ElapsedSeconds(DateTimeOffset now)
    {
        if (StartedAt is null)
        {
            return 0;
        }

        var until = EndedAt ?? now;
        var seconds = (until - StartedAt.Value).TotalSeconds;

        return seconds <= 0 ? 0 : (int)seconds;
    }

    /// <summary>
    /// Progress against the nominal budget, 0–100.
    /// </summary>
    /// <remarks>
    /// Derived here rather than in the client so every consumer agrees. A
    /// finished phase always reads 100 even if it ran under budget.
    /// </remarks>
    /// <param name="now">Current instant.</param>
    /// <returns>Percentage complete.</returns>
    public int ProgressPercent(DateTimeOffset now) => Status switch
    {
        MissionPhaseStatus.Done or MissionPhaseStatus.Skipped => 100,
        MissionPhaseStatus.Pending => 0,
        _ => DurationSec <= 0
            ? 0
            : Math.Clamp(ElapsedSeconds(now) * 100 / DurationSec, 0, 100),
    };

    /// <summary>Marks the phase active.</summary>
    /// <param name="now">Current instant.</param>
    internal void Activate(DateTimeOffset now)
    {
        Status = MissionPhaseStatus.Active;
        StartedAt ??= now;
        EndedAt = null;
    }

    /// <summary>Closes the phase.</summary>
    /// <param name="completed">
    /// <see langword="true"/> marks it done, <see langword="false"/> skipped.
    /// </param>
    /// <param name="now">Current instant.</param>
    internal void Close(bool completed, DateTimeOffset now)
    {
        Status = completed ? MissionPhaseStatus.Done : MissionPhaseStatus.Skipped;
        EndedAt = now;
    }

    /// <summary>Finds an objective by id.</summary>
    /// <param name="objectiveId">The objective.</param>
    /// <returns>The objective, or <see langword="null"/>.</returns>
    internal MissionObjective? FindObjective(Guid objectiveId) =>
        _objectives.Find(o => o.Id == objectiveId);
}
