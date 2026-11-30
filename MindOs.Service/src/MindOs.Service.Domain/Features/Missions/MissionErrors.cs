using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Missions;

/// <summary>Every failure the mission feature can produce.</summary>
public static class MissionErrors
{
    /// <summary>No mission matches the given id for this user.</summary>
    public static readonly DomainError NotFound =
        DomainError.NotFound("mission.not_found", "That mission does not exist.");

    /// <summary>The user already has a mission running.</summary>
    /// <remarks>
    /// The HUD renders exactly one mission, and single-objective focus is the
    /// product's premise, so a second concurrent mission is rejected rather
    /// than queued.
    /// </remarks>
    public static readonly DomainError AlreadyRunning =
        DomainError.Conflict("mission.already_running", "A mission is already running.");

    /// <summary>The mission has reached a terminal state and cannot change.</summary>
    public static readonly DomainError NotMutable =
        DomainError.Conflict("mission.not_mutable", "That mission has finished and cannot be changed.");

    /// <summary>There is no active phase to advance from.</summary>
    public static readonly DomainError NoActivePhase =
        DomainError.Conflict("mission.no_active_phase", "That mission has no phase in progress.");

    /// <summary>The objective does not belong to this mission.</summary>
    public static readonly DomainError ObjectiveNotFound =
        DomainError.NotFound("mission.objective_not_found", "That objective does not exist.");

    /// <summary>A log line was submitted with no message.</summary>
    public static readonly DomainError EventTextRequired =
        DomainError.Validation("mission.event_text_required", "A log line needs a message.");

    /// <summary>A log line exceeded the maximum message length.</summary>
    public static readonly DomainError EventTextTooLong =
        DomainError.Validation(
            "mission.event_text_too_long",
            $"A log line may be at most {MissionEvent.MaxTextLength} characters.");

    /// <summary>The accent was not a six-digit hex colour.</summary>
    public static readonly DomainError AccentInvalid =
        DomainError.Validation("mission.accent_invalid", "The accent must be a 6-digit hex colour.");

    /// <summary>The title or directive was missing.</summary>
    public static readonly DomainError TitleRequired =
        DomainError.Validation("mission.title_required", "A mission needs a title and a directive.");
}
