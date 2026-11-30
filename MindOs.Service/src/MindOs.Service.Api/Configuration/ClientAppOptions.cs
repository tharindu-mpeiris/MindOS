using System.ComponentModel.DataAnnotations;

namespace MindOs.Service.Api.Configuration;

/// <summary>
/// Where the browser client lives, and where sign-in returns it to.
/// </summary>
/// <remarks>
/// Configured rather than derived from the request. An OAuth callback arrives
/// from the provider, so its host and referrer are the provider's, not the
/// client's — and redirecting to a host taken from the request would be an open
/// redirect.
/// </remarks>
public sealed class ClientAppOptions
{
    /// <summary>Configuration section name.</summary>
    public const string SectionName = "ClientApp";

    /// <summary>The client's origin, with no trailing slash.</summary>
    [Required(AllowEmptyStrings = false)]
    public string BaseUrl { get; init; } = string.Empty;

    /// <summary>Where the browser lands after a successful sign-in.</summary>
    public string SignInReturnPath { get; init; } = "/";

    /// <summary>Where the browser lands when sign-in fails.</summary>
    public string SignInFailurePath { get; init; } = "/signin";

    /// <summary>Absolute URL for a successful sign-in.</summary>
    public Uri SignInReturnUrl => new($"{BaseUrl.TrimEnd('/')}{SignInReturnPath}");

    /// <summary>
    /// Absolute URL for a failed sign-in, carrying the reason as a query
    /// parameter so the login page can explain it.
    /// </summary>
    /// <param name="errorCode">The stable error code.</param>
    /// <returns>The URL.</returns>
    public Uri SignInFailureUrl(string errorCode) =>
        new($"{BaseUrl.TrimEnd('/')}{SignInFailurePath}?error={Uri.EscapeDataString(errorCode)}");
}
