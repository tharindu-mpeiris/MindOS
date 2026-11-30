using System.Security.Claims;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Infrastructure.Authentication;

namespace MindOs.Service.Api.Authentication;

/// <summary>
/// Resolves the current user from the validated access token on the request.
/// </summary>
/// <remarks>
/// Lives in the API layer because it reads <see cref="HttpContext"/>. The
/// application layer sees only <see cref="ICurrentUser"/>, which is what keeps
/// handlers testable without a web host.
/// </remarks>
internal sealed class HttpContextCurrentUser : ICurrentUser
{
    private readonly IHttpContextAccessor _accessor;

    /// <summary>Initialises the accessor.</summary>
    /// <param name="accessor">Supplies the request's context.</param>
    public HttpContextCurrentUser(IHttpContextAccessor accessor) => _accessor = accessor;

    /// <inheritdoc />
    public Guid? UserId =>
        Guid.TryParse(FindClaim(MindOsClaimTypes.Subject), out var id) ? id : null;

    /// <inheritdoc />
    public string? Email => FindClaim(MindOsClaimTypes.Email);

    /// <inheritdoc />
    public bool IsAuthenticated =>
        _accessor.HttpContext?.User.Identity?.IsAuthenticated ?? false;

    /// <summary>
    /// The session the access token was issued for, or <see langword="null"/>
    /// on an anonymous request.
    /// </summary>
    public Guid? SessionId =>
        Guid.TryParse(FindClaim(MindOsClaimTypes.SessionId), out var id) ? id : null;

    /// <inheritdoc />
    public Guid RequireUserId() =>
        UserId ?? throw new InvalidOperationException(
            "The request is anonymous. An endpoint that reads the current user must require authorisation.");

    private string? FindClaim(string claimType)
    {
        var principal = _accessor.HttpContext?.User;

        if (principal is null)
        {
            return null;
        }

        // The JWT handler may remap short claim names to their URI forms, so
        // both spellings are tried rather than relying on the mapping being
        // switched off.
        return principal.FindFirstValue(claimType)
               ?? claimType switch
               {
                   MindOsClaimTypes.Subject => principal.FindFirstValue(ClaimTypes.NameIdentifier),
                   MindOsClaimTypes.Email => principal.FindFirstValue(ClaimTypes.Email),
                   MindOsClaimTypes.Role => principal.FindFirstValue(ClaimTypes.Role),
                   _ => null,
               };
    }
}
