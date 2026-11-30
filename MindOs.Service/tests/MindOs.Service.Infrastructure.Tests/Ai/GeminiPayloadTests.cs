using System.Text;
using System.Text.Json;
using MindOs.Service.Application.Abstractions.Ai;
using MindOs.Service.Infrastructure.Ai;

namespace MindOs.Service.Infrastructure.Tests.Ai;

/// <summary>
/// Covers the shape of what goes to the provider and what comes back.
/// </summary>
/// <remarks>
/// These are the details that cannot be checked by reading the code and that
/// fail silently when wrong: a signature in the wrong place is accepted by the
/// serializer and rejected by the API one request later.
/// </remarks>
public sealed class GeminiPayloadTests
{
    [Fact]
    public void WriteGenerateRequest_PutsTheThoughtSignatureBesideTheFunctionCall()
    {
        var request = new ModelRequest([
            ModelContent.FromFunctionCalls([
                new ModelFunctionCall("search", """{"query":"notes"}""", "call-1", "sig-abc"),
            ]),
        ]);

        var part = FirstPart(Write(request));

        // A sibling of functionCall, not a field inside it. This is where the
        // API both emits and expects it, and replaying a call without it is
        // rejected outright.
        part.GetProperty("thoughtSignature").GetString().ShouldBe("sig-abc");
        part.GetProperty("functionCall").TryGetProperty("thoughtSignature", out _).ShouldBeFalse();
    }

    [Fact]
    public void WriteGenerateRequest_WritesCallArgumentsAsStructureRatherThanAString()
    {
        var request = new ModelRequest([
            ModelContent.FromFunctionCalls([
                new ModelFunctionCall("search", """{"query":"notes","limit":5}"""),
            ]),
        ]);

        var args = FirstPart(Write(request)).GetProperty("functionCall").GetProperty("args");

        args.ValueKind.ShouldBe(JsonValueKind.Object);
        args.GetProperty("query").GetString().ShouldBe("notes");
        args.GetProperty("limit").GetInt32().ShouldBe(5);
    }

    [Fact]
    public void WriteGenerateRequest_WrapsAToolResultThatIsNotAnObject()
    {
        var request = new ModelRequest([
            ModelContent.FromToolResults([new FunctionResponsePart(null, "clock", "\"09:30\"")]),
        ]);

        var response = FirstPart(Write(request))
            .GetProperty("functionResponse")
            .GetProperty("response");

        // The API rejects a bare scalar here, and a tool that returned one
        // still has something to say, so it is wrapped rather than dropped.
        response.ValueKind.ShouldBe(JsonValueKind.Object);
        response.GetProperty("result").GetString().ShouldBe("09:30");
    }

    [Fact]
    public void WriteGenerateRequest_OmitsTheThinkingConfigEntirelyWhenThereIsNoBudget()
    {
        var request = new ModelRequest([ModelContent.FromText(ModelRole.User, "hello")]);

        var config = Parse(GeminiRequestWriter.WriteGenerateRequest(request, thinkingBudget: null))
            .RootElement
            .GetProperty("generationConfig");

        // Absent, not null. An explicit null is still a present key, which is
        // what the models that reject this field object to.
        config.TryGetProperty("thinkingConfig", out _).ShouldBeFalse();
    }

    [Fact]
    public void WriteGenerateRequest_SendsAZeroThinkingBudgetWhenAsked()
    {
        var request = new ModelRequest([ModelContent.FromText(ModelRole.User, "hello")]);

        var budget = Parse(GeminiRequestWriter.WriteGenerateRequest(request, thinkingBudget: 0))
            .RootElement
            .GetProperty("generationConfig")
            .GetProperty("thinkingConfig")
            .GetProperty("thinkingBudget");

        budget.GetInt32().ShouldBe(0);
    }

    [Fact]
    public void WriteGenerateRequest_CarriesTheSystemInstructionOutsideTheConversation()
    {
        var request = new ModelRequest(
            [ModelContent.FromText(ModelRole.User, "hello")],
            SystemInstruction: "Be brief.");

        var root = Parse(GeminiRequestWriter.WriteGenerateRequest(request, null)).RootElement;

        // Not a turn: it has no role, and it does not appear in contents.
        root.GetProperty("contents").GetArrayLength().ShouldBe(1);
        root.GetProperty("systemInstruction")
            .GetProperty("parts")[0]
            .GetProperty("text")
            .GetString()
            .ShouldBe("Be brief.");
        root.GetProperty("systemInstruction").TryGetProperty("role", out _).ShouldBeFalse();
    }

    [Fact]
    public void ReadChunk_ReadsTheThoughtSignatureFromThePart()
    {
        var chunk = GeminiResponseReader.ReadChunk(Parse("""
            {
              "candidates": [{
                "content": {
                  "parts": [{
                    "functionCall": { "id": "call-1", "name": "search", "args": { "query": "notes" } },
                    "thoughtSignature": "sig-abc"
                  }]
                }
              }]
            }
            """).RootElement);

        var call = chunk.FunctionCalls.ShouldHaveSingleItem();

        // The defect this guards against: reading a projection of the call
        // that omitted the signature, so the next request was rejected and
        // every tool conversation failed on its second turn.
        call.ThoughtSignature.ShouldBe("sig-abc");
        call.Name.ShouldBe("search");
        call.Id.ShouldBe("call-1");
    }

