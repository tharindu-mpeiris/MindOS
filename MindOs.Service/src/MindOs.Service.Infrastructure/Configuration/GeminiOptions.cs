using System.ComponentModel.DataAnnotations;

namespace MindOs.Service.Infrastructure.Configuration;

/// <summary>Per-model request budget override.</summary>
public sealed class ModelRateLimitOptions
{
    /// <summary>Requests per minute; null keeps the published free-tier number.</summary>
    [Range(1, 10_000)]
    public int? RequestsPerMinute { get; init; }

    /// <summary>Requests per day; null keeps the published free-tier number.</summary>
    [Range(1, 10_000_000)]
    public int? RequestsPerDay { get; init; }
}

/// <summary>
/// How the service talks to the Gemini API.
/// </summary>
/// <remarks>
/// <para>
/// <see cref="ApiKey"/> is deliberately <em>not</em> required at boot. The
/// service does far more than talk to a model — sign-in, missions, notes and
/// the whole HUD work without it — so a missing key degrades those features
/// that need one rather than refusing to start. The same choice as for an
/// unconfigured sign-in provider: a clear failure at the one endpoint that
/// needs it beats a process that will not come up.
/// </para>
/// <para>
/// Everything else has a working default, so an empty <c>Gemini</c> section is
/// a valid configuration.
/// </para>
/// </remarks>
public sealed class GeminiOptions
{
    /// <summary>Configuration section name.</summary>
    public const string SectionName = "Gemini";

    /// <summary>API key. Supplied through configuration, never in source.</summary>
    public string ApiKey { get; init; } = string.Empty;

    /// <summary>Whether a model call can be attempted at all.</summary>
    public bool IsConfigured => !string.IsNullOrWhiteSpace(ApiKey);

    /// <summary>API root.</summary>
    [Required(AllowEmptyStrings = false)]
    public string BaseAddress { get; init; } = "https://generativelanguage.googleapis.com/";

    /// <summary>API version segment, as it appears in the request path.</summary>
    [Required(AllowEmptyStrings = false)]
    public string ApiVersion { get; init; } = "v1beta";

    /// <summary>
    /// Reasoning budget applied when a call does not specify one.
    /// </summary>
    /// <remarks>
    /// Zero, deliberately. Thinking tokens are billed as output and can
    /// multiply a one-line conversational reply several times over, which on a
    /// free tier is the difference between a working assistant and an exhausted
    /// quota. Raise it per call for genuinely hard reasoning, never here.
    /// </remarks>
    [Range(0, 32_768)]
    public int DefaultThinkingBudget { get; init; }

    /// <summary>Attempts per call, including the first.</summary>
    [Range(1, 10)]
    public int MaxAttempts { get; init; } = 3;

    /// <summary>
    /// Ceiling on texts per embedding request.
    /// </summary>
    /// <remarks>The API rejects larger payloads outright.</remarks>
    [Range(1, 100)]
    public int MaxEmbedBatchSize { get; init; } = 100;

    /// <summary>
    /// How long a single HTTP attempt may take.
    /// </summary>
    /// <remarks>
    /// Generous because it bounds a streaming response, which stays open for
    /// the length of the reply rather than the length of one round trip.
    /// </remarks>
    public TimeSpan RequestTimeout { get; init; } = TimeSpan.FromMinutes(2);

    /// <summary>
    /// Request budget overrides, keyed by model.
    /// </summary>
    /// <remarks>
    /// Get-only so configuration binding populates this instance rather than
    /// replacing it, which is also what keeps the property immutable.
    /// </remarks>
    public Dictionary<string, ModelRateLimitOptions> RateLimits { get; } =
        new(StringComparer.OrdinalIgnoreCase);
}
