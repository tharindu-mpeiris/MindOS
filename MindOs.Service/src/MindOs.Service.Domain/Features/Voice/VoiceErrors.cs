using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Voice;

/// <summary>Every failure the voice feature can produce.</summary>
public static class VoiceErrors
{
    /// <summary>No voice session matches the given id for this user.</summary>
    public static readonly DomainError NotFound =
        DomainError.NotFound("voice.not_found", "That voice session does not exist.");

    /// <summary>The realtime transport has no credentials.</summary>
    /// <remarks>
    /// Classified as external rather than as a server fault: the service is
    /// healthy, it is the media provider that has not been set up, and the
    /// client shows a setup hint for this code instead of a generic error.
    /// </remarks>
    public static readonly DomainError NotConfigured =
        DomainError.External(
            "voice.not_configured",
            "Voice is not set up on the server. Add the Voice:Url, Voice:ApiKey and Voice:ApiSecret settings.");

    /// <summary>The session has already closed and cannot change state.</summary>
    public static readonly DomainError AlreadyEnded =
        DomainError.Conflict("voice.already_ended", "That voice session has already ended.");
}
