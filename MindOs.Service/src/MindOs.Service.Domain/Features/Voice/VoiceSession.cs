using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Voice;

/// <summary>
/// A spoken session: the transport room, the providers in use, and how the
/// conversation behaved.
/// </summary>
/// <remarks>
/// Paired one-to-one with an <see cref="Agents.AgentSession"/> rather than
/// replacing it. The agent session owns the conversation; this owns the audio
/// transport, which can fail and recover independently of it.
/// </remarks>
public sealed class VoiceSession : AggregateRoot<Guid>, IAuditableEntity
{
    /// <summary>Locale assumed when the client does not state one.</summary>
    public const string DefaultLocale = "en-US";

    private VoiceSession(
        Guid id,
        Guid userId,
        Guid agentSessionId,
        string roomName,
        string locale,
        DateTimeOffset startedAt)
        : base(id)
    {
        UserId = userId;
        AgentSessionId = agentSessionId;
        RoomName = roomName;
        Locale = locale;
        Status = VoiceSessionStatus.Provisioning;
        Metadata = "{}";
        StartedAt = startedAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private VoiceSession()
    {
        RoomName = string.Empty;
        Locale = DefaultLocale;
        Metadata = "{}";
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>The conversation this session carries.</summary>
    public Guid AgentSessionId { get; private set; }

    /// <summary>The transport room the client joins.</summary>
    public string RoomName { get; private set; }

    /// <summary>Lifecycle state.</summary>
    public VoiceSessionStatus Status { get; private set; }

    /// <summary>Spoken locale, which selects the recognition model.</summary>
    public string Locale { get; private set; }

    /// <summary>Which speech-to-text provider served the session.</summary>
    public string? SpeechToTextProvider { get; private set; }

    /// <summary>Which speech synthesis provider served the session.</summary>
    public string? TextToSpeechProvider { get; private set; }

    /// <summary>
    /// How many times a provider was swapped mid-session after a failure.
    /// </summary>
    public int Failovers { get; private set; }

    /// <summary>Turns taken.</summary>
    public int TurnCount { get; private set; }

    /// <summary>
    /// How many turns the user spoke over.
    /// </summary>
    /// <remarks>
    /// A quality signal, not an error count. Frequent interruption usually
    /// means replies are too long rather than that anything failed.
    /// </remarks>
    public int InterruptionCount { get; private set; }

    /// <summary>Mean time to first audio across the session's turns.</summary>
    public int? AverageFirstAudioMs { get; private set; }

    /// <summary>Whether audio was recorded.</summary>
    public bool RecordingEnabled { get; private set; }

    /// <summary>Storage key for the recording, when there is one.</summary>
    public string? RecordingKey { get; private set; }

    /// <summary>
    /// When the recording is deleted.
    /// </summary>
    /// <remarks>
    /// Set at creation rather than on a cleanup pass, so a recording has a
    /// stated lifetime from the moment it exists and an interrupted cleanup job
    /// cannot leave audio with no expiry.
    /// </remarks>
    public DateTimeOffset? RecordingExpiresAt { get; private set; }

    /// <summary>Why the session ended, as a short code.</summary>
    public string? EndReason { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <summary>When provisioning began.</summary>
    public DateTimeOffset StartedAt { get; private set; }

    /// <summary>When the client joined.</summary>
    public DateTimeOffset? ConnectedAt { get; private set; }

    /// <summary>When the session closed.</summary>
    public DateTimeOffset? EndedAt { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Whether audio is currently expected to flow.</summary>
    public bool IsLive =>
        Status is VoiceSessionStatus.Active or VoiceSessionStatus.Reconnecting;

    /// <summary>Whether the session has reached a terminal state.</summary>
    public bool IsClosed =>
        Status is VoiceSessionStatus.Ended or VoiceSessionStatus.Failed;

    /// <summary>
    /// A fresh, unguessable transport room name.
    /// </summary>
    /// <remarks>
    /// One room per session, never reused: a reused room could still hold a
    /// participant or an agent from the previous conversation, and the agent
    /// would then answer two people at once.
    /// </remarks>
    /// <returns>The room name.</returns>
    public static string NewRoomName() => $"mindos-voice-{Guid.CreateVersion7():N}";

    /// <summary>Provisions a session.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="agentSessionId">The conversation it carries.</param>
    /// <param name="roomName">The transport room.</param>
    /// <param name="locale">Spoken locale, or null for <see cref="DefaultLocale"/>.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The session.</returns>
    public static VoiceSession Provision(
        Guid userId,
        Guid agentSessionId,
        string roomName,
        string? locale,
        DateTimeOffset now) =>
        new(
            Guid.CreateVersion7(),
            userId,
            agentSessionId,
            roomName,
            string.IsNullOrWhiteSpace(locale) ? DefaultLocale : locale,
            now);

    /// <summary>Marks the room ready and awaiting the client.</summary>
    public void MarkConnecting() => Status = VoiceSessionStatus.Connecting;

    /// <summary>Records the client joining.</summary>
    /// <param name="now">Current instant.</param>
    public void MarkConnected(DateTimeOffset now)
    {
        Status = VoiceSessionStatus.Active;
        ConnectedAt ??= now;
    }

    /// <summary>Records the client dropping, with a return expected.</summary>
    public void MarkReconnecting() => Status = VoiceSessionStatus.Reconnecting;

    /// <summary>Records which providers served the session.</summary>
    /// <param name="speechToText">Recognition provider.</param>
    /// <param name="textToSpeech">Synthesis provider.</param>
    public void RecordProviders(string? speechToText, string? textToSpeech)
    {
        SpeechToTextProvider = speechToText;
        TextToSpeechProvider = textToSpeech;
    }

    /// <summary>Notes that a provider was swapped after a failure.</summary>
    public void RecordFailover() => Failovers++;

    /// <summary>
    /// Folds a completed turn into the session's counters, keeping the running
    /// mean time to first audio.
    /// </summary>
    /// <param name="firstAudioMs">Time to first audio for this turn.</param>
    /// <param name="interrupted">Whether the user spoke over the reply.</param>
    public void RecordTurn(int? firstAudioMs, bool interrupted)
    {
        TurnCount++;

        if (interrupted)
        {
            InterruptionCount++;
        }

        if (firstAudioMs is null)
        {
            return;
        }

        // Incremental mean, so the session does not have to re-read its turns
        // to update the average it reports live.
        AverageFirstAudioMs = AverageFirstAudioMs is null
            ? firstAudioMs
            : AverageFirstAudioMs + ((firstAudioMs.Value - AverageFirstAudioMs.Value) / TurnCount);
    }

    /// <summary>Enables recording with a stated lifetime.</summary>
    /// <param name="recordingKey">Storage key.</param>
    /// <param name="expiresAt">When it is deleted.</param>
    public void EnableRecording(string recordingKey, DateTimeOffset expiresAt)
    {
        RecordingEnabled = true;
        RecordingKey = recordingKey;
        RecordingExpiresAt = expiresAt;
    }

    /// <summary>Closes the session.</summary>
    /// <param name="reason">Why it ended.</param>
    /// <param name="now">Current instant.</param>
    public void End(string? reason, DateTimeOffset now)
    {
        Status = VoiceSessionStatus.Ended;
        EndReason = reason;
        EndedAt = now;
    }

    /// <summary>Closes the session because the transport failed.</summary>
    /// <param name="reason">Why it failed.</param>
    /// <param name="now">Current instant.</param>
    public void Fail(string? reason, DateTimeOffset now)
    {
        Status = VoiceSessionStatus.Failed;
        EndReason = reason;
        EndedAt = now;
    }
}
