using System.Security.Claims;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using MindOs.Service.Domain.Features.Identity;
using AuthOptions = MindOs.Service.Infrastructure.Configuration.AuthenticationOptions;

namespace MindOs.Service.Api.Authentication;

/// <summary>
/// Verifies an ID token the browser obtained from a provider directly.
/// </summary>
/// <remarks>
/// <para>
/// The client-side counterpart to the OpenID Connect schemes: there the server
/// runs the round trip, here Google Identity Services or MSAL ran it in the
/// browser and the token is handed over afterwards. Nothing about the token is
/// trusted until it has been checked against the provider's published signing
/// keys, its issuer, and this deployment's client id as the audience — the
/// audience check is what stops a token minted for some other application from
/// being replayed here.
/// </para>
/// <para>
/// No client secret is involved, so a provider is enabled here by its client id
/// alone, independently of whether the server-side flow is configured.
/// </para>
/// </remarks>
internal sealed partial class ExternalIdTokenValidator
{
    /// <summary>
    /// The placeholder Microsoft's multi-tenant metadata puts in its issuer.
    /// </summary>
    /// <remarks>
    /// The <c>common</c> and <c>organizations</c> endpoints serve one document
    /// for every directory, so the issuer reads
    /// <c>https://login.microsoftonline.com/{tenantid}/v2.0</c> and each token
    /// fills it with its own <c>tid</c>.
    /// </remarks>
    private const string MicrosoftTenantPlaceholder = "{tenantid}";

    /// <summary>Google issues under both spellings, per its own documentation.</summary>
    private static readonly string[] GoogleIssuers = ["https://accounts.google.com", "accounts.google.com"];

    private readonly AuthOptions _options;
    private readonly ILogger<ExternalIdTokenValidator> _logger;
    private readonly JsonWebTokenHandler _handler = new() { MapInboundClaims = false };
    private readonly ConfigurationManager<OpenIdConnectConfiguration>? _google;
    private readonly ConfigurationManager<OpenIdConnectConfiguration>? _microsoft;

    /// <summary>Initialises the validator.</summary>
    /// <param name="options">The provider client ids.</param>
    /// <param name="logger">Logger for rejected tokens.</param>
    public ExternalIdTokenValidator(IOptions<AuthOptions> options, ILogger<ExternalIdTokenValidator> logger)
    {
        ArgumentNullException.ThrowIfNull(options);

        _options = options.Value;
        _logger = logger;

        // One manager per provider for the process lifetime: it caches the
        // discovery document and signing keys, so a sign-in costs no request to
        // the provider beyond the periodic metadata refresh.
        _google = string.IsNullOrWhiteSpace(_options.Google.ClientId)
            ? null
            : CreateManager("https://accounts.google.com/.well-known/openid-configuration");

        _microsoft = string.IsNullOrWhiteSpace(_options.Microsoft.ClientId)
            ? null
            : CreateManager(
                $"https://login.microsoftonline.com/{_options.Microsoft.Tenant}/v2.0/.well-known/openid-configuration");
    }

    /// <summary>Whether ID tokens from a provider are accepted.</summary>
    /// <param name="provider">The provider.</param>
    /// <returns><see langword="true"/> when its client id is configured.</returns>
    public bool IsEnabled(AuthProvider provider) => ManagerFor(provider) is not null;

