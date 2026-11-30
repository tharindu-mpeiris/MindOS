namespace MindOs.Service.Application.Abstractions.Realtime;

/// <summary>
/// Every client-facing realtime event name, grouped by the hub that raises it.
/// </summary>
/// <remarks>
/// <para>
/// Reproduced verbatim from the legacy <c>WS_EVENTS</c> contract so the browser
/// contract is unchanged by the move from Socket.IO to SignalR. The names keep
/// their original — and inconsistent — separators: the mission, chat and graph
/// families use <c>:</c> while the turn and voice families use <c>.</c>.
/// That inconsistency is deliberate here. Normalising it would be a breaking
/// change to the client for no functional gain.
/// </para>
/// <para>
/// A SignalR client subscribes to these as method names, which is why they are
/// string constants rather than an enum.
/// </para>
/// </remarks>
public static class RealtimeEvents
{
    /// <summary>Sent on every hub once the connection is authenticated and ready.</summary>
    public const string ConnectionReady = "connection.ready";

    /// <summary>Events on the mission hub.</summary>
    /// <remarks>
    /// The snapshot is pushed once on connect; everything after it is a delta,
    /// so the HUD never refetches a whole mission to move one gauge.
    /// </remarks>
    public static class Mission
    {
        /// <summary>Full mission state, pushed once on connect.</summary>
        public const string Snapshot = "mission:snapshot";

        /// <summary>Mission header fields changed.</summary>
        public const string Patch = "mission:patch";

        /// <summary>One terminal log line.</summary>
        public const string Event = "mission:event";

        /// <summary>One gauge sample.</summary>
        public const string Metric = "mission:metric";

        /// <summary>The pipeline advanced.</summary>
        public const string Phase = "mission:phase";

        /// <summary>One objective changed status.</summary>
        public const string Objective = "mission:objective";

        /// <summary>
        /// One signal changed state.
        /// </summary>
        /// <remarks>
        /// New: the legacy contract carried signals only in the snapshot, so a
        /// signal that changed mid-mission did not reach a connected HUD until
        /// it reconnected. Adding an event extends the contract without
        /// breaking it — a client that does not subscribe simply behaves as
        /// before.
        /// </remarks>
        public const string Signal = "mission:signal";
    }

    /// <summary>Events on the chat hub.</summary>
    public static class Chat
    {
        /// <summary>Client-to-server: send a message.</summary>
        public const string Send = "chat:send";

        /// <summary>One streamed reply token.</summary>
        public const string Token = "chat:token";

        /// <summary>The reply finished.</summary>
        public const string Done = "chat:done";

        /// <summary>The reply failed.</summary>
        public const string Error = "chat:error";
    }

    /// <summary>Events on the graph hub.</summary>
    public static class Graph
    {
        /// <summary>Full graph state.</summary>
        public const string Snapshot = "graph:snapshot";

        /// <summary>A node was added.</summary>
        public const string NodeAdded = "graph:node_added";

        /// <summary>An edge was added.</summary>
        public const string EdgeAdded = "graph:edge_added";
    }

    /// <summary>Events on the agent hub.</summary>
    public static class Agent
    {
        /// <summary>Client-to-server: ask the agent something.</summary>
        public const string Ask = "agent:ask";

        /// <summary>Agent state changed: thinking, speaking or idle.</summary>
        public const string State = "agent:state";

        /// <summary>A tool call or result, for the trace view.</summary>
        public const string Step = "agent:step";

        /// <summary>One streamed reply token.</summary>
        public const string Token = "agent:token";

        /// <summary>The final reply, which the client speaks.</summary>
        public const string Reply = "agent:reply";

        /// <summary>The turn failed.</summary>
        public const string Error = "agent:error";

        /// <summary>
        /// An instruction to change what is on screen, such as opening a
        /// settings panel.
        /// </summary>
        /// <remarks>
        /// Its own event because it is the one tool outcome the client must act
        /// on rather than read out.
        /// </remarks>
        public const string UiAction = "agent:ui_action";
    }

    /// <summary>Voice session lifecycle, on the voice hub.</summary>
    public static class Voice
    {
        /// <summary>Client-to-server: start a voice session.</summary>
        public const string Start = "voice.start";

        /// <summary>The transport room is ready and joined.</summary>
        public const string Connected = "voice.connected";

        /// <summary>Client-to-server: end the session.</summary>
        public const string End = "voice.end";

        /// <summary>The session closed.</summary>
        public const string Ended = "voice.ended";
    }

    /// <summary>Speech-to-text output, on the voice hub.</summary>
    public static class Transcript
    {
        /// <summary>
        /// An interim, low-confidence transcript.
        /// </summary>
        /// <remarks>
        /// High-frequency and subject to in-place correction; the client renders
        /// it at reduced opacity so a correction does not look like a bug.
        /// </remarks>
        public const string Partial = "transcript.partial";

        /// <summary>The settled transcript for an utterance.</summary>
        public const string Final = "transcript.final";
    }

    /// <summary>Turn lifecycle, raised on the agent and voice hubs.</summary>
    public static class Turn
    {
        /// <summary>A message row was created.</summary>
        public const string MessageCreated = "message.created";

        /// <summary>The model started reasoning.</summary>
        public const string Thinking = "agent.thinking";

        /// <summary>A tool execution started.</summary>
        public const string ToolStarted = "tool.started";

        /// <summary>A tool execution finished.</summary>
        public const string ToolCompleted = "tool.completed";

        /// <summary>
        /// Confirmation is required before a write or external tool runs.
        /// </summary>
        /// <remarks>
        /// Carries the execution id. Approval is never inferred from the
        /// transcript, so the reply must echo that id back.
        /// </remarks>
        public const string ToolConfirm = "tool.confirm";

        /// <summary>Client-to-server: the user's answer to a confirmation.</summary>
        public const string ToolConfirmReply = "tool.confirm_reply";

        /// <summary>One streamed chunk of the response.</summary>
        public const string ResponseStream = "response.stream";

        /// <summary>The response finished.</summary>
        public const string ResponseCompleted = "response.completed";

        /// <summary>The response was cut short, typically by the user speaking.</summary>
        public const string ResponseInterrupted = "response.interrupted";
    }

    /// <summary>Session lifecycle, raised on the agent and voice hubs.</summary>
    public static class Session
    {
        /// <summary>The session moved to another agent.</summary>
        public const string Handoff = "session.handoff";

        /// <summary>The session closed.</summary>
        public const string End = "session.end";
    }

    /// <summary>Asynchronous ingestion progress.</summary>
    public static class Files
    {
        /// <summary>A file's ingestion status changed.</summary>
        public const string Status = "file:status";
    }
}
