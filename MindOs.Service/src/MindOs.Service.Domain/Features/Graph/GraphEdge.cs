using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Graph;

/// <summary>
/// A weighted relation between two <see cref="GraphNode"/> instances.
/// </summary>
public sealed class GraphEdge : AggregateRoot<Guid>
{
    /// <summary>Relation used when the caller does not name one.</summary>
    public const string DefaultRelation = "related_to";

    private GraphEdge(
        Guid id,
        Guid userId,
        Guid sourceId,
        Guid targetId,
        string relation,
        double weight,
        DateTimeOffset createdAt)
        : base(id)
    {
        UserId = userId;
        SourceId = sourceId;
        TargetId = targetId;
        Relation = relation;
        Weight = weight;
        CreatedAt = createdAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private GraphEdge() => Relation = DefaultRelation;

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>The node the relation starts from.</summary>
    public Guid SourceId { get; private set; }

    /// <summary>The node the relation points to.</summary>
    public Guid TargetId { get; private set; }

    /// <summary>What the relation means, as free text.</summary>
    public string Relation { get; private set; }

    /// <summary>How strong the relation is; higher draws heavier.</summary>
    public double Weight { get; private set; }

    /// <summary>When the edge was created.</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Creates an edge.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="sourceId">Source node.</param>
    /// <param name="targetId">Target node.</param>
    /// <param name="relation">Relation name, or null for <see cref="DefaultRelation"/>.</param>
    /// <param name="weight">Strength, or null for 1.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The edge, or a validation failure.</returns>
    public static Result<GraphEdge> Create(
        Guid userId,
        Guid sourceId,
        Guid targetId,
        string? relation,
        double? weight,
        DateTimeOffset now)
    {
        // A node related to itself adds no information to the graph but does
        // add a self-loop the force layout cannot resolve.
        if (sourceId == targetId)
        {
            return Result.Failure<GraphEdge>(
                DomainError.Validation("graph.self_edge", "A node cannot be related to itself."));
        }

        return Result.Success(new GraphEdge(
            Guid.CreateVersion7(),
            userId,
            sourceId,
            targetId,
            string.IsNullOrWhiteSpace(relation) ? DefaultRelation : relation.Trim(),
            weight ?? 1.0,
            now));
    }

    /// <summary>Changes how strong the relation is.</summary>
    /// <param name="weight">The new strength.</param>
    public void Reweight(double weight) => Weight = weight;
}
