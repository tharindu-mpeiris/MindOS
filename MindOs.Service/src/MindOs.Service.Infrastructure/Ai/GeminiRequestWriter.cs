using System.Buffers;
using System.Text.Json;
using MindOs.Service.Application.Abstractions.Ai;

namespace MindOs.Service.Infrastructure.Ai;

/// <summary>
/// Writes the provider's request body straight to UTF-8.
/// </summary>
/// <remarks>
/// <para>
/// Hand-written rather than serialised from DTOs, for two reasons that both
/// come from the wire format rather than from taste.
/// </para>
/// <para>
/// A part is a union — text, a function call, or a function response — and the
/// discriminator is the property name. Modelling that as a DTO hierarchy needs
/// a custom converter per case, which is more code than writing the shape once.
/// </para>
/// <para>
/// More importantly, <c>thinkingConfig</c> must be <em>absent</em>, not null,
/// for the models that reject it; and <c>thoughtSignature</c> must sit beside
/// <c>functionCall</c> rather than inside it. Both are positional facts about
/// the payload that a serializer's conventions can quietly get wrong — and did,
/// in the system this replaces, where a convenience accessor dropped the
/// signature and every tool conversation failed on its second turn.
/// </para>
/// </remarks>
internal static class GeminiRequestWriter
{
    /// <summary>
    /// Writes a generation request.
    /// </summary>
    /// <param name="request">The call.</param>
    /// <param name="thinkingBudget">
    /// Reasoning budget to send, or null to omit <c>thinkingConfig</c>
    /// altogether.
    /// </param>
    /// <returns>The request body, as UTF-8 bytes.</returns>
    public static byte[] WriteGenerateRequest(ModelRequest request, int? thinkingBudget)
    {
        var buffer = new ArrayBufferWriter<byte>();

        using (var writer = new Utf8JsonWriter(buffer))
        {
            writer.WriteStartObject();

            writer.WriteStartArray("contents");

            foreach (var content in request.Contents)
            {
                WriteContent(writer, content);
            }

            writer.WriteEndArray();

            if (!string.IsNullOrWhiteSpace(request.SystemInstruction))
            {
                // A Content, not a string — and not a turn: it has no role.
                writer.WriteStartObject("systemInstruction");
                writer.WriteStartArray("parts");
                writer.WriteStartObject();
                writer.WriteString("text", request.SystemInstruction);
                writer.WriteEndObject();
                writer.WriteEndArray();
                writer.WriteEndObject();
            }

            if (request.Tools is { Count: > 0 })
            {
                WriteTools(writer, request.Tools);
            }

            WriteGenerationConfig(writer, request, thinkingBudget);

            writer.WriteEndObject();
        }

        return buffer.WrittenSpan.ToArray();
    }

    /// <summary>
    /// Writes a batch embedding request.
    /// </summary>
    /// <param name="model">The embedding model, unqualified.</param>
    /// <param name="inputs">The texts.</param>
    /// <param name="task">Which side of the retrieval pair these are.</param>
    /// <param name="dimensions">Output width to request.</param>
    /// <returns>The request body, as UTF-8 bytes.</returns>
    public static byte[] WriteEmbedRequest(
        string model,
        IReadOnlyList<string> inputs,
        EmbeddingTask task,
        int dimensions)
    {
        var buffer = new ArrayBufferWriter<byte>();
        var qualified = $"models/{model}";
        var taskName = WireName(task);

        using (var writer = new Utf8JsonWriter(buffer))
        {
            writer.WriteStartObject();
            writer.WriteStartArray("requests");

            foreach (var input in inputs)
            {
                writer.WriteStartObject();

                // The model is named per sub-request as well as in the path;
                // the API rejects the batch if they disagree.
                writer.WriteString("model", qualified);

                writer.WriteStartObject("content");
                writer.WriteStartArray("parts");
                writer.WriteStartObject();
                writer.WriteString("text", input);
                writer.WriteEndObject();
                writer.WriteEndArray();
                writer.WriteEndObject();

                writer.WriteString("taskType", taskName);
                writer.WriteNumber("outputDimensionality", dimensions);

                writer.WriteEndObject();
            }

            writer.WriteEndArray();
            writer.WriteEndObject();
        }

        return buffer.WrittenSpan.ToArray();
    }

    /// <summary>The provider's spelling of an embedding task.</summary>
    /// <param name="task">The task.</param>
    /// <returns>Its wire name.</returns>
    /// <exception cref="ArgumentOutOfRangeException">The task is not known.</exception>
    private static string WireName(EmbeddingTask task) => task switch
    {
        EmbeddingTask.RetrievalQuery => "RETRIEVAL_QUERY",
        EmbeddingTask.RetrievalDocument => "RETRIEVAL_DOCUMENT",
        EmbeddingTask.SemanticSimilarity => "SEMANTIC_SIMILARITY",
        EmbeddingTask.Classification => "CLASSIFICATION",
        EmbeddingTask.Clustering => "CLUSTERING",
        _ => throw new ArgumentOutOfRangeException(nameof(task), task, "Unknown embedding task."),
    };

