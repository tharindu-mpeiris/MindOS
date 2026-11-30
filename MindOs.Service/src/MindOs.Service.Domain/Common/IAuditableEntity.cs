namespace MindOs.Service.Domain.Common;

/// <summary>
/// Marks an entity whose <c>created_at</c> / <c>updated_at</c> columns are
/// maintained for it.
/// </summary>
/// <remarks>
/// Implementations never set these themselves — an EF Core SaveChanges
/// interceptor stamps them from a single clock. That is what makes the
/// timestamps comparable across rows written by different slices, and it
/// reproduces Prisma's <c>@default(now())</c> / <c>@updatedAt</c> behaviour
/// that the legacy schema relied on.
/// </remarks>
public interface IAuditableEntity
{
    /// <summary>When the row was first written, in UTC.</summary>
    DateTimeOffset CreatedAt { get; set; }

    /// <summary>When the row was last written, in UTC.</summary>
    DateTimeOffset UpdatedAt { get; set; }
}
