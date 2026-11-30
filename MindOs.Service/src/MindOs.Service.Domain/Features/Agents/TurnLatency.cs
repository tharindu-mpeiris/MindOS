namespace MindOs.Service.Domain.Features.Agents;

/// <summary>
/// The latency breakdown for one turn, in milliseconds.
/// </summary>
/// <remarks>
/// Grouped into a value object rather than left as seven loose columns on
/// <see cref="AgentTurn"/>, so a method that reports latency takes one
/// parameter and the turn entity does not read as a flat bag of metrics. Mapped
/// as a complex type, so the columns are unchanged.
/// </remarks>
/// <param name="TimeToFirstTokenMs">
/// Until the model's first token. The number that decides whether a reply feels
/// immediate.
/// </param>
/// <param name="FirstAudioMs">
/// Until the first audio frame reaches the user. The voice equivalent, and
/// larger than time-to-first-token by the speech synthesis lead-in.
/// </param>
/// <param name="TotalMs">Whole turn, start to finish.</param>
/// <param name="ContextMs">Spent assembling the prompt context.</param>
/// <param name="SpeechToTextMs">Spent transcribing the user's speech.</param>
/// <param name="TextToSpeechTtfbMs">Until the speech synthesiser's first byte.</param>
/// <param name="InterruptedAtMs">
/// How far into the turn the user cut in, when they did.
/// </param>
public readonly record struct TurnLatency(
    int? TimeToFirstTokenMs,
    int? FirstAudioMs,
    int? TotalMs,
    int? ContextMs,
    int? SpeechToTextMs,
    int? TextToSpeechTtfbMs,
    int? InterruptedAtMs)
{
    /// <summary>Nothing measured yet.</summary>
    public static TurnLatency Empty => new(null, null, null, null, null, null, null);
}
