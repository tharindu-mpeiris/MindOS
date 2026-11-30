using System.Security.Claims;

namespace MindOs.Service.Infrastructure.Authentication;

/// <summary>
/// Reads MindOS claims off a principal.
/// </summary>
/// <remarks>
/// <para>
/// Shared by the HTTP current-user accessor and the SignalR hubs. The hubs
/// cannot use the accessor — <c>IHttpContextAccessor.HttpContext</c> is not
/// reliably available inside a hub method, because the invocation arrives over
/// an open socket rather than on a request — so both read the principal through
/// this instead of each parsing claims its own way.
/// </para>
/// <para>
/// Uses <see cref="ClaimsPrincipal.FindFirst(string)"/> rather than ASP.NET
/// Core's <c>FindFirstValue</c> extension, so this assembly stays free of a
/// framework reference. The name avoids <c>ClaimsPrincipalExtensions</c>, which
/// ASP.NET Core also defines and which would be ambiguous wherever both
/// namespaces are in scope.
/// </para>
/// </remarks>
public static class MindOsPrincipalExtensions
{
    /// <summary>The user's id, or <see langword="null"/> when anonymous.</summary>
    /// <param name="principal">The principal.</param>
    /// <returns>The user id.</returns>
    public static Guid? GetUserId(this ClaimsPrincipal? principal)
    {
        var raw = principal?.FindFirst(MindOsClaimTypes.Subject)?.Value
                  ?? principal?.FindFirst(ClaimTypes.NameIdentifier)?.Value;

        return Guid.TryParse(raw, out var id) ? id : null;
    }

    /// <summary>The session the token was issued for.</summary>
    /// <param name="principal">The principal.</param>
    /// <returns>The session id.</returns>
    public static Guid? GetSessionId(this ClaimsPrincipal? principal) =>
        Guid.TryParse(principal?.FindFirst(MindOsClaimTypes.SessionId)?.Value, out var id)
            ? id
            : null;
}
