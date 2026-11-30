using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using MindOs.Service.Application.Abstractions.Ai;
using MindOs.Service.Application.Abstractions.Caching;
using MindOs.Service.Application.Abstractions.Events;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Authentication;
using MindOs.Service.Application.Features.Agents.Ports;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Application.Features.Voice.Ports;
using MindOs.Service.Infrastructure.Ai;
using MindOs.Service.Infrastructure.Authentication;
using MindOs.Service.Infrastructure.Caching;
using MindOs.Service.Infrastructure.Configuration;
using MindOs.Service.Infrastructure.Events;
using MindOs.Service.Infrastructure.Persistence;
using MindOs.Service.Infrastructure.Persistence.Interceptors;
using MindOs.Service.Infrastructure.Persistence.Repositories;
using MindOs.Service.Infrastructure.Time;
using MindOs.Service.Infrastructure.Voice;
using StackExchange.Redis;

namespace MindOs.Service.Infrastructure;

/// <summary>
/// Registers the infrastructure adapters for the ports the application layer
/// declares.
/// </summary>
public static class DependencyInjection
{
    /// <summary>
    /// Adds persistence, caching, the clock and domain-event dispatch.
    /// </summary>
    /// <param name="services">The service collection.</param>
    /// <param name="configuration">Application configuration.</param>
    /// <returns>The same collection, for chaining.</returns>
    public static IServiceCollection AddInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(services);
        ArgumentNullException.ThrowIfNull(configuration);

        services.AddOptionsSections(configuration);
        services.AddPersistence();
        services.AddCaching(configuration);
        services.AddAuthenticationServices();
        services.AddMissionServices();
        services.AddVoiceServices();
        services.AddModelServices();

        services.AddSingleton<IDateTimeProvider, SystemDateTimeProvider>();
        services.AddScoped<IDomainEventDispatcher, DomainEventDispatcher>();
        services.AddScoped<IUnitOfWork, UnitOfWork>();

