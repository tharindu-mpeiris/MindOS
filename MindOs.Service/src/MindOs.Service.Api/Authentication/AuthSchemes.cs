namespace MindOs.Service.Api.Authentication;

/// <summary>Authentication scheme and cookie names.</summary>
public static class AuthSchemes
{
    /// <summary>
    /// The transient cookie scheme that carries an external sign-in from the
    /// provider's callback to the endpoint that completes it.
    /// </summary>
    /// <remarks>
    /// Not a session cookie. It exists for the few milliseconds between the
    /// provider redirecting back and the callback reading its claims, and the
    /// callback deletes it immediately afterwards. The real session is the
    /// refresh-token cookie plus a bearer access token.
    /// </remarks>
    public const string External = "External";

    /// <summary>Google OpenID Connect.</summary>
    public const string Google = "Google";

    /// <summary>Microsoft identity platform.</summary>
    public const string Microsoft = "Microsoft";

    /// <summary>
    /// Cookie the refresh token is stored in.
    /// </summary>
    /// <remarks>
    /// Http-only, so script cannot read it, which is what makes a stolen XSS
    /// payload unable to exfiltrate the long-lived credential. The access token
    /// is deliberately not stored anywhere — the client holds it in memory and
    /// gets a new one from this cookie.
    /// </remarks>
    public const string RefreshTokenCookie = "mindos_rt";

    /// <summary>Path the refresh cookie is scoped to.</summary>
    /// <remarks>
    /// Narrowed to the refresh endpoint, so the cookie is not attached to every
    /// API request and cannot leak through one that logs its headers.
    /// </remarks>
    public const string RefreshTokenCookiePath = "/api/auth";
}
