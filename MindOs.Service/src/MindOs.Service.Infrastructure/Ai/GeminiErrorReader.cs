using System.Globalization;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace MindOs.Service.Infrastructure.Ai;

/// <summary>
/// Turns a failed HTTP response into a classified <see cref="GeminiException"/>.
/// </summary>
/// <remarks>
/// Reads the error body defensively. The provider's envelope is stable enough to
/// rely on for the status code, but <c>details[]</c> is an open union of
/// protobuf <c>Any</c> values, so anything unrecognised is skipped rather than
/// treated as a parse failure.
/// </remarks>
internal static partial class GeminiErrorReader
{
    /// <summary>Matches a protobuf duration, as <c>RetryInfo</c> carries it.</summary>
    [GeneratedRegex(@"^(\d+(?:\.\d+)?)s$", RegexOptions.CultureInvariant)]
    private static partial Regex DurationPattern { get; }

    /// <summary>Distinguishes a spent daily quota from mere pacing.</summary>
    [GeneratedRegex(
        "quota|daily limit|per day",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex QuotaPattern { get; }

    /// <summary>
    /// Classifies a non-success response.
    /// </summary>
    /// <param name="status">The response status.</param>
    /// <param name="retryAfterHeader">The <c>Retry-After</c> header, if present.</param>
    /// <param name="body">The response body; may be empty or not JSON.</param>
    /// <returns>The classified failure.</returns>
    public static GeminiException Classify(
        HttpStatusCode status,
        TimeSpan? retryAfterHeader,
        string body)
    {
        var (message, retryAfterDetail) = ReadEnvelope(body);
        var retryAfter = retryAfterDetail ?? retryAfterHeader;
        var described = string.IsNullOrWhiteSpace(message)
            ? $"The model provider returned {(int)status} {status}."
            : message;

        var errorClass = status switch
        {
            // RESOURCE_EXHAUSTED covers both "too fast" and "out of daily
            // quota". Only the latter is worth giving up on, and the message is
            // the only reliable way to tell them apart.
            HttpStatusCode.TooManyRequests => QuotaPattern.IsMatch(described)
                ? ModelErrorClass.QuotaExhausted
                : ModelErrorClass.RateLimited,
            HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => ModelErrorClass.Authentication,
            HttpStatusCode.BadRequest
                or HttpStatusCode.NotFound
                or HttpStatusCode.UnprocessableEntity => ModelErrorClass.InvalidRequest,
            HttpStatusCode.RequestTimeout or HttpStatusCode.GatewayTimeout => ModelErrorClass.Timeout,
            _ when (int)status >= 500 => ModelErrorClass.Upstream,
            _ => ModelErrorClass.Unknown,
        };

        return new GeminiException(described, errorClass, retryAfter);
    }

    private static (string Message, TimeSpan? RetryAfter) ReadEnvelope(string body)
    {
        if (string.IsNullOrWhiteSpace(body))
        {
            return (string.Empty, null);
        }

        try
        {
            using var document = JsonDocument.Parse(body);

            if (!document.RootElement.TryGetProperty("error", out var error)
                || error.ValueKind is not JsonValueKind.Object)
            {
                return (string.Empty, null);
            }

            var message = error.TryGetProperty("message", out var text)
                && text.ValueKind is JsonValueKind.String
                    ? text.GetString() ?? string.Empty
                    : string.Empty;

            return (message, ReadRetryDelay(error));
        }
        catch (JsonException)
        {
            // Not every failure body is JSON — a gateway can return HTML. The
            // status code alone still classifies it.
            return (string.Empty, null);
        }
    }

    /// <summary>
    /// Reads the provider's own retry guidance.
    /// </summary>
    /// <remarks>
    /// Honouring <c>RetryInfo</c> is strictly better than guessing a backoff,
    /// because it reflects the actual quota window rather than our model of it.
    /// </remarks>
    private static TimeSpan? ReadRetryDelay(JsonElement error)
    {
        if (!error.TryGetProperty("details", out var details)
            || details.ValueKind is not JsonValueKind.Array)
        {
            return null;
        }

        foreach (var detail in details.EnumerateArray())
        {
            if (detail.ValueKind is not JsonValueKind.Object
                || !detail.TryGetProperty("@type", out var type)
                || type.ValueKind is not JsonValueKind.String
                || type.GetString()?.Contains("RetryInfo", StringComparison.Ordinal) is not true
                || !detail.TryGetProperty("retryDelay", out var delay)
                || delay.ValueKind is not JsonValueKind.String)
            {
                continue;
            }

            var match = DurationPattern.Match(delay.GetString() ?? string.Empty);

            if (match.Success
                && double.TryParse(
                    match.Groups[1].ValueSpan,
                    CultureInfo.InvariantCulture,
                    out var seconds))
            {
                return TimeSpan.FromSeconds(seconds);
            }
        }

        return null;
    }
}