    /// <summary>
    /// Validates an ID token and returns its claims.
    /// </summary>
    /// <param name="provider">The provider the token claims to come from.</param>
    /// <param name="idToken">The raw token.</param>
    /// <param name="cancellationToken">Cancellation.</param>
    /// <returns>The verified principal, or <see langword="null"/> when the token is not acceptable.</returns>
    public async Task<ClaimsPrincipal?> ValidateAsync(
        AuthProvider provider,
        string idToken,
        CancellationToken cancellationToken)
    {
        if (ManagerFor(provider) is not { } manager)
        {
            return null;
        }

        var result = await ValidateOnceAsync(provider, manager, idToken, cancellationToken);

        // An unknown key usually means the provider rotated its keys after the
        // metadata was cached. Refresh once and retry, rather than refusing
        // every sign-in until the cache expires on its own.
        if (!result.IsValid && result.Exception is SecurityTokenSignatureKeyNotFoundException)
        {
            manager.RequestRefresh();
            result = await ValidateOnceAsync(provider, manager, idToken, cancellationToken);
        }

        if (!result.IsValid)
        {
            // The exception type only: the message can echo token contents.
            LogTokenRejected(provider, result.Exception?.GetType().Name ?? "unknown");
            return null;
        }

        return new ClaimsPrincipal(result.ClaimsIdentity);
    }

    private async Task<TokenValidationResult> ValidateOnceAsync(
        AuthProvider provider,
        ConfigurationManager<OpenIdConnectConfiguration> manager,
        string idToken,
        CancellationToken cancellationToken)
    {
        var configuration = await manager.GetConfigurationAsync(cancellationToken);

        var parameters = new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKeys = configuration.SigningKeys,
            ValidateAudience = true,
            ValidAudience = ClientIdFor(provider),
            ValidateLifetime = true,

            // A minute, not zero: unlike our own access tokens this one is
            // stamped by another party's clock, and a token issued a second
            // "in the future" would otherwise be refused.
            ClockSkew = TimeSpan.FromMinutes(1),
            ValidateIssuer = true,
        };

        if (provider == AuthProvider.Microsoft)
        {
            parameters.IssuerValidator = (issuer, token, _) => ValidateMicrosoftIssuer(issuer, token, configuration.Issuer);
        }
        else
        {
            parameters.ValidIssuers = GoogleIssuers;
        }

        return await _handler.ValidateTokenAsync(idToken, parameters);
    }

    /// <summary>
    /// Checks a Microsoft issuer against the metadata, substituting the token's
    /// own tenant where the metadata is multi-tenant.
    /// </summary>
    /// <remarks>
    /// The issuer is still pinned to the metadata's shape. Accepting any
    /// <c>login.microsoftonline.com</c> issuer would let a token from a
    /// different cloud or a v1 endpoint through.
    /// </remarks>
    private static string ValidateMicrosoftIssuer(string issuer, SecurityToken token, string metadataIssuer)
    {
        var tenantId = token is JsonWebToken jwt && jwt.TryGetPayloadValue<string>("tid", out var tid)
            ? tid
            : null;

        var expected = tenantId is null
            ? metadataIssuer
            : metadataIssuer.Replace(MicrosoftTenantPlaceholder, tenantId, StringComparison.OrdinalIgnoreCase);

        return string.Equals(issuer, expected, StringComparison.Ordinal)
            ? issuer
            : throw new SecurityTokenInvalidIssuerException("The token was not issued by the configured Microsoft tenant.");
    }

    private ConfigurationManager<OpenIdConnectConfiguration>? ManagerFor(AuthProvider provider) => provider switch
    {
        AuthProvider.Google => _google,
        AuthProvider.Microsoft => _microsoft,
        _ => null,
    };

    private string ClientIdFor(AuthProvider provider) => provider switch
    {
        AuthProvider.Google => _options.Google.ClientId,
        AuthProvider.Microsoft => _options.Microsoft.ClientId,
        _ => throw new ArgumentOutOfRangeException(nameof(provider), provider, "Unhandled provider."),
    };

    private static ConfigurationManager<OpenIdConnectConfiguration> CreateManager(string metadataAddress) =>
        new(
            metadataAddress,
            new OpenIdConnectConfigurationRetriever(),
            new HttpDocumentRetriever { RequireHttps = true });

    [LoggerMessage(
        EventId = 2004,
        Level = LogLevel.Warning,
        Message = "Rejected a {Provider} ID token: {Reason}.")]
    private partial void LogTokenRejected(AuthProvider provider, string reason);
}
