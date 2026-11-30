namespace MindOs.Service.Application.Abstractions.Ai;

/// <summary>A tool the model may call, described for the provider.</summary>
/// <param name="Name">The tool's name.</param>
/// <param name="Description">What it does, in the model's own terms.</param>
/// <param name="ParametersSchema">JSON Schema for its arguments.</param>
public sealed record ModelToolDeclaration(
    string Name,
    string Description,
    string ParametersSchema);

/// <summary>One call to a language model.</summary>
/// <param name="Contents">The conversation so far.</param>
/// <param name="Model">
/// Which model. Null uses the configured conversational default.
/// </param>
/// <param name="SystemInstruction">
/// Top-level system text. Not a turn — it does not go in
/// <paramref name="Contents"/>.
/// </param>
/// <param name="Tools">Tools the model may call.</param>
/// <param name="Temperature">Sampling temperature.</param>
/// <param name="MaxOutputTokens">Hard ceiling on reply length.</param>
/// <param name="JsonSchema">
/// When set, the model is asked for JSON matching this schema instead of prose.
/// </param>
/// <param name="ThinkingBudget">
/// Reasoning budget in tokens; 0 disables thinking.
/// </param>
/// <param name="DeadlineAt">
/// Instant past which admission should fail rather than queue. A turn with a
/// wall-clock budget passes its own deadline so it is told immediately that the
/// request cannot be admitted in time, and can degrade — drop retrieval, skip
/// extraction — instead of stalling.
/// </param>
public sealed record ModelRequest(
    IReadOnlyList<ModelContent> Contents,
    string? Model = null,
    string? SystemInstruction = null,
    IReadOnlyList<ModelToolDeclaration>? Tools = null,
    double? Temperature = null,
    int? MaxOutputTokens = null,
    string? JsonSchema = null,
    int? ThinkingBudget = null,
    DateTimeOffset? DeadlineAt = null);

/// <summary>Something the model produced while streaming.</summary>
public abstract record ModelStreamEvent
{
    private protected ModelStreamEvent()
    {
    }
}

/// <summary>A chunk of reply text.</summary>
/// <param name="Text">The chunk.</param>
public sealed record ModelTextEvent(string Text) : ModelStreamEvent;

/// <summary>A tool the model asked to run.</summary>
/// <param name="Call">The call.</param>
public sealed record ModelFunctionCallEvent(ModelFunctionCall Call) : ModelStreamEvent;

/// <summary>The final accounting, emitted once at the end of a stream.</summary>
/// <param name="Usage">What the call consumed.</param>
public sealed record ModelUsageEvent(ModelUsage Usage) : ModelStreamEvent;

/// <summary>
/// The single egress point to a language model.
/// </summary>
/// <remarks>
/// A port, so handlers never reference a provider SDK and can be tested without
/// a network. The previous system had the same arrangement for the same reason:
/// one module owned every call to Gemini, which is what made rate budgeting and
/// retry policy possible to reason about at all.
/// </remarks>
public interface ILanguageModel
{
    /// <summary>Generates a complete reply.</summary>
    /// <param name="request">The call.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The reply, its tool calls and its usage.</returns>
    Task<ModelResponse> GenerateAsync(
        ModelRequest request,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Streams a reply as it is produced.
    /// </summary>
    /// <remarks>
    /// Text arrives in chunks, tool calls as they are decided, and exactly one
    /// usage event last. Time-to-first-token is what makes a voice turn feel
    /// immediate, so the conversational path always streams.
    /// </remarks>
    /// <param name="request">The call.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The events, in the order the model produced them.</returns>
    IAsyncEnumerable<ModelStreamEvent> StreamAsync(
        ModelRequest request,
        CancellationToken cancellationToken = default);
}

/// <summary>Which side of a retrieval pair an embedding is for.</summary>
/// <remarks>
/// Query and document embeddings are asymmetric in this model family:
/// embedding a question as a document measurably degrades recall. The call site
/// must always say which side it is on, so this has no default.
/// </remarks>
public enum EmbeddingTask
{
    /// <summary>A question being asked.</summary>
    RetrievalQuery = 0,

    /// <summary>Content being indexed.</summary>
    RetrievalDocument = 1,

    /// <summary>Comparing two pieces of text directly.</summary>
    SemanticSimilarity = 2,

    /// <summary>Assigning text to a category.</summary>
    Classification = 3,

    /// <summary>Grouping text without labels.</summary>
    Clustering = 4,
}

/// <summary>Turns text into vectors.</summary>
/// <remarks>
/// Separate from <see cref="ILanguageModel"/> because the two have different
/// budgets, different failure modes and different call sites — ingestion embeds
/// in bulk off the critical path, while a turn embeds one query on it.
/// </remarks>
public interface IEmbeddingModel
{
    /// <summary>Embeds a batch of text.</summary>
    /// <param name="inputs">The text, in order.</param>
    /// <param name="task">Which side of the retrieval pair these are.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>One vector per input, in the same order.</returns>
    Task<IReadOnlyList<float[]>> EmbedAsync(
        IReadOnlyList<string> inputs,
        EmbeddingTask task,
        CancellationToken cancellationToken = default);
}
