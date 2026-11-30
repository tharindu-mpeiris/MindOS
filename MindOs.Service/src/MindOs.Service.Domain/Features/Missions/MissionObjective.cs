using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Missions;

/// <summary>
/// One unit of work inside a <see cref="MissionPhase"/>.
/// </summary>
public sealed class MissionObjective : Entity<Guid>
{
    private MissionObjective(Guid id, Guid missionId, Guid phaseId, string label, int ordinal)
        : base(id)
    {
        MissionId = missionId;
        PhaseId = phaseId;
        Label = label;
        Ordinal = ordinal;
        Status = MissionObjectiveStatus.Queued;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private MissionObjective() => Label = string.Empty;

    /// <summary>The mission this objective belongs to.</summary>
    public Guid MissionId { get; private set; }

    /// <summary>The phase this objective belongs to.</summary>
    public Guid PhaseId { get; private set; }

    /// <summary>Short description, rendered in the objective tracker.</summary>
    public string Label { get; private set; }

    /// <summary>Position within the phase, zero-based.</summary>
    public int Ordinal { get; private set; }

    /// <summary>Current state.</summary>
    public MissionObjectiveStatus Status { get; private set; }

    /// <summary>When work started, if it has.</summary>
    public DateTimeOffset? StartedAt { get; private set; }

    /// <summary>When work finished, if it has.</summary>
    public DateTimeOffset? EndedAt { get; private set; }

    /// <summary>Creates a queued objective.</summary>
    /// <param name="missionId">Owning mission.</param>
    /// <param name="phaseId">Owning phase.</param>
    /// <param name="label">Short description.</param>
    /// <param name="ordinal">Position within the phase.</param>
    /// <returns>The objective.</returns>
    internal static MissionObjective Create(Guid missionId, Guid phaseId, string label, int ordinal) =>
        new(Guid.CreateVersion7(), missionId, phaseId, label, ordinal);

    /// <summary>
    /// Moves the objective to a new state, stamping the start and end instants
    /// that the state implies.
    /// </summary>
    /// <param name="status">The new state.</param>
    /// <param name="now">Current instant.</param>
    internal void SetStatus(MissionObjectiveStatus status, DateTimeOffset now)
    {
        Status = status;

        switch (status)
        {
            case MissionObjectiveStatus.Running:
                // Only on the first transition into Running, so a retry does
                // not erase how long the objective has actually been going.
                StartedAt ??= now;
                EndedAt = null;
                break;

            case MissionObjectiveStatus.Done:
            case MissionObjectiveStatus.Failed:
                StartedAt ??= now;
                EndedAt = now;
                break;

            case MissionObjectiveStatus.Queued:
                StartedAt = null;
                EndedAt = null;
                break;

            default:
                throw new ArgumentOutOfRangeException(nameof(status), status, "Unhandled objective status.");
        }
    }
}
