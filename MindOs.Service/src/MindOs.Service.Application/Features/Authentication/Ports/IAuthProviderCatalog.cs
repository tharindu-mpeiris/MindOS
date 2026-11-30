using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication.Ports;

/// <summary>
/// Reports which external providers this deployment can actually sign a user in
/// with.
/// </summary>
/// <remarks>
/// A port rather than a configuration read, so the login page's options come
/// from one authority. A provider without a client id and secret cannot
/// complete a sign-in, and offering its button would produce a failure only
/// after the user had clicked it.
/// </remarks>
public interface IAuthProviderCatalog
{
    /// <summary>The providers that are configured, in display order.</summary>
    IReadOnlyList<AuthProvider> ConfiguredProviders { get; }

    /// <summary>Whether a provider can be used.</summary>
    /// <param name="provider">The provider.</param>
    /// <returns><see langword="true"/> when it is configured.</returns>
    bool IsConfigured(AuthProvider provider);
}
