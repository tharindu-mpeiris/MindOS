using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Agents;

/// <summary>
/// One exchange within an <see cref="AgentSession"/>: what the user said, what
/// the agent did about it, and what it cost.
/// </summary>
/// <remarks>
/// The most heavily instrumented entity in the system, because a turn is where
/// latency is felt. The breakdown lives in <see cref="Latency"/> and the
/// consumption in <see cref="Usage"/>, so this class carries the turn's
/// lifecycle rather than thirty loose metrics.
/// </remarks>
public sealed class AgentTurn : AggregateRoot<Guid>
{
    private AgentTurn(
        Guid id,
        Guid sessionId,
        Guid userId,
        Guid agentId,
        int index,
        string input,
        TurnInputSource inputSource,
        DateTimeOffset startedAt)
        : base(id)
    {
        SessionId = sessionId;
        UserId = userId;
        AgentId = agentId;
        Index = index;
        Input = input;
        InputSource = inputSource;
        Status = TurnStatus.Running;
        State = TurnState.ContextBuild;
        Latency = TurnLatency.Empty;
        Usage = TurnUsage.None;
        RetrievedMemoryIds = [];
        RetrievedChunkIds = [];
        Metadata = "{}";
        StartedAt = startedAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private AgentTurn()
    {
        Input = string.Empty;
        RetrievedMemoryIds = [];
        RetrievedChunkIds = [];
        Metadata = "{}";
    }

    /// <summary>The session this turn belongs to.</summary>
    public Guid SessionId { get; private set; }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>The agent that handled it.</summary>
    public Guid AgentId { get; private set; }

    /// <summary>Position within the session, zero-based.</summary>
    public int Index { get; private set; }

    /// <summary>What the user said.</summary>
    public string Input { get; private set; }

    /// <summary>How they said it.</summary>
    public TurnInputSource InputSource { get; private set; }

    /// <summary>
    /// The reply as delivered, which for voice is the spoken form.
    /// </summary>
    public string? Response { get; private set; }

    /// <summary>
    /// The reply in full, before any shortening for speech.
    /// </summary>
    /// <remarks>
    /// Kept separately because the spoken form is deliberately trimmed to a few
    /// sentences. Without both, the transcript would not match what the model
    /// actually produced.
    /// </remarks>
    public string? FullResponse { get; private set; }

    /// <summary>Outcome.</summary>
    public TurnStatus Status { get; private set; }

    /// <summary>What the turn is doing, or was doing when it ended.</summary>
    public TurnState State { get; private set; }

    /// <summary>Why it failed, when it did.</summary>
    public string? Error { get; private set; }

    /// <summary>Classification of the failure, for grouping in telemetry.</summary>
    public string? ErrorClass { get; private set; }

    /// <summary>The latency breakdown.</summary>
    public TurnLatency Latency { get; private set; }

    /// <summary>What the turn consumed.</summary>
    public TurnUsage Usage { get; private set; }

    /// <summary>Which registered prompt ran.</summary>
    public string? PromptId { get; private set; }

    /// <summary>Which revision of that prompt ran.</summary>
    public int? PromptVersion { get; private set; }

    /// <summary>The model that answered.</summary>
    public string? Model { get; private set; }

    /// <summary>Memories retrieved into the context.</summary>
    public IReadOnlyList<Guid> RetrievedMemoryIds { get; private set; }

    /// <summary>Document chunks retrieved into the context.</summary>
    public IReadOnlyList<Guid> RetrievedChunkIds { get; private set; }

    /// <summary>
    /// Whether the assembled context was already warm when the turn started.
    /// </summary>
    /// <remarks>
    /// Recorded because it is the single largest determinant of
    /// time-to-first-token, and a latency regression is uninterpretable without
    /// knowing the hit rate behind it.
    /// </remarks>
    public bool ContextPrefetchHit { get; private set; }

    /// <summary>The agent this turn handed the session to, if it did.</summary>
    public Guid? HandoffToAgentId { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <summary>When the turn started.</summary>
    public DateTimeOffset StartedAt { get; private set; }

    /// <summary>When the turn finished.</summary>
    public DateTimeOffset? EndedAt { get; private set; }

    /// <summary>Starts a turn.</summary>
    /// <param name="sessionId">The session.</param>
    /// <param name="userId">The owning user.</param>
    /// <param name="agentId">The agent handling it.</param>
    /// <param name="index">Position within the session.</param>
    /// <param name="input">What the user said.</param>
    /// <param name="inputSource">How they said it.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The turn.</returns>
    public static AgentTurn Start(
        Guid sessionId,
        Guid userId,
        Guid agentId,
        int index,
        string input,
        TurnInputSource inputSource,
        DateTimeOffset now) =>
        new(Guid.CreateVersion7(), sessionId, userId, agentId, index, input, inputSource, now);

    /// <summary>Records which prompt and model the turn ran on.</summary>
    /// <param name="promptId">The registered prompt.</param>
    /// <param name="promptVersion">Which revision.</param>
    /// <param name="model">The model.</param>
    public void RecordExecutionContext(string? promptId, int? promptVersion, string? model)
    {
        PromptId = promptId;
        PromptVersion = promptVersion;
        Model = model;
    }

    /// <summary>Records what was retrieved into the context.</summary>
    /// <param name="memoryIds">Memories retrieved.</param>
    /// <param name="chunkIds">Document chunks retrieved.</param>
    /// <param name="prefetchHit">Whether the context was already warm.</param>
    public void RecordRetrieval(
        IReadOnlyList<Guid>? memoryIds,
        IReadOnlyList<Guid>? chunkIds,
        bool prefetchHit)
    {
        RetrievedMemoryIds = memoryIds ?? [];
        RetrievedChunkIds = chunkIds ?? [];
        ContextPrefetchHit = prefetchHit;
    }

    /// <summary>Moves the turn to a new internal state.</summary>
    /// <param name="state">The new state.</param>
    public void SetState(TurnState state) => State = state;

    /// <summary>Records the measured latencies.</summary>
    /// <param name="latency">The breakdown.</param>
    public void RecordLatency(TurnLatency latency) => Latency = latency;

    /// <summary>Records what the turn consumed.</summary>
    /// <param name="usage">The consumption.</param>
    public void RecordUsage(TurnUsage usage) => Usage = usage;

    /// <summary>Closes the turn with a reply.</summary>
    /// <param name="response">The reply as delivered.</param>
    /// <param name="fullResponse">The reply in full.</param>
    /// <param name="now">Current instant.</param>
    public void Complete(string response, string? fullResponse, DateTimeOffset now)
    {
        Response = response;
        FullResponse = fullResponse ?? response;
        Status = TurnStatus.Completed;
        State = TurnState.Idle;
        EndedAt = now;
    }

    /// <summary>
    /// Closes the turn because the user cut in.
    /// </summary>
    /// <param name="partialResponse">Whatever had been produced so far.</param>
    /// <param name="interruptedAtMs">How far into the turn they cut in.</param>
    /// <param name="now">Current instant.</param>
    public void Interrupt(string? partialResponse, int interruptedAtMs, DateTimeOffset now)
    {
        // The partial reply is kept: it is what the user actually heard, and
        // discarding it would leave the transcript showing nothing for a turn
        // they remember hearing part of.
        Response = partialResponse;
        Status = TurnStatus.Interrupted;
        State = TurnState.Interrupted;
        Latency = Latency with { InterruptedAtMs = interruptedAtMs };
        EndedAt = now;
    }

    /// <summary>Closes the turn as failed.</summary>
    /// <param name="error">Why it failed.</param>
    /// <param name="errorClass">Classification for telemetry.</param>
    /// <param name="now">Current instant.</param>
    public void Fail(string error, string? errorClass, DateTimeOffset now)
    {
        Error = error;
        ErrorClass = errorClass;
        Status = TurnStatus.Failed;
        State = TurnState.Failed;
        EndedAt = now;
    }

    /// <summary>Closes the turn because its wall-clock budget elapsed.</summary>
    /// <param name="now">Current instant.</param>
    public void TimeOut(DateTimeOffset now)
    {
        Status = TurnStatus.TimedOut;
        State = TurnState.Failed;
        ErrorClass = "timeout";
        EndedAt = now;
    }

    /// <summary>Closes the turn because it moved to another agent.</summary>
    /// <param name="targetAgentId">The agent taking over.</param>
    /// <param name="now">Current instant.</param>
    public void HandOff(Guid targetAgentId, DateTimeOffset now)
    {
        HandoffToAgentId = targetAgentId;
        Status = TurnStatus.HandedOff;
        State = TurnState.Handoff;
        EndedAt = now;
    }
}
