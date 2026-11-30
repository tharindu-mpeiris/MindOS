using System.Text.Json;
using System.Text.RegularExpressions;

namespace MindOs.Service.Application.Abstractions.Ai;

/// <summary>
/// Reads JSON out of a model reply.
/// </summary>
/// <remarks>
/// Structured output makes a malformed reply rare, but not impossible, and the
/// consequences are asymmetric: a single unreadable extraction should drop one
/// memory, not fail the job that was extracting a hundred. So every reader here
/// returns null on failure rather than throwing, and the caller decides whether
/// that is fatal.
/// </remarks>
public static partial class ModelJson
{
    private static readonly JsonSerializerOptions ReadOptions = new(JsonSerializerDefaults.Web);

    /// <summary>Matches a fenced code block, with or without a language tag.</summary>
    [GeneratedRegex(
        @"```(?:json)?\s*(.*?)```",
        RegexOptions.Singleline | RegexOptions.CultureInvariant)]
    private static partial Regex FencedBlock { get; }

    /// <summary>
    /// Parses a model reply that should be JSON but may not be only JSON.
    /// </summary>
    /// <remarks>
    /// Tries the whole reply, then a fenced block, then the span between the
    /// first opening and last closing bracket. The candidates are ordered from
    /// most to least trusting, so a clean reply costs one parse and a chatty one
    /// still succeeds.
    /// </remarks>
    /// <typeparam name="TValue">The shape to read.</typeparam>
    /// <param name="raw">The reply text.</param>
    /// <returns>The value, or null if nothing in the reply parsed.</returns>
    public static TValue? ParseLoose<TValue>(string? raw)
        where TValue : class
    {
        foreach (var candidate in Candidates(raw))
        {
            try
            {
                var value = JsonSerializer.Deserialize<TValue>(candidate, ReadOptions);

                if (value is not null)
                {
                    return value;
                }
            }
            catch (JsonException)
            {
                // Try the next, less trusting, candidate.
            }
        }

        return null;
    }

    private static IEnumerable<string> Candidates(string? raw)
    {
        var trimmed = raw?.Trim();

        if (string.IsNullOrEmpty(trimmed))
        {
            yield break;
        }

        yield return trimmed;

        var fenced = FencedBlock.Match(trimmed);

        if (fenced.Success)
        {
            yield return fenced.Groups[1].Value.Trim();
        }

        var start = trimmed.AsSpan().IndexOfAny('{', '[');
        var end = Math.Max(trimmed.LastIndexOf('}'), trimmed.LastIndexOf(']'));

        if (start >= 0 && end > start)
        {
            yield return trimmed[start..(end + 1)];
        }
    }
}
