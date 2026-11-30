namespace MindOs.Service.Application.Features.Voice.Dtos;

/// <summary>Whether voice can be offered to this client at all.</summary>
/// <param name="Available">
/// <see langword="false"/> until the server has transport credentials; the
/// client then hides the microphone rather than offering a button that can
/// only fail.
/// </param>
public sealed record VoiceAvailabilityDto(bool Available);

/// <summary>Everything the browser needs to join a voice session.</summary>
/// <param name="SessionId">The voice session, for ending it later.</param>
/// <param name="Url">The transport's WebSocket URL.</param>
/// <param name="Room">The room joined.</param>
/// <param name="Identity">This browser's participant identity.</param>
/// <param name="Token">Short-lived join token for that room only.</param>
/// <param name="ExpiresAt">When the token stops admitting a join.</param>
public sealed record VoiceSessionGrantDto(
    Guid SessionId,
    string Url,
    string Room,
    string Identity,
    string Token,
    DateTimeOffset ExpiresAt);

/// <summary>
/// What the voice agent is told when it is dispatched into a room.
/// </summary>
/// <remarks>
/// Serialised into the join token's dispatch metadata, so the agent never has
/// to call back to learn who it is talking to. It carries only what shapes
/// the conversation — never a credential, since the browser can read it.
/// </remarks>
/// <param name="VoiceSessionId">The voice session.</param>
/// <param name="AgentSessionId">The conversation it carries.</param>
/// <param name="UserIdentity">The participant the agent sends commands to.</param>
/// <param name="UserName">First name to address the user by, if known.</param>
/// <param name="Locale">Spoken locale, such as <c>en-US</c>.</param>
/// <param name="TimeZone">IANA time zone of the browser, for a natural greeting.</param>
/// <param name="Model">The language model the agent should reason with.</param>
public sealed record VoiceAgentMetadata(
    Guid VoiceSessionId,
    Guid AgentSessionId,
    string UserIdentity,
    string? UserName,
    string Locale,
    string? TimeZone,
    string Model);
