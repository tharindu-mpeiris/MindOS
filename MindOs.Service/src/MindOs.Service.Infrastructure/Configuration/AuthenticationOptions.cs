using System.ComponentModel.DataAnnotations;

namespace MindOs.Service.Infrastructure.Configuration;

/// <summary>
/// Token issuing, session lifetime and the external identity providers.
/// </summary>
public sealed class AuthenticationOptions
{
    /// <summary>Configuration section name.</summary>
    public const string SectionName = "Authentication";

    /// <summary>Who issues the access tokens.</summary>
    [Required(AllowEmptyStrings = false)]
    public string Issuer { get; init; } = string.Empty;

    /// <summary>Who the access tokens are for.</summary>
    [Required(AllowEmptyStrings = false)]
    public string Audience { get; init; } = string.Empty;

    /// <summary>
    /// Signing key for access tokens.
    /// </summary>
    /// <remarks>
    /// Must come from the environment or a vault, never from a committed file.
    /// At least 32 bytes, because HMAC-SHA256 takes a 256-bit key and a shorter
    /// one is rejected at startup rather than silently padded.
    /// </remarks>
    [Required(AllowEmptyStrings = false)]
    [MinLength(32)]
    public string SigningKey { get; init; } = string.Empty;

    /// <summary>
    /// How long an access token is valid.
    /// </summary>
    /// <remarks>
    /// Deliberately short. Revocation is checked at refresh, not on every
    /// request, so this window is how long a revoked session can keep working.
    /// </remarks>
    public TimeSpan AccessTokenLifetime { get; init; } = TimeSpan.FromMinutes(15);

    /// <summary>Absolute ceiling on a session's life, however active it is.</summary>
    public TimeSpan SessionAbsoluteLifetime { get; init; } = TimeSpan.FromDays(30);

    /// <summary>
    /// How long a session may go unused before the user is signed out.
    /// </summary>
    /// <remarks>
    /// Evaluated against the session's last-seen time on each request, so
    /// changing this takes effect immediately for every live session rather
    /// than only for new ones.
    /// </remarks>
    public TimeSpan IdleTimeout { get; init; } = TimeSpan.FromMinutes(30);

    /// <summary>
    /// How long before the idle deadline the client is warned.
    /// </summary>
    /// <remarks>
    /// The UI shows a countdown for this long so a signed-out user is never
    /// surprised mid-sentence. Purely a client concern, but it belongs with the
    /// timeout it is derived from.
    /// </remarks>
    public TimeSpan IdleWarningLeadTime { get; init; } = TimeSpan.FromMinutes(2);

    /// <summary>How long an emailed verification link stays valid.</summary>
    public TimeSpan VerificationTokenLifetime { get; init; } = TimeSpan.FromHours(1);

    /// <summary>Google sign-in.</summary>
    public OAuthProviderOptions Google { get; init; } = new();

    /// <summary>Microsoft sign-in.</summary>
    public MicrosoftOAuthProviderOptions Microsoft { get; init; } = new();
}

/// <summary>Credentials for one OpenID Connect provider.</summary>
public class OAuthProviderOptions
{
    /// <summary>The application's client id at the provider.</summary>
    public string ClientId { get; init; } = string.Empty;

    /// <summary>The application's client secret at the provider.</summary>
    public string ClientSecret { get; init; } = string.Empty;

    /// <summary>
    /// Whether the provider is offered on the sign-in page.
    /// </summary>
    /// <remarks>
    /// Computed rather than configured: a provider with no credentials cannot
    /// complete a sign-in, so offering its button would only produce a failure
    /// after the user had clicked it.
    /// </remarks>
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(ClientId) && !string.IsNullOrWhiteSpace(ClientSecret);
}

/// <summary>Credentials for Microsoft sign-in, which also needs a tenant.</summary>
public sealed class MicrosoftOAuthProviderOptions : OAuthProviderOptions
{
    /// <summary>
    /// Which directory to authenticate against.
    /// </summary>
    /// <remarks>
    /// <c>common</c> accepts both work and personal accounts, which is what a
    /// single-user product wants. A specific tenant id restricts sign-in to one
    /// organisation.
    /// </remarks>
    public string Tenant { get; init; } = "common";
}
