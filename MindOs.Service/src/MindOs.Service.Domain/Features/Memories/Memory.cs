using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Memories;

/// <summary>
/// A durable fact, episode or procedure retained about the user.
/// </summary>
/// <remarks>
/// Ranking for retrieval combines three independent signals, which is why they
/// are separate columns rather than one score: <see cref="Importance"/> is how
/// much the memory matters, <see cref="Confidence"/> is how sure we are it is
/// true, and <see cref="DecayScore"/> is how fresh it is. Collapsing them would
/// make a stale certainty indistinguishable from a fresh guess.
/// </remarks>
public sealed class Memory : AggregateRoot<Guid>, IAuditableEntity
{
    /// <summary>Importance assigned when the caller does not specify one.</summary>
    public const double DefaultImportance = 0.5;

    /// <summary>Confidence assigned when the caller does not specify one.</summary>
    public const double DefaultConfidence = 0.8;

    private Memory(
        Guid id,
        Guid userId,
        string content,
        MemoryKind kind,
        double importance,
        double confidence,
        string? source,
        Guid? sourceTurnId)
        : base(id)
    {
        UserId = userId;
        Content = content;
        Kind = kind;
        Importance = importance;
        Confidence = confidence;
        Source = source;
        SourceTurnId = sourceTurnId;
        DecayScore = 1.0;
        Metadata = "{}";
    }

    /// <summary>For EF Core materialisation only.</summary>
    private Memory()
    {
        Content = string.Empty;
        Metadata = "{}";
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>What is remembered.</summary>
    public string Content { get; private set; }

    /// <summary>Which category of memory this is.</summary>
    public MemoryKind Kind { get; private set; }

    /// <summary>How much this memory matters, 0–1.</summary>
    public double Importance { get; private set; }

    /// <summary>How certain the memory is correct, 0–1.</summary>
    public double Confidence { get; private set; }

    /// <summary>
    /// Freshness, 0–1, recomputed as the memory ages and on each use.
    /// </summary>
    public double DecayScore { get; private set; }

    /// <summary>How many times the memory has been retrieved.</summary>
    public int AccessCount { get; private set; }

    /// <summary>Where it came from, as a free-text note.</summary>
    public string? Source { get; private set; }

    /// <summary>The agent turn that extracted it, if it came from one.</summary>
    public Guid? SourceTurnId { get; private set; }

    /// <summary>
    /// The memory that replaced this one, if it has been superseded.
    /// </summary>
    /// <remarks>
    /// Superseded memories are kept rather than deleted so a wrong correction
    /// can be traced, but they are excluded from retrieval.
    /// </remarks>
    public Guid? SupersededById { get; private set; }

    /// <summary>When it was last retrieved.</summary>
    public DateTimeOffset? LastUsedAt { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Whether the memory is eligible for retrieval.</summary>
    public bool IsActive => SupersededById is null;

    /// <summary>Records a memory.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="content">What is remembered.</param>
    /// <param name="kind">Which category.</param>
    /// <param name="importance">How much it matters, 0–1.</param>
    /// <param name="confidence">How certain it is, 0–1.</param>
    /// <param name="source">Free-text provenance.</param>
    /// <param name="sourceTurnId">Originating agent turn, if any.</param>
    /// <returns>The memory.</returns>
    public static Memory Create(
        Guid userId,
        string content,
        MemoryKind kind,
        double? importance,
        double? confidence,
        string? source,
        Guid? sourceTurnId) =>
        new(
            Guid.CreateVersion7(),
            userId,
            content,
            kind,
            Math.Clamp(importance ?? DefaultImportance, 0, 1),
            Math.Clamp(confidence ?? DefaultConfidence, 0, 1),
            source,
            sourceTurnId);

    /// <summary>
    /// Notes that the memory was retrieved, which refreshes its decay score.
    /// </summary>
    /// <remarks>
    /// Use is treated as evidence of relevance, so retrieval resets freshness
    /// to full. Without this, a memory the agent relies on every day would sink
    /// below one it has never used.
    /// </remarks>
    /// <param name="now">Current instant.</param>
    public void RecordAccess(DateTimeOffset now)
    {
        AccessCount++;
        LastUsedAt = now;
        DecayScore = 1.0;
    }

    /// <summary>
    /// Recomputes freshness from how long it has been since the memory was last
    /// used, or created if it never has been.
    /// </summary>
    /// <remarks>
    /// Exponential half-life rather than a linear slide: a memory should lose
    /// most of its freshness quickly and then persist at a low score, so an old
    /// but important fact stays retrievable instead of reaching zero and
    /// disappearing.
    /// </remarks>
    /// <param name="now">Current instant.</param>
    /// <param name="halfLife">Time over which freshness halves.</param>
    public void ApplyDecay(DateTimeOffset now, TimeSpan halfLife)
    {
        if (halfLife <= TimeSpan.Zero)
        {
            return;
        }

        var reference = LastUsedAt ?? CreatedAt;
        var elapsed = now - reference;

        if (elapsed <= TimeSpan.Zero)
        {
            DecayScore = 1.0;
            return;
        }

        var halfLives = elapsed.TotalSeconds / halfLife.TotalSeconds;
        DecayScore = Math.Clamp(Math.Pow(0.5, halfLives), 0, 1);
    }

    /// <summary>
    /// Combined retrieval weight, for ordering candidates.
    /// </summary>
    /// <param name="importanceWeight">Weight given to importance.</param>
    /// <param name="confidenceWeight">Weight given to confidence.</param>
    /// <param name="recencyWeight">Weight given to freshness.</param>
    /// <returns>The weight; higher ranks first.</returns>
    public double RetrievalWeight(
        double importanceWeight,
        double confidenceWeight,
        double recencyWeight) =>
        (Importance * importanceWeight)
        + (Confidence * confidenceWeight)
        + (DecayScore * recencyWeight);

    /// <summary>Revises the memory's content and certainty in place.</summary>
    /// <param name="content">The corrected content.</param>
    /// <param name="confidence">The revised certainty, or null to keep it.</param>
    public void Revise(string content, double? confidence)
    {
        if (!string.IsNullOrWhiteSpace(content))
        {
            Content = content;
        }

        if (confidence is not null)
        {
            Confidence = Math.Clamp(confidence.Value, 0, 1);
        }
    }

    /// <summary>Marks the memory as replaced by another.</summary>
    /// <param name="replacementId">The memory that replaces it.</param>
    public void SupersededBy(Guid replacementId) => SupersededById = replacementId;
}
