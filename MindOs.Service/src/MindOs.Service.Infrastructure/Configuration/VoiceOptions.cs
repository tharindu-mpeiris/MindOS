using System.ComponentModel.DataAnnotations;

namespace MindOs.Service.Infrastructure.Configuration;

/// <summary>
/// How the service reaches the LiveKit realtime transport.
/// </summary>
/// <remarks>
/// Like <see cref="GeminiOptions.ApiKey"/>, the credentials are deliberately
/// not required at boot. Voice is one feature among many; an unconfigured
/// transport hides the microphone in the client rather than stopping the
/// whole service from starting.
/// </remarks>
public sealed class VoiceOptions
{
    /// <summary>Configuration section name.</summary>
    public const string SectionName = "Voice";

    /// <summary>WebSocket URL the browser connects to, such as <c>wss://example.livekit.cloud</c>.</summary>
    public string Url { get; init; } = string.Empty;

    /// <summary>API key; becomes the token issuer.</summary>
    public string ApiKey { get; init; } = string.Empty;

    /// <summary>API secret the join token is signed with. Never sent to a client.</summary>
    public string ApiSecret { get; init; } = string.Empty;

    /// <summary>
    /// Name the voice worker registers under.
    /// </summary>
    /// <remarks>Must equal <c>agent_name</c> in the worker, which joins only rooms it is dispatched to.</remarks>
    [Required(AllowEmptyStrings = false)]
    public string AgentName { get; init; } = "mindos";

    /// <summary>
    /// How long a join token admits a join.
    /// </summary>
    /// <remarks>
    /// Short, because it is only needed for the connect itself — a participant
    /// already in the room stays connected after the token expires.
    /// </remarks>
    [Range(typeof(TimeSpan), "00:01:00", "01:00:00")]
    public TimeSpan TokenLifetime { get; init; } = TimeSpan.FromMinutes(10);

    /// <summary>
    /// How many sessions one user may start per <see cref="SessionStartWindow"/>.
    /// </summary>
    /// <remarks>
    /// Every start dispatches an agent that bills speech recognition, synthesis
    /// and model minutes, so an unbounded start endpoint is an unbounded bill.
    /// Ten per window is far above any human pattern (start, end, start again)
    /// and far below what a script would need to run up cost.
    /// </remarks>
    [Range(1, 1000)]
    public int SessionStartLimit { get; init; } = 10;

    /// <summary>The window <see cref="SessionStartLimit"/> applies to.</summary>
    [Range(typeof(TimeSpan), "00:00:10", "1.00:00:00")]
    public TimeSpan SessionStartWindow { get; init; } = TimeSpan.FromMinutes(10);

    /// <summary>
    /// Shared secret the voice worker presents on the internal endpoints.
    /// </summary>
    /// <remarks>
    /// Empty disables those endpoints entirely: they answer 404 rather than
    /// accept an unauthenticated caller. Never sent to a browser.
    /// </remarks>
    public string InternalToken { get; init; } = string.Empty;

    /// <summary>
    /// How long a session may sit in <c>Connecting</c> before it is treated as
    /// never joined.
    /// </summary>
    /// <remarks>
    /// The browser waits fifteen seconds for the agent; anything still
    /// connecting long after that was abandoned mid-start.
    /// </remarks>
    [Range(typeof(TimeSpan), "00:01:00", "01:00:00")]
    public TimeSpan ConnectTimeout { get; init; } = TimeSpan.FromMinutes(5);

    /// <summary>
    /// The longest a session may stay open before it is closed as abandoned.
    /// </summary>
    /// <remarks>
    /// Comfortably above the worker's own maximum, so a real conversation is
    /// never closed under the user; anything older lost its end report.
    /// </remarks>
    [Range(typeof(TimeSpan), "00:10:00", "1.00:00:00")]
    public TimeSpan MaxSessionDuration { get; init; } = TimeSpan.FromHours(2);

    /// <summary>How often abandoned sessions are swept.</summary>
    [Range(typeof(TimeSpan), "00:00:30", "01:00:00")]
    public TimeSpan SweepInterval { get; init; } = TimeSpan.FromMinutes(5);

    /// <summary>Whether the worker's internal endpoints accept calls.</summary>
    public bool AcceptsWorkerReports => !string.IsNullOrWhiteSpace(InternalToken);

    /// <summary>Whether a grant can be issued at all.</summary>
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(Url)
        && !string.IsNullOrWhiteSpace(ApiKey)
        && !string.IsNullOrWhiteSpace(ApiSecret);
}
