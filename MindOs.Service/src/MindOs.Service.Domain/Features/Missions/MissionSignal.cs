using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Missions;

/// <summary>
/// One row in the HUD's external-posture or suppression panel.
/// </summary>
/// <remarks>
/// Identified within a mission by <see cref="Key"/>, not by id, so setting a
/// signal is an upsert: the caller states the condition it observed without
/// having to know whether the row exists yet.
/// </remarks>
public sealed class MissionSignal : Entity<Guid>
{
    private MissionSignal(
        Guid id,
        Guid missionId,
        string key,
        string label,
        MissionSignalGroup group,
        MissionSignalState state,
        DateTimeOffset updatedAt)
        : base(id)
    {
        MissionId = missionId;
        Key = key;
        Label = label;
        Group = group;
        State = state;
        UpdatedAt = updatedAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private MissionSignal()
    {
        Key = string.Empty;
        Label = string.Empty;
    }

    /// <summary>The mission this signal belongs to.</summary>
    public Guid MissionId { get; private set; }

    /// <summary>Stable identifier within the mission, such as <c>external-egress</c>.</summary>
    public string Key { get; private set; }

    /// <summary>Human-readable name shown on the panel.</summary>
    public string Label { get; private set; }

    /// <summary>Which panel renders it.</summary>
    public MissionSignalGroup Group { get; private set; }

    /// <summary>The observed condition.</summary>
    public MissionSignalState State { get; private set; }

    /// <summary>When the state last changed.</summary>
    public DateTimeOffset UpdatedAt { get; private set; }

    /// <summary>Creates a signal.</summary>
    /// <param name="missionId">Owning mission.</param>
    /// <param name="key">Stable identifier.</param>
    /// <param name="label">Display name.</param>
    /// <param name="group">Which panel renders it.</param>
    /// <param name="state">The observed condition.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The signal.</returns>
    internal static MissionSignal Create(
        Guid missionId,
        string key,
        string label,
        MissionSignalGroup group,
        MissionSignalState state,
        DateTimeOffset now) =>
        new(Guid.CreateVersion7(), missionId, key, label, group, state, now);

    /// <summary>Updates the signal in place.</summary>
    /// <param name="label">Display name.</param>
    /// <param name="group">Which panel renders it.</param>
    /// <param name="state">The observed condition.</param>
    /// <param name="now">Current instant.</param>
    internal void Set(string label, MissionSignalGroup group, MissionSignalState state, DateTimeOffset now)
    {
        Label = label;
        Group = group;
        State = state;
        UpdatedAt = now;
    }
}
