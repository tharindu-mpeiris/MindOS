namespace MindOs.Service.Infrastructure.Ai;

/// <summary>A model's request allowance.</summary>
/// <param name="RequestsPerMinute">Minute ceiling.</param>
/// <param name="RequestsPerDay">Daily ceiling.</param>
public readonly record struct ModelBudget(int RequestsPerMinute, int RequestsPerDay);

/// <summary>
/// Free-tier request budgets, per model.
/// </summary>
/// <remarks>
/// Deliberately a little below the published ceilings. The quota is enforced
/// server-side across every process sharing the key, and discovering it as a
/// 429 mid-utterance is far worse than briefly queueing: the turn stalls, the
/// user hears silence, and the retry burns another request against the same
/// exhausted window.
/// </remarks>
internal static class ModelBudgets
{
    /// <summary>Conservative fallback for a model with no published numbers.</summary>
    private static readonly ModelBudget Unknown = new(5, 100);

    private static readonly Dictionary<string, ModelBudget> Published = new(StringComparer.OrdinalIgnoreCase)
    {
        ["gemini-3.5-flash"] = new(8, 200),
        ["gemini-3.5-flash-lite"] = new(12, 800),
        ["gemini-3.5-pro"] = new(4, 80),
        ["gemini-embedding-001"] = new(90, 900),
    };

    /// <summary>The budget for a model.</summary>
    /// <param name="model">The model identifier.</param>
    /// <returns>Its budget, or the conservative fallback.</returns>
    public static ModelBudget For(string model) =>
        Published.TryGetValue(model, out var budget) ? budget : Unknown;
}
