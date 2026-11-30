using Microsoft.Extensions.Options;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Infrastructure.Configuration;

namespace MindOs.Service.Infrastructure.Authentication;

/// <summary>
/// Reports which providers have usable credentials.
/// </summary>
/// <remarks>
/// Resolved once at construction rather than per call. Configuration does not
/// change while the process runs, and this is read on every load of the login
/// page.
/// </remarks>
internal sealed class AuthProviderCatalog : IAuthProviderCatalog
{
    private readonly HashSet<AuthProvider> _configured;

    /// <summary>Initialises the catalogue.</summary>
    /// <param name="options">The provider credentials.</param>
    public AuthProviderCatalog(IOptions<AuthenticationOptions> options)
    {
        ArgumentNullException.ThrowIfNull(options);

        var authentication = options.Value;
        var configured = new List<AuthProvider>(capacity: 2);

        if (authentication.Google.IsConfigured)
        {
            configured.Add(AuthProvider.Google);
        }

        if (authentication.Microsoft.IsConfigured)
        {
            configured.Add(AuthProvider.Microsoft);
        }

        ConfiguredProviders = configured;
        _configured = [.. configured];
    }

    /// <inheritdoc />
    public IReadOnlyList<AuthProvider> ConfiguredProviders { get; }

    /// <inheritdoc />
    public bool IsConfigured(AuthProvider provider) => _configured.Contains(provider);
}
