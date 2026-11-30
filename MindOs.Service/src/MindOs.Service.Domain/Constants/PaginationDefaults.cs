namespace MindOs.Service.Domain.Constants;

/// <summary>Bounds applied to every paginated query.</summary>
public static class PaginationDefaults
{
    /// <summary>Page size used when the caller does not specify one.</summary>
    public const int DefaultLimit = 20;

    /// <summary>
    /// Largest page size a caller may request.
    /// </summary>
    /// <remarks>
    /// Enforced by clamping rather than by rejecting the request, so a client
    /// asking for more gets a valid page instead of an error — while the
    /// database never sees an unbounded read.
    /// </remarks>
    public const int MaxLimit = 100;
}
