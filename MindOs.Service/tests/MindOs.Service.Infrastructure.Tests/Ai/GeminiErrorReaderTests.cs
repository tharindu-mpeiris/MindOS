using System.Net;
using MindOs.Service.Infrastructure.Ai;

namespace MindOs.Service.Infrastructure.Tests.Ai;

/// <summary>
/// Covers how a failed call is classified.
/// </summary>
/// <remarks>
/// The classification decides what happens next — wait, retry, or give up —
/// so getting it wrong either hammers a quota that will not budge or abandons
/// a transient blip. The hardest case is a 429, which covers both.
/// </remarks>
public sealed class GeminiErrorReaderTests
{
    [Fact]
    public void Classify_TreatsPacingAsRetryable()
    {
        var error = GeminiErrorReader.Classify(
            HttpStatusCode.TooManyRequests,
            retryAfterHeader: null,
            """
            { "error": { "code": 429, "status": "RESOURCE_EXHAUSTED",
              "message": "Too many requests, please slow down." } }
            """);

        error.ErrorClass.ShouldBe(ModelErrorClass.RateLimited);
        error.IsRetryable.ShouldBeTrue();
    }

    [Fact]
    public void Classify_TreatsASpentDailyQuotaAsFinal()
    {
        var error = GeminiErrorReader.Classify(
            HttpStatusCode.TooManyRequests,
            retryAfterHeader: null,
            """
            { "error": { "code": 429, "status": "RESOURCE_EXHAUSTED",
              "message": "You exceeded your current quota: requests per day." } }
            """);

        // Same status, opposite handling. Retrying a spent daily quota wastes
        // every remaining attempt on a ceiling that will not move until the
        // window resets.
        error.ErrorClass.ShouldBe(ModelErrorClass.QuotaExhausted);
        error.IsRetryable.ShouldBeFalse();
    }

    [Fact]
    public void Classify_PrefersTheProvidersOwnRetryGuidance()
    {
        var error = GeminiErrorReader.Classify(
            HttpStatusCode.TooManyRequests,
            retryAfterHeader: TimeSpan.FromSeconds(1),
            """
            { "error": { "code": 429, "message": "slow down", "details": [
              { "@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "17s" }
            ] } }
            """);

        // RetryInfo reflects the actual quota window rather than our model of
        // it, so it wins over both a guess and the coarser header.
        error.RetryAfter.ShouldBe(TimeSpan.FromSeconds(17));
    }

    [Fact]
    public void Classify_ReadsAFractionalRetryDelay()
    {
        var error = GeminiErrorReader.Classify(
            HttpStatusCode.TooManyRequests,
            retryAfterHeader: null,
            """
            { "error": { "code": 429, "message": "slow down", "details": [
              { "@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "0.5s" }
            ] } }
            """);

        error.RetryAfter.ShouldBe(TimeSpan.FromMilliseconds(500));
    }

    [Fact]
    public void Classify_FallsBackToTheRetryAfterHeader()
    {
        var error = GeminiErrorReader.Classify(
            HttpStatusCode.ServiceUnavailable,
            retryAfterHeader: TimeSpan.FromSeconds(3),
            "{}");

        error.ErrorClass.ShouldBe(ModelErrorClass.Upstream);
        error.RetryAfter.ShouldBe(TimeSpan.FromSeconds(3));
    }

    [Fact]
    public void Classify_SkipsDetailsItDoesNotRecognise()
    {
        var error = GeminiErrorReader.Classify(
            HttpStatusCode.TooManyRequests,
            retryAfterHeader: null,
            """
            { "error": { "code": 429, "message": "slow down", "details": [
              { "@type": "type.googleapis.com/google.rpc.Help", "links": [] },
              "a bare string",
              { "@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "4s" }
            ] } }
            """);

        // details[] is an open union, so anything unfamiliar is passed over
        // rather than treated as a parse failure.
        error.RetryAfter.ShouldBe(TimeSpan.FromSeconds(4));
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized, ModelErrorClass.Authentication)]
    [InlineData(HttpStatusCode.Forbidden, ModelErrorClass.Authentication)]
    [InlineData(HttpStatusCode.BadRequest, ModelErrorClass.InvalidRequest)]
    [InlineData(HttpStatusCode.NotFound, ModelErrorClass.InvalidRequest)]
    [InlineData(HttpStatusCode.UnprocessableEntity, ModelErrorClass.InvalidRequest)]
    [InlineData(HttpStatusCode.RequestTimeout, ModelErrorClass.Timeout)]
    [InlineData(HttpStatusCode.GatewayTimeout, ModelErrorClass.Timeout)]
    [InlineData(HttpStatusCode.InternalServerError, ModelErrorClass.Upstream)]
    [InlineData(HttpStatusCode.BadGateway, ModelErrorClass.Upstream)]
    public void Classify_MapsStatusCodesToHandling(
        HttpStatusCode status,
        ModelErrorClass expected)
    {
        GeminiErrorReader.Classify(status, null, "{}").ErrorClass.ShouldBe(expected);
    }

    [Fact]
    public void Classify_CarriesTheProvidersMessageThrough()
    {
        var error = GeminiErrorReader.Classify(
            HttpStatusCode.BadRequest,
            null,
            """
            { "error": { "code": 400, "message": "Function call is missing a thought_signature." } }
            """);

        // The one message worth reading in a log, so it must survive
        // classification rather than be replaced by a generic summary.
        error.Message.ShouldBe("Function call is missing a thought_signature.");
    }

    [Fact]
    public void Classify_DescribesTheStatusWhenTheBodyIsNotJson()
    {
        var error = GeminiErrorReader.Classify(
            HttpStatusCode.BadGateway,
            null,
            "<html><body>502 Bad Gateway</body></html>");

        // A gateway in front of the provider answers in HTML. The status code
        // alone still classifies it, and the message says what happened rather
        // than reporting a parse failure.
        error.ErrorClass.ShouldBe(ModelErrorClass.Upstream);
        error.Message.ShouldContain("502");
    }

    [Fact]
    public void Classify_DescribesTheStatusWhenTheBodyIsEmpty()
    {
        var error = GeminiErrorReader.Classify(HttpStatusCode.InternalServerError, null, "");

        error.ErrorClass.ShouldBe(ModelErrorClass.Upstream);
        error.Message.ShouldNotBeEmpty();
    }
}
