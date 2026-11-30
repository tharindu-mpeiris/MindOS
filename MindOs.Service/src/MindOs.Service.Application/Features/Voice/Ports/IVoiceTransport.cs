namespace MindOs.Service.Application.Features.Voice.Ports;

/// <summary>
/// The realtime media transport the browser and the voice agent meet in.
/// </summary>
/// <remarks>
/// A port rather than a LiveKit type in the handler, so the application layer
/// knows only that a room can be joined with a short-lived credential. Issuing
/// a grant is pure computation (a signed token), not a network call, which is
/// why the method is synchronous.
/// </remarks>
public interface IVoiceTransport
{
    /// <summary>Whether credentials are configured, so a grant can be issued at all.</summary>
    bool IsConfigured { get; }

    /// <summary>
    /// Issues a credential that lets one participant join one room, and asks
    /// the transport to dispatch the voice agent into that room on join.
    /// </summary>
    /// <param name="request">Who joins where, and what the agent is told.</param>
    /// <returns>Everything the browser needs to connect.</returns>
    VoiceTransportGrant IssueGrant(VoiceGrantRequest request);
}

/// <summary>What a grant is for.</summary>
/// <param name="RoomName">The room to join.</param>
/// <param name="Identity">The participant identity, stable for the user.</param>
/// <param name="DisplayName">Name the agent can address the user by.</param>
/// <param name="AgentMetadata">
/// JSON handed to the voice agent when it is dispatched; the agent reads its
/// session ids and persona inputs from it.
/// </param>
public sealed record VoiceGrantRequest(
    string RoomName,
    string Identity,
    string DisplayName,
    string AgentMetadata);

/// <summary>A credential for one room.</summary>
/// <param name="Url">The transport's WebSocket URL.</param>
/// <param name="Token">The signed join token.</param>
/// <param name="ExpiresAt">When the token stops admitting a join.</param>
public sealed record VoiceTransportGrant(string Url, string Token, DateTimeOffset ExpiresAt);
