namespace MindOs.Service.Application.Abstractions.Ai;

/// <summary>
/// Who produced a turn of conversation.
/// </summary>
/// <remarks>
/// <c>Model</c>, not <c>Assistant</c>, and there is no system role at all —
/// Gemini takes system text as a separate top-level field rather than as a turn.
/// The vocabulary is deliberately not interchangeable with the OpenAI shape, so
/// an adapter converting between them cannot do it by accident.
/// </remarks>
public enum ModelRole
{
    /// <summary>The person.</summary>
    User = 0,

    /// <summary>The model.</summary>
    Model = 1,
}

/// <summary>One part of a turn: text, a tool call, or a tool result.</summary>
/// <remarks>
/// A turn can hold several — a model reply that calls two tools is one content
/// with two function-call parts.
/// </remarks>
public abstract record ModelPart
{
    private protected ModelPart()
    {
    }
}

/// <summary>Plain text.</summary>
/// <param name="Text">The text.</param>
public sealed record TextPart(string Text) : ModelPart;

/// <summary>A tool the model asked to run.</summary>
/// <param name="Call">The call.</param>
public sealed record FunctionCallPart(ModelFunctionCall Call) : ModelPart;

/// <summary>The result of a tool, fed back to the model.</summary>
/// <param name="Id">Correlates with the call; absent on older models.</param>
/// <param name="Name">The tool's name.</param>
/// <param name="Response">The result, as a JSON object.</param>
public sealed record FunctionResponsePart(string? Id, string Name, string Response) : ModelPart;

/// <summary>A tool call the model emitted.</summary>
/// <param name="Name">The tool's name.</param>
/// <param name="Arguments">The arguments, as a JSON object.</param>
/// <param name="Id">
/// The provider's id for this call. Absent on older models, where calls are
/// correlated by name instead.
/// </param>
/// <param name="ThoughtSignature">
/// Opaque token the model attached to the call.
/// </param>
/// <remarks>
/// <para>
/// <paramref name="ThoughtSignature"/> is not optional metadata. Gemini 3.x
/// <strong>rejects the next request with a 400</strong> if a function call is
/// replayed in the conversation without the signature it originally carried.
/// Dropping it breaks every tool-using conversation on its second turn.
/// </para>
/// <para>
/// It is a sibling of the call in the provider's wire format, not a field
/// inside it, which is why it is carried here rather than in the arguments.
/// </para>
/// </remarks>
public sealed record ModelFunctionCall(
    string Name,
    string Arguments,
    string? Id = null,
    string? ThoughtSignature = null);

/// <summary>One turn of conversation.</summary>
/// <param name="Role">Who produced it.</param>
/// <param name="Parts">Its parts, in order.</param>
public sealed record ModelContent(ModelRole Role, IReadOnlyList<ModelPart> Parts)
{
    /// <summary>A turn of plain text.</summary>
    /// <param name="role">Who produced it.</param>
    /// <param name="text">The text.</param>
    /// <returns>The turn.</returns>
    public static ModelContent FromText(ModelRole role, string text) =>
        new(role, [new TextPart(text)]);

    /// <summary>
    /// A model turn echoing the calls it just made, for history.
    /// </summary>
    /// <remarks>
    /// Each call keeps its <see cref="ModelFunctionCall.ThoughtSignature"/>:
    /// replaying a call without it is rejected, which fails every tool-using
    /// conversation on its second request.
    /// </remarks>
    /// <param name="calls">The calls the model made.</param>
    /// <returns>The turn.</returns>
    public static ModelContent FromFunctionCalls(IEnumerable<ModelFunctionCall> calls)
    {
        ArgumentNullException.ThrowIfNull(calls);

        return new ModelContent(
            ModelRole.Model,
            [.. calls.Select(call => new FunctionCallPart(call))]);
    }

    /// <summary>
    /// A turn feeding tool results back to the model.
    /// </summary>
    /// <remarks>
    /// Counter-intuitive but correct: tool results are authored by the caller,
    /// so they carry the user role. This API has no tool role.
    /// </remarks>
    /// <param name="results">The results, one per call.</param>
    /// <returns>The turn.</returns>
    public static ModelContent FromToolResults(IEnumerable<FunctionResponsePart> results)
    {
        ArgumentNullException.ThrowIfNull(results);

        return new ModelContent(ModelRole.User, [.. results]);
    }
}

/// <summary>What one model call consumed.</summary>
/// <param name="InputTokens">Tokens sent.</param>
/// <param name="OutputTokens">Tokens produced.</param>
/// <param name="CachedTokens">
/// Input tokens served from the provider's prompt cache. Billed at a discount
/// and tracked separately so caching wins are visible rather than hidden inside
/// the input count.
/// </param>
/// <param name="ThoughtTokens">
/// Reasoning tokens. Non-zero here means the thinking budget leaked — see
/// <see cref="ModelRequest.ThinkingBudget"/>.
/// </param>
public readonly record struct ModelUsage(
    int InputTokens,
    int OutputTokens,
    int CachedTokens,
    int ThoughtTokens)
{
    /// <summary>Nothing consumed.</summary>
    public static ModelUsage None => default;

    /// <summary>Input plus output.</summary>
    public int TotalTokens => InputTokens + OutputTokens;

    /// <summary>Adds two readings, for a turn that made several calls.</summary>
    /// <param name="left">Left operand.</param>
    /// <param name="right">Right operand.</param>
    /// <returns>The sum.</returns>
    public static ModelUsage operator +(ModelUsage left, ModelUsage right) =>
        new(
            left.InputTokens + right.InputTokens,
            left.OutputTokens + right.OutputTokens,
            left.CachedTokens + right.CachedTokens,
            left.ThoughtTokens + right.ThoughtTokens);

    /// <summary>Named alternate to <c>operator +</c>.</summary>
    /// <param name="other">The reading to add.</param>
    /// <returns>The sum.</returns>
    public ModelUsage Add(ModelUsage other) => this + other;
}

/// <summary>What a model call returned.</summary>
/// <param name="Text">The reply text, empty when the model only called tools.</param>
/// <param name="FunctionCalls">Tools the model asked to run.</param>
/// <param name="Usage">What the call consumed.</param>
public sealed record ModelResponse(
    string Text,
    IReadOnlyList<ModelFunctionCall> FunctionCalls,
    ModelUsage Usage);