    [Fact]
    public void ReadChunk_AcceptsTheSnakeCaseSpellingOfTheSignature()
    {
        var chunk = GeminiResponseReader.ReadChunk(Parse("""
            {
              "candidates": [{
                "content": {
                  "parts": [{
                    "functionCall": { "name": "search", "args": {} },
                    "thought_signature": "sig-snake"
                  }]
                }
              }]
            }
            """).RootElement);

        chunk.FunctionCalls.ShouldHaveSingleItem().ThoughtSignature.ShouldBe("sig-snake");
    }

    [Fact]
    public void ReadChunk_SkipsThoughtParts()
    {
        var chunk = GeminiResponseReader.ReadChunk(Parse("""
            {
              "candidates": [{
                "content": {
                  "parts": [
                    { "text": "reasoning about it", "thought": true },
                    { "text": "The answer is four." }
                  ]
                }
              }]
            }
            """).RootElement);

        // Reasoning is not reply. Speaking it would leak the model's working.
        chunk.Text.ShouldBe("The answer is four.");
    }

    [Fact]
    public void ReadChunk_ReadsUsageWhenThePayloadCarriesIt()
    {
        var chunk = GeminiResponseReader.ReadChunk(Parse("""
            {
              "usageMetadata": {
                "promptTokenCount": 120,
                "candidatesTokenCount": 40,
                "cachedContentTokenCount": 64,
                "thoughtsTokenCount": 0
              }
            }
            """).RootElement);

        chunk.Usage.ShouldBe(new ModelUsage(120, 40, 64, 0));
    }

    [Fact]
    public void ReadChunk_ReportsNoUsageWhenThePayloadHasNone()
    {
        var chunk = GeminiResponseReader.ReadChunk(Parse("""{ "candidates": [] }""").RootElement);

        // Distinguishable from a reading of zero, because the caller keeps the
        // last reading it saw rather than overwriting it with nothing.
        chunk.Usage.ShouldBeNull();
    }

    [Fact]
    public void ReadChunk_IgnoresAnUnrecognisedPayload()
    {
        var chunk = GeminiResponseReader.ReadChunk(Parse("""{ "promptFeedback": {} }""").RootElement);

        chunk.Text.ShouldBeEmpty();
        chunk.FunctionCalls.ShouldBeEmpty();
        chunk.Usage.ShouldBeNull();
    }

    [Fact]
    public void ReadEmbeddings_ScalesEachVectorToUnitLength()
    {
        var vectors = GeminiResponseReader.ReadEmbeddings(Parse("""
            { "embeddings": [{ "values": [3.0, 4.0] }] }
            """).RootElement);

        var vector = vectors.ShouldHaveSingleItem();

        // Truncating a Matryoshka embedding leaves it un-normalised, and
        // cosine distance over un-normalised vectors is not the similarity
        // pgvector is assumed to be computing.
        vector[0].ShouldBe(0.6f, 1e-6);
        vector[1].ShouldBe(0.8f, 1e-6);
    }

    [Fact]
    public void ReadEmbeddings_LeavesAZeroVectorAlone()
    {
        var vectors = GeminiResponseReader.ReadEmbeddings(Parse("""
            { "embeddings": [{ "values": [0.0, 0.0] }] }
            """).RootElement);

        vectors.ShouldHaveSingleItem().ShouldAllBe(component => component == 0f);
    }

    [Fact]
    public void WriteEmbedRequest_NamesTheModelInEverySubRequest()
    {
        var payload = Parse(GeminiRequestWriter.WriteEmbedRequest(
            "gemini-embedding-001",
            ["first", "second"],
            EmbeddingTask.RetrievalDocument,
            dimensions: 768));

        var requests = payload.RootElement.GetProperty("requests");

        requests.GetArrayLength().ShouldBe(2);

        foreach (var request in requests.EnumerateArray())
        {
            // The API rejects the batch if the per-request model disagrees
            // with the one in the path.
            request.GetProperty("model").GetString().ShouldBe("models/gemini-embedding-001");
            request.GetProperty("taskType").GetString().ShouldBe("RETRIEVAL_DOCUMENT");
            request.GetProperty("outputDimensionality").GetInt32().ShouldBe(768);
        }
    }

    [Fact]
    public void WriteEmbedRequest_DistinguishesQueriesFromDocuments()
    {
        var payload = Parse(GeminiRequestWriter.WriteEmbedRequest(
            "gemini-embedding-001",
            ["what did I decide?"],
            EmbeddingTask.RetrievalQuery,
            dimensions: 768));

        // Asymmetric spaces: embedding a question as a document degrades
        // recall without producing any error, so the side must travel.
        payload.RootElement
            .GetProperty("requests")[0]
            .GetProperty("taskType")
            .GetString()
            .ShouldBe("RETRIEVAL_QUERY");
    }

    private static JsonDocument Write(ModelRequest request) =>
        Parse(GeminiRequestWriter.WriteGenerateRequest(request, thinkingBudget: null));

    private static JsonDocument Parse(byte[] payload) =>
        JsonDocument.Parse(Encoding.UTF8.GetString(payload));

    private static JsonDocument Parse(string payload) => JsonDocument.Parse(payload);

    private static JsonElement FirstPart(JsonDocument payload) =>
        payload.RootElement.GetProperty("contents")[0].GetProperty("parts")[0];
}