    private static void WriteContent(Utf8JsonWriter writer, ModelContent content)
    {
        writer.WriteStartObject();
        writer.WriteString("role", content.Role == ModelRole.Model ? "model" : "user");
        writer.WriteStartArray("parts");

        foreach (var part in content.Parts)
        {
            WritePart(writer, part);
        }

        writer.WriteEndArray();
        writer.WriteEndObject();
    }

    private static void WritePart(Utf8JsonWriter writer, ModelPart part)
    {
        writer.WriteStartObject();

        switch (part)
        {
            case TextPart text:
                writer.WriteString("text", text.Text);
                break;

            case FunctionCallPart call:
                writer.WriteStartObject("functionCall");

                if (call.Call.Id is { Length: > 0 } callId)
                {
                    writer.WriteString("id", callId);
                }

                writer.WriteString("name", call.Call.Name);
                writer.WritePropertyName("args");
                WriteJsonObject(writer, call.Call.Arguments);
                writer.WriteEndObject();

                // A sibling of functionCall, not a field inside it. Omitting it
                // when replaying a call the model made earns a 400.
                if (call.Call.ThoughtSignature is { Length: > 0 } signature)
                {
                    writer.WriteString("thoughtSignature", signature);
                }

                break;

            case FunctionResponsePart response:
                writer.WriteStartObject("functionResponse");

                if (response.Id is { Length: > 0 } responseId)
                {
                    writer.WriteString("id", responseId);
                }

                writer.WriteString("name", response.Name);
                writer.WritePropertyName("response");
                WriteJsonObject(writer, response.Response);
                writer.WriteEndObject();
                break;

            default:
                throw new ArgumentOutOfRangeException(
                    nameof(part),
                    part.GetType().Name,
                    "Unknown model part.");
        }

        writer.WriteEndObject();
    }

    private static void WriteTools(
        Utf8JsonWriter writer,
        IReadOnlyList<ModelToolDeclaration> tools)
    {
        writer.WriteStartArray("tools");
        writer.WriteStartObject();
        writer.WriteStartArray("functionDeclarations");

        foreach (var tool in tools)
        {
            writer.WriteStartObject();
            writer.WriteString("name", tool.Name);
            writer.WriteString("description", tool.Description);
            writer.WritePropertyName("parameters");
            WriteJsonObject(writer, tool.ParametersSchema);
            writer.WriteEndObject();
        }

        writer.WriteEndArray();
        writer.WriteEndObject();
        writer.WriteEndArray();
    }

    private static void WriteGenerationConfig(
        Utf8JsonWriter writer,
        ModelRequest request,
        int? thinkingBudget)
    {
        writer.WriteStartObject("generationConfig");

        if (request.Temperature is { } temperature)
        {
            writer.WriteNumber("temperature", temperature);
        }

        if (request.MaxOutputTokens is { } maxOutputTokens)
        {
            writer.WriteNumber("maxOutputTokens", maxOutputTokens);
        }

        if (request.JsonSchema is { Length: > 0 } schema)
        {
            // Native structured output, rather than asking in the prompt for
            // JSON. Prompt-level instructions fail often enough to matter at
            // extraction volume.
            writer.WriteString("responseMimeType", "application/json");
            writer.WritePropertyName("responseSchema");
            WriteJsonObject(writer, schema);
        }

        if (thinkingBudget is { } budget)
        {
            writer.WriteStartObject("thinkingConfig");
            writer.WriteNumber("thinkingBudget", budget);
            writer.WriteEndObject();
        }

        writer.WriteEndObject();
    }

    /// <summary>
    /// Writes a caller-supplied JSON object through verbatim.
    /// </summary>
    /// <remarks>
    /// Arguments, tool results and schemas all reach us as JSON text, built by
    /// whatever produced them. Re-parsing is the only way to write them into
    /// the payload as structure rather than as a quoted string, and it doubles
    /// as validation: anything that is not an object is wrapped rather than
    /// sent as-is, because the API rejects a non-object in all three positions
    /// and would blame the whole request rather than the one field.
    /// </remarks>
    private static void WriteJsonObject(Utf8JsonWriter writer, string json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            writer.WriteStartObject();
            writer.WriteEndObject();
            return;
        }

        try
        {
            using var document = JsonDocument.Parse(json);

            if (document.RootElement.ValueKind is JsonValueKind.Object)
            {
                document.RootElement.WriteTo(writer);
                return;
            }

            // A tool that returned a bare scalar still has something to say.
            // Wrapping it keeps the result readable to the model instead of
            // discarding it.
            writer.WriteStartObject();
            writer.WritePropertyName("result");
            document.RootElement.WriteTo(writer);
            writer.WriteEndObject();
        }
        catch (JsonException)
        {
            writer.WriteStartObject();
            writer.WriteString("result", json);
            writer.WriteEndObject();
        }
    }
}
