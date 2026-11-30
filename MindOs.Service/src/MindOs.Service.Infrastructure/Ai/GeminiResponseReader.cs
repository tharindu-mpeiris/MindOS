using System.Text.Json;
using MindOs.Service.Application.Abstractions.Ai;

namespace MindOs.Service.Infrastructure.Ai;

/// <summary>What one streamed chunk carried.</summary>
/// <param name="Text">Reply text, empty when the chunk had none.</param>
/// <param name="FunctionCalls">Tool calls the chunk announced.</param>
/// <param name="Usage">
/// The running total, when the chunk reported one. Cumulative per chunk rather
/// than incremental, so the last reading wins — summing them would multiply the
/// reported cost.
/// </param>
internal readonly record struct GeminiChunk(
    string Text,
    IReadOnlyList<ModelFunctionCall> FunctionCalls,
    ModelUsage? Usage);

/// <summary>
/// Reads the provider's response shape.
/// </summary>
/// <remarks>
/// Deliberately tolerant. Every field is probed for presence and kind rather
/// than assumed, so a minor change in the response — a new part type, a renamed
/// usage counter — degrades to "nothing read" for that one field instead of
/// throwing and failing the turn.
/// </remarks>
internal static class GeminiResponseReader
{
    /// <summary>Reads one chunk of a streamed generation.</summary>
    /// <param name="payload">The chunk's JSON.</param>
    /// <returns>What it carried.</returns>
    public static GeminiChunk ReadChunk(JsonElement payload)
    {
        var text = string.Empty;
        List<ModelFunctionCall>? calls = null;

        foreach (var part in EnumerateParts(payload))
        {
            // A thought part is reasoning, not reply. Speaking it would leak
            // the model's working to the user.
            if (part.TryGetProperty("thought", out var thought)
                && thought.ValueKind is JsonValueKind.True)
            {
                continue;
            }

            if (part.TryGetProperty("text", out var chunkText)
                && chunkText.ValueKind is JsonValueKind.String)
            {
                text += chunkText.GetString();
            }

            if (ReadFunctionCall(part) is { } call)
            {
                (calls ??= []).Add(call);
            }
        }

        return new GeminiChunk(
            text,
            calls ?? [],
            ReadUsage(payload));
    }

    /// <summary>Reads the vectors from a batch embedding response.</summary>
    /// <param name="payload">The response JSON.</param>
    /// <returns>One vector per input, in request order.</returns>
    public static IReadOnlyList<float[]> ReadEmbeddings(JsonElement payload)
    {
        if (!payload.TryGetProperty("embeddings", out var embeddings)
            || embeddings.ValueKind is not JsonValueKind.Array)
        {
            return [];
        }

        var vectors = new List<float[]>(embeddings.GetArrayLength());

        foreach (var embedding in embeddings.EnumerateArray())
        {
            if (embedding.ValueKind is not JsonValueKind.Object
                || !embedding.TryGetProperty("values", out var values)
                || values.ValueKind is not JsonValueKind.Array)
            {
                vectors.Add([]);
                continue;
            }

            var vector = new float[values.GetArrayLength()];
            var index = 0;

            foreach (var value in values.EnumerateArray())
            {
                vector[index++] = value.ValueKind is JsonValueKind.Number
                    ? value.GetSingle()
                    : 0f;
            }

            vectors.Add(Normalize(vector));
        }

        return vectors;
    }

    /// <summary>
    /// Reads a function call from a part.
    /// </summary>
    /// <remarks>
    /// The signature is read from the part first and the call object second,
    /// because the API emits it as a sibling of <c>functionCall</c>. The system
    /// this replaces originally read a convenience accessor that projected each
    /// call down to its id, name and arguments; the signature was never seen,
    /// and the provider then rejected the follow-up request with a 400. Reading
    /// the part is what makes tool conversations survive their second turn.
    /// </remarks>
    private static ModelFunctionCall? ReadFunctionCall(JsonElement part)
    {
        if (!part.TryGetProperty("functionCall", out var call)
            || call.ValueKind is not JsonValueKind.Object
            || !call.TryGetProperty("name", out var name)
            || name.ValueKind is not JsonValueKind.String
            || name.GetString() is not { Length: > 0 } toolName)
        {
            return null;
        }

        var arguments = call.TryGetProperty("args", out var args)
            && args.ValueKind is JsonValueKind.Object
                ? args.GetRawText()
                : "{}";

        var id = call.TryGetProperty("id", out var callId)
            && callId.ValueKind is JsonValueKind.String
                ? callId.GetString()
                : null;

        return new ModelFunctionCall(
            toolName,
            arguments,
            id,
            ReadThoughtSignature(part) ?? ReadThoughtSignature(call));
    }

    private static string? ReadThoughtSignature(JsonElement element)
    {
        foreach (var spelling in (ReadOnlySpan<string>)["thoughtSignature", "thought_signature"])
        {
            if (element.TryGetProperty(spelling, out var signature)
                && signature.ValueKind is JsonValueKind.String
                && signature.GetString() is { Length: > 0 } value)
            {
                return value;
            }
        }

        return null;
    }

    private static ModelUsage? ReadUsage(JsonElement payload)
    {
        if (!payload.TryGetProperty("usageMetadata", out var meta)
            || meta.ValueKind is not JsonValueKind.Object)
        {
            return null;
        }

        return new ModelUsage(
            ReadCount(meta, "promptTokenCount"),
            ReadCount(meta, "candidatesTokenCount"),
            ReadCount(meta, "cachedContentTokenCount"),
            ReadCount(meta, "thoughtsTokenCount"));
    }

    private static int ReadCount(JsonElement meta, string property) =>
        meta.TryGetProperty(property, out var value)
        && value.ValueKind is JsonValueKind.Number
        && value.TryGetInt32(out var count)
            ? count
            : 0;

    private static IEnumerable<JsonElement> EnumerateParts(JsonElement payload)
    {
        if (!payload.TryGetProperty("candidates", out var candidates)
            || candidates.ValueKind is not JsonValueKind.Array)
        {
            yield break;
        }

        foreach (var candidate in candidates.EnumerateArray())
        {
            if (candidate.ValueKind is not JsonValueKind.Object
                || !candidate.TryGetProperty("content", out var content)
                || content.ValueKind is not JsonValueKind.Object
                || !content.TryGetProperty("parts", out var parts)
                || parts.ValueKind is not JsonValueKind.Array)
            {
                continue;
            }

            foreach (var part in parts.EnumerateArray())
            {
                if (part.ValueKind is JsonValueKind.Object)
                {
                    yield return part;
                }
            }
        }
    }

    /// <summary>
    /// Scales a vector to unit length.
    /// </summary>
    /// <remarks>
    /// Required at a non-default output width. Truncating a Matryoshka
    /// embedding leaves it un-normalised, and cosine distance over
    /// un-normalised vectors is not the similarity pgvector's <c>&lt;=&gt;</c>
    /// operator is assumed to be computing.
    /// </remarks>
    private static float[] Normalize(float[] vector)
    {
        double sumSquares = 0;

        foreach (var component in vector)
        {
            sumSquares += (double)component * component;
        }

        if (sumSquares == 0)
        {
            return vector;
        }

        var magnitude = Math.Sqrt(sumSquares);

        for (var index = 0; index < vector.Length; index++)
        {
            vector[index] = (float)(vector[index] / magnitude);
        }

        return vector;
    }
}