        return services;
    }

    private static IServiceCollection AddAuthenticationServices(this IServiceCollection services)
    {
        // The policy records are projected from options so the application
        // layer depends on plain values rather than on IOptions and this
        // assembly's configuration types.
        services.AddSingleton(provider =>
        {
            var options = provider.GetRequiredService<IOptions<AuthenticationOptions>>().Value;

            return new AuthenticationPolicy(
                options.AccessTokenLifetime,
                options.SessionAbsoluteLifetime,
                options.IdleTimeout,
                options.IdleWarningLeadTime,
                options.VerificationTokenLifetime);
        });

        services.AddSingleton(provider =>
        {
            var options = provider.GetRequiredService<IOptions<ModelOptions>>().Value;

            return new UserProvisioningPolicy(options.DefaultChatModel);
        });

        services.AddSingleton<IAuthProviderCatalog, AuthProviderCatalog>();
        services.AddScoped<ITokenService, JwtTokenService>();
        services.AddScoped<ISessionActivityTracker, SessionActivityTracker>();
        services.AddScoped<IUserRepository, UserRepository>();
        services.AddScoped<IUserSessionRepository, UserSessionRepository>();

        return services;
    }

    private static IServiceCollection AddMissionServices(this IServiceCollection services)
    {
        services.AddScoped<IMissionRepository, MissionRepository>();
        services.AddScoped<IMissionTelemetryRepository, MissionTelemetryRepository>();

        return services;
    }

    private static IServiceCollection AddVoiceServices(this IServiceCollection services)
    {
        // Singleton: it holds only options and the clock, and signing a token
        // is pure computation with no per-request state.
        services.AddSingleton<IVoiceTransport, LiveKitVoiceTransport>();
        services.AddHostedService<VoiceSessionSweeper>();
        services.AddScoped<IVoiceSessionRepository, VoiceSessionRepository>();
        services.AddScoped<IAgentRepository, AgentRepository>();
        services.AddScoped<IAgentSessionRepository, AgentSessionRepository>();

        return services;
    }

    /// <summary>
    /// Registers the model client and the request budget it queues against.
    /// </summary>
    /// <remarks>
    /// The limiter is a singleton on purpose: it models a quota that the
    /// provider enforces per key across the whole process, so one per scope
    /// would let every concurrent request believe it had the full minute to
    /// itself.
    /// </remarks>
    private static IServiceCollection AddModelServices(this IServiceCollection services)
    {
        services.AddSingleton(provider =>
        {
            var options = provider.GetRequiredService<IOptions<GeminiOptions>>().Value;
            var clock = provider.GetRequiredService<IDateTimeProvider>();

            // Overrides are partial by design — an operator raising a paid-tier
            // minute allowance should not have to restate the daily one — so
            // each half falls back to the published number for that model.
            var budgets = options.RateLimits.ToDictionary(
                limit => limit.Key,
                limit =>
                {
                    var published = ModelBudgets.For(limit.Key);

                    return new ModelBudget(
                        limit.Value.RequestsPerMinute ?? published.RequestsPerMinute,
                        limit.Value.RequestsPerDay ?? published.RequestsPerDay);
                },
                StringComparer.OrdinalIgnoreCase);

            return new ModelRateLimiter(clock, budgets);
        });

        services.AddHttpClient<GeminiClient>((provider, http) =>
        {
            var options = provider.GetRequiredService<IOptions<GeminiOptions>>().Value;

            http.BaseAddress = new Uri(options.BaseAddress);
            http.Timeout = options.RequestTimeout;

            if (options.IsConfigured)
            {
                // A header, never a query parameter: a URL is logged by every
                // proxy and trace exporter on the path, and the key would
                // travel with it.
                http.DefaultRequestHeaders.Add("x-goog-api-key", options.ApiKey);
            }
        });

        // Both ports resolve to the same implementation. The client itself is
        // cheap and stateless; what they share is the singleton budget, so a
        // turn that embeds a query and then generates a reply draws on one
        // allowance rather than two.
        services.AddScoped<ILanguageModel>(provider => provider.GetRequiredService<GeminiClient>());
        services.AddScoped<IEmbeddingModel>(provider => provider.GetRequiredService<GeminiClient>());

        return services;
    }

    private static IServiceCollection AddOptionsSections(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        // ValidateOnStart, not validate-on-first-use: a missing signing key or
        // connection string should stop the process at boot rather than
        // surface as a 500 on the first request that needs it.
        services.AddOptions<DatabaseOptions>()
            .Bind(configuration.GetSection(DatabaseOptions.SectionName))
            .ValidateDataAnnotations()
            .ValidateOnStart();

        services.AddOptions<CacheOptions>()
            .Bind(configuration.GetSection(CacheOptions.SectionName))
            .ValidateDataAnnotations()
            .ValidateOnStart();

        services.AddOptions<AuthenticationOptions>()
            .Bind(configuration.GetSection(AuthenticationOptions.SectionName))
            .ValidateDataAnnotations()
            .ValidateOnStart();

        services.AddOptions<ModelOptions>()
            .Bind(configuration.GetSection(ModelOptions.SectionName))
            .ValidateDataAnnotations()
            .ValidateOnStart();

        services.AddOptions<GeminiOptions>()
            .Bind(configuration.GetSection(GeminiOptions.SectionName))
            .ValidateDataAnnotations()
            .ValidateOnStart();

        services.AddOptions<VoiceOptions>()
            .Bind(configuration.GetSection(VoiceOptions.SectionName))
            .ValidateDataAnnotations()
            .ValidateOnStart();

        return services;
    }

    private static IServiceCollection AddPersistence(this IServiceCollection services)
    {
        services.AddSingleton<AuditableEntityInterceptor>();

        services.AddDbContext<MindOsDbContext>((provider, builder) =>
        {
            var options = provider.GetRequiredService<IOptions<DatabaseOptions>>().Value;

            builder
                .UseNpgsql(options.ConnectionString, npgsql =>
                {
                    npgsql.EnableRetryOnFailure(options.MaxRetryCount);
                    npgsql.CommandTimeout((int)options.CommandTimeout.TotalSeconds);

                    // Registers the pgvector type handler, without which the
                    // embeddings column cannot be read or written.
                    npgsql.UseVector();
                })
                .UseSnakeCaseNamingConvention()
                .AddInterceptors(provider.GetRequiredService<AuditableEntityInterceptor>());

            builder.EnableSensitiveDataLogging(options.EnableSensitiveDataLogging);
            builder.EnableDetailedErrors(options.EnableDetailedErrors);
        });

        return services;
    }

    private static IServiceCollection AddCaching(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        // Bound eagerly because the Redis cache registration needs the values
        // at registration time, not from a resolved scope.
        var cache = configuration.GetSection(CacheOptions.SectionName).Get<CacheOptions>()
            ?? new CacheOptions();

        services.AddSingleton<IConnectionMultiplexer>(_ =>
        {
            var redis = ConfigurationOptions.Parse(cache.ConnectionString);

            // The service must start whether or not Redis is up; the cache
            // layer already degrades to uncached on failure, so refusing to
            // connect at boot would turn a soft dependency into a hard one.
            redis.AbortOnConnectFail = false;

            return ConnectionMultiplexer.Connect(redis);
        });

        services.AddStackExchangeRedisCache(redis =>
        {
            redis.Configuration = cache.ConnectionString;
            redis.InstanceName = cache.InstanceName;
        });

        services.AddScoped<ICacheService, RedisCacheService>();

        return services;
    }
}
