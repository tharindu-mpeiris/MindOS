using MindOs.Service.Application.Abstractions.Ai;

namespace MindOs.Service.Application.Tests.Abstractions;

/// <summary>
/// Covers reading JSON out of a model reply.
/// </summary>
/// <remarks>
/// Structured output makes a malformed reply rare rather than impossible, and
/// the consequences are asymmetric: a single unreadable extraction should drop
/// one memory, not fail a job extracting a hundred.
/// </remarks>
public sealed class ModelJsonTests
{
    private sealed record Extraction(string Subject, int Confidence);

    [Fact]
    public void ParseLoose_ReadsACleanReply()
    {
        var value = ModelJson.ParseLoose<Extraction>("""{"subject":"deploy","confidence":80}""");

        value.ShouldBe(new Extraction("deploy", 80));
    }

    [Fact]
    public void ParseLoose_ReadsAReplyInAFencedBlock()
    {
        var value = ModelJson.ParseLoose<Extraction>("""
            ```json
            {"subject":"deploy","confidence":80}
            ```
            """);

        value.ShouldBe(new Extraction("deploy", 80));
    }

    [Fact]
    public void ParseLoose_ReadsAReplyWrappedInProse()
    {
        var value = ModelJson.ParseLoose<Extraction>(
            """Here is what I found: {"subject":"deploy","confidence":80} — hope that helps.""");

        value.ShouldBe(new Extraction("deploy", 80));
    }

    [Fact]
    public void ParseLoose_MatchesPropertyNamesRegardlessOfCase()
    {
        var value = ModelJson.ParseLoose<Extraction>("""{"Subject":"deploy","Confidence":80}""");

        value.ShouldBe(new Extraction("deploy", 80));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    [InlineData("I could not find anything.")]
    [InlineData("{\"subject\": \"deploy\",")]
    public void ParseLoose_ReturnsNullRatherThanThrowing(string? raw)
    {
        // The caller decides whether an unreadable reply is fatal, so nothing
        // here escalates it to an exception.
        ModelJson.ParseLoose<Extraction>(raw).ShouldBeNull();
    }
}
