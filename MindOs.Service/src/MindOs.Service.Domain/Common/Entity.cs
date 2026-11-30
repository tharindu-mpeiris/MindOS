namespace MindOs.Service.Domain.Common;

/// <summary>
/// Base class for a domain entity: identity equality rather than structural
/// equality, so two instances loaded separately that share an id are the same
/// entity.
/// </summary>
/// <typeparam name="TId">The identifier type.</typeparam>
public abstract class Entity<TId> : IEquatable<Entity<TId>>
    where TId : notnull
{
    /// <summary>Initialises an entity.</summary>
    /// <param name="id">The identifier.</param>
    protected Entity(TId id) => Id = id;

    /// <summary>
    /// Parameterless constructor for EF Core materialisation only.
    /// </summary>
    /// <remarks>
    /// EF Core needs to construct an instance before it can set properties.
    /// <see cref="Id"/> is assigned by the provider immediately afterwards,
    /// which is why the null-forgiving default is safe here and nowhere else.
    /// </remarks>
    protected Entity() => Id = default!;

    /// <summary>The identifier.</summary>
    public TId Id { get; protected init; }

    /// <inheritdoc />
    public bool Equals(Entity<TId>? other) =>
        other is not null && other.GetType() == GetType() && other.Id.Equals(Id);

    /// <inheritdoc />
    public override bool Equals(object? obj) => obj is Entity<TId> entity && Equals(entity);

    /// <inheritdoc />
    public override int GetHashCode() => HashCode.Combine(GetType(), Id);

    /// <summary>Compares two entities by identity.</summary>
    /// <param name="left">Left operand.</param>
    /// <param name="right">Right operand.</param>
    /// <returns><see langword="true"/> when both are the same entity.</returns>
    public static bool operator ==(Entity<TId>? left, Entity<TId>? right) =>
        left is null ? right is null : left.Equals(right);

    /// <summary>Compares two entities by identity.</summary>
    /// <param name="left">Left operand.</param>
    /// <param name="right">Right operand.</param>
    /// <returns><see langword="true"/> when they are different entities.</returns>
    public static bool operator !=(Entity<TId>? left, Entity<TId>? right) => !(left == right);
}
