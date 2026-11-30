namespace MindOs.Service.Domain.Features.Agents;

/// <summary>
/// What one turn consumed, and what it cost.
/// </summary>
/// <param name="InputTokens">Tokens sent to the model.</param>
/// <param name="OutputTokens">Tokens the model produced.</param>
/// <param name="CachedTokens">
/// Input tokens served from the provider's prompt cache. Billed at a lower rate,
/// so they are counted separately rather than folded into
/// <paramref name="InputTokens"/>.
/// </param>
/// <param name="CostUsd">
/// Spend in US dollars. <see cref="decimal"/> because a turn costs a fraction
/// of a cent and these are summed over thousands of turns.
/// </param>
public readonly record struct TurnUsage(
    int InputTokens,
    int OutputTokens,
    int CachedTokens,
    decimal CostUsd)
{
    /// <summary>Nothing consumed.</summary>
    public static TurnUsage None => new(0, 0, 0, 0m);

    /// <summary>Total tokens, cached input included.</summary>
    public int TotalTokens => InputTokens + OutputTokens;
}
