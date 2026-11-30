using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Graph;

/// <summary>
/// A concept in the user's knowledge graph.
/// </summary>
public sealed class GraphNode : AggregateRoot<Guid>, IAuditableEntity
{
    /// <summary>Node type used when the caller does not classify it.</summary>
    public const string DefaultType = "concept";

    private GraphNode(Guid id, Guid userId, string label, string type)
        : base(id)
    {
        UserId = userId;
        Label = label;
        Type = type;
        Data = "{}";
    }

    /// <summary>For EF Core materialisation only.</summary>
    private GraphNode()
    {
        Label = string.Empty;
        Type = DefaultType;
        Data = "{}";
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Display name.</summary>
    public string Label { get; private set; }

    /// <summary>
    /// Free-text classification, such as <c>concept</c>, <c>person</c> or
    /// <c>project</c>.
    /// </summary>
    /// <remarks>
    /// Deliberately not an enum. The graph is generated from the user's own
    /// content, so the set of useful types is open-ended and a closed enum
    /// would force every new one through a migration.
    /// </remarks>
    public string Type { get; private set; }

    /// <summary>Free-form attributes, stored as JSONB.</summary>
    public string Data { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Creates a node.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="label">Display name.</param>
    /// <param name="type">Classification, or null for <see cref="DefaultType"/>.</param>
    /// <returns>The node.</returns>
    public static GraphNode Create(Guid userId, string label, string? type) =>
        new(
            Guid.CreateVersion7(),
            userId,
            label.Trim(),
            string.IsNullOrWhiteSpace(type) ? DefaultType : type.Trim());

    /// <summary>Renames or reclassifies the node.</summary>
    /// <param name="label">New label, or null to leave unchanged.</param>
    /// <param name="type">New type, or null to leave unchanged.</param>
    /// <param name="data">New attribute document, or null to leave unchanged.</param>
    public void Update(string? label, string? type, string? data)
    {
        if (!string.IsNullOrWhiteSpace(label))
        {
            Label = label.Trim();
        }

        if (!string.IsNullOrWhiteSpace(type))
        {
            Type = type.Trim();
        }

        if (!string.IsNullOrWhiteSpace(data))
        {
            Data = data;
        }
    }
}
