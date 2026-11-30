using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Missions;

/// <summary>
/// A candidate step in the mission's solution-path search space.
/// </summary>
public sealed class MissionPathNode : Entity<Guid>
{
    private MissionPathNode(
        Guid id,
        Guid missionId,
        string label,
        MissionPathPoint position,
        double score,
        DateTimeOffset createdAt)
        : base(id)
    {
        MissionId = missionId;
        Label = label;
        Position = position;
        Score = score;
        Relevance = PathRelevance.Exploring;
        CreatedAt = createdAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private MissionPathNode()
    {
        Label = string.Empty;
        Position = MissionPathPoint.Origin;
    }

    /// <summary>The mission this node belongs to.</summary>
    public Guid MissionId { get; private set; }

    /// <summary>Short description of the step.</summary>
    public string Label { get; private set; }

    /// <summary>How the node is currently classified.</summary>
    public PathRelevance Relevance { get; private set; }

    /// <summary>Normalised layout position the canvas animates around.</summary>
    public MissionPathPoint Position { get; private set; }

    /// <summary>Ranking score, higher is better.</summary>
    public double Score { get; private set; }

    /// <summary>When the node was added.</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Creates an exploring node.</summary>
    /// <param name="missionId">Owning mission.</param>
    /// <param name="label">Short description.</param>
    /// <param name="position">Normalised layout position.</param>
    /// <param name="score">Ranking score.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The node.</returns>
    internal static MissionPathNode Create(
        Guid missionId,
        string label,
        MissionPathPoint position,
        double score,
        DateTimeOffset now) =>
        new(Guid.CreateVersion7(), missionId, label, position, score, now);

    /// <summary>Reclassifies the node.</summary>
    /// <param name="relevance">The new classification.</param>
    /// <param name="score">The new ranking score.</param>
    internal void Reclassify(PathRelevance relevance, double score)
    {
        Relevance = relevance;
        Score = score;
    }
}

/// <summary>
/// A directed link between two <see cref="MissionPathNode"/> instances.
/// </summary>
public sealed class MissionPathEdge : Entity<Guid>
{
    private MissionPathEdge(Guid id, Guid missionId, Guid sourceId, Guid targetId)
        : base(id)
    {
        MissionId = missionId;
        SourceId = sourceId;
        TargetId = targetId;
        Relevance = PathRelevance.Exploring;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private MissionPathEdge()
    {
    }

    /// <summary>The mission this edge belongs to.</summary>
    public Guid MissionId { get; private set; }

    /// <summary>The node the edge leaves.</summary>
    public Guid SourceId { get; private set; }

    /// <summary>The node the edge enters.</summary>
    public Guid TargetId { get; private set; }

    /// <summary>How the edge is currently classified.</summary>
    public PathRelevance Relevance { get; private set; }

    /// <summary>Creates an exploring edge.</summary>
    /// <param name="missionId">Owning mission.</param>
    /// <param name="sourceId">Source node.</param>
    /// <param name="targetId">Target node.</param>
    /// <returns>The edge.</returns>
    internal static MissionPathEdge Create(Guid missionId, Guid sourceId, Guid targetId) =>
        new(Guid.CreateVersion7(), missionId, sourceId, targetId);

    /// <summary>Reclassifies the edge.</summary>
    /// <param name="relevance">The new classification.</param>
    internal void Reclassify(PathRelevance relevance) => Relevance = relevance;
}

/// <summary>
/// A normalised position on the solution-path canvas.
/// </summary>
/// <remarks>
/// Both components are 0–1 layout hints rather than pixels, so the canvas can
/// resize without the server knowing anything about its dimensions.
/// </remarks>
/// <param name="X">Horizontal position, 0–1.</param>
/// <param name="Y">Vertical position, 0–1.</param>
public readonly record struct MissionPathPoint(double X, double Y)
{
    /// <summary>The top-left corner.</summary>
    public static MissionPathPoint Origin => new(0, 0);

    /// <summary>
    /// Creates a point, clamping both components into range.
    /// </summary>
    /// <param name="x">Horizontal position.</param>
    /// <param name="y">Vertical position.</param>
    /// <returns>The clamped point.</returns>
    public static MissionPathPoint Clamped(double x, double y) =>
        new(Math.Clamp(x, 0, 1), Math.Clamp(y, 0, 1));
}
