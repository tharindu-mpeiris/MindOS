using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Authentication.Dtos;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication.Queries;

/// <summary>
/// Returns the sign-in buttons the login page should render.
/// </summary>
/// <remarks>
/// Anonymous, and the first call the client makes. Cacheable because it changes
/// only with configuration, which changes only on deploy.
/// </remarks>
public sealed record GetSignInOptionsQuery : IQuery<SignInOptionsDto>, ICacheableQuery
{
    /// <inheritdoc />
    public string CacheKey => "auth:signin-options";

    /// <inheritdoc />
    public TimeSpan CacheDuration => TimeSpan.FromMinutes(10);
}

/// <summary>Handles <see cref="GetSignInOptionsQuery"/>.</summary>
internal sealed class GetSignInOptionsHandler : IQueryHandler<GetSignInOptionsQuery, SignInOptionsDto>
{
    /// <summary>
    /// Labels for the sign-in buttons.
    /// </summary>
    /// <remarks>
    /// Here rather than in the client so the provider list and its labels come
    /// from one place; the UI renders whatever it is given.
    /// </remarks>
    private static readonly Dictionary<AuthProvider, string> DisplayNames = new()
    {
        [AuthProvider.Google] = "Continue with Google",
        [AuthProvider.Microsoft] = "Continue with Microsoft",
    };

    private readonly IAuthProviderCatalog _catalog;

    /// <summary>Initialises the handler.</summary>
    /// <param name="catalog">Which providers are configured.</param>
    public GetSignInOptionsHandler(IAuthProviderCatalog catalog) => _catalog = catalog;

    /// <inheritdoc />
    public Task<Result<SignInOptionsDto>> HandleAsync(
        GetSignInOptionsQuery query,
        CancellationToken cancellationToken)
    {
        var providers = _catalog.ConfiguredProviders
            .Select(provider => new SignInProviderDto(
                provider,
                DisplayNames.TryGetValue(provider, out var label) ? label : provider.ToString(),
                AuthRoutes.ChallengePath(provider)))
            .ToList();

        return Task.FromResult(Result.Success(new SignInOptionsDto(providers)));
    }
}
