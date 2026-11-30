namespace MindOs.Service.Domain.Enums;

/// <summary>
/// Lifecycle of a voice session.
/// </summary>
/// <remarks>
/// Finer-grained than the text session states because the transport can fail
/// independently of the conversation: a room may be provisioned before the
/// client connects, and a client may drop and return without ending the
/// session.
/// </remarks>
public enum VoiceSessionStatus
{
    /// <summary>A transport room is being allocated.</summary>
    Provisioning = 0,

    /// <summary>Room ready, waiting for the client to join.</summary>
    Connecting = 1,

    /// <summary>Client joined, audio flowing.</summary>
    Active = 2,

    /// <summary>Client dropped and is expected back.</summary>
    Reconnecting = 3,

    /// <summary>Closed normally.</summary>
    Ended = 4,

    /// <summary>Closed by an error.</summary>
    Failed = 5,
}
