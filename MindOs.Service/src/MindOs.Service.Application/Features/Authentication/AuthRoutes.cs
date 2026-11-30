using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication;

/// <summary>
/// The authentication route paths.
/// </summary>
/// <remarks>
/// Defined once and used by both the endpoint registrations and the sign-in
/// options the client is handed, so a renamed route cannot leave the login page
/// pointing at a path that no longer exists.
/// </remarks>
public static class AuthRoutes
{
    /// <summary>Prefix every authentication route sits under.</summary>
    public const string Base = "/api/auth";

    /// <summary>Which providers the login page should offer.</summary>
    public const string Providers = Base + "/providers";

    /// <summary>Exchanges a refresh token for a new access token.</summary>
    public const string Refresh = Base + "/refresh";

    /// <summary>Ends the current session.</summary>
    public const string SignOut = Base + "/signout";

    /// <summary>Returns the signed-in user.</summary>
    public const string Me = Base + "/me";

    /// <summary>Records activity, deferring the idle timeout.</summary>
    public const string Heartbeat = Base + "/heartbeat";

    /// <summary>Route template for starting a provider sign-in.</summary>
    public const string ChallengeTemplate = Base + "/signin/{provider}";

    /// <summary>Route template a provider redirects back to.</summary>
    public const string CallbackTemplate = Base + "/callback/{provider}";

    /// <summary>Where the browser is sent to start a provider sign-in.</summary>
    /// <param name="provider">The provider.</param>
    /// <returns>The path.</returns>
    public static string ChallengePath(AuthProvider provider) =>
        $"{Base}/signin/{Slug(provider)}";

    /// <summary>Where a provider redirects back to.</summary>
    /// <param name="provider">The provider.</param>
    /// <returns>The path.</returns>
    public static string CallbackPath(AuthProvider provider) =>
        $"{Base}/callback/{Slug(provider)}";

    /// <summary>
    /// The lower-case URL segment for a provider.
    /// </summary>
    /// <remarks>
    /// Derived from the wire name rather than written out, so adding a provider
    /// cannot leave its slug behind.
    /// </remarks>
    /// <param name="provider">The provider.</param>
    /// <returns>The slug.</returns>
    public static string Slug(AuthProvider provider) =>
        EnumWireFormat.ToWire(provider).ToLowerInvariant();

    /// <summary>Parses a provider from its URL segment.</summary>
    /// <param name="slug">The segment.</param>
    /// <param name="provider">The parsed provider on success.</param>
    /// <returns><see langword="true"/> when the slug was recognised.</returns>
    public static bool TryParseProvider(string? slug, out AuthProvider provider)
    {
        provider = default;

        return !string.IsNullOrWhiteSpace(slug)
            && EnumWireFormat.TryFromWire(slug.ToUpperInvariant(), out provider);
    }
}
