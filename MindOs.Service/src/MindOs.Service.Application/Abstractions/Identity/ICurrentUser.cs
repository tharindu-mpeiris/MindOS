namespace MindOs.Service.Application.Abstractions.Identity;

/// <summary>
/// The authenticated principal for the request in flight.
/// </summary>
/// <remarks>
/// Replaces the legacy single-user shortcut, where <c>@CurrentUser()</c>
/// returned one process-wide cached user and every row was attributed to it.
/// Every query that reads user-owned data must filter on
/// <see cref="UserId"/>; the aggregates all carry a user foreign key precisely
/// so that filter is always available.
/// </remarks>
public interface ICurrentUser
{
    /// <summary>
    /// The authenticated user's id, or <see langword="null"/> on an anonymous
    /// request such as the login endpoints.
    /// </summary>
    Guid? UserId { get; }

    /// <summary>The authenticated user's email, when present on the token.</summary>
    string? Email { get; }

    /// <summary>Whether the request carries a valid identity.</summary>
    bool IsAuthenticated { get; }

    /// <summary>
    /// The user's id, for code paths that are only reachable behind
    /// authorisation.
    /// </summary>
    /// <returns>The user id.</returns>
    /// <exception cref="InvalidOperationException">
    /// The request is anonymous. Reaching this on an unauthenticated request
    /// means an endpoint is missing its authorisation requirement, which should
    /// fail loudly rather than fall back to a default user.
    /// </exception>
    Guid RequireUserId();
}
