using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using MindOs.Service.Application;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Infrastructure;
using MindOs.Service.Infrastructure.Persistence;
using Testcontainers.PostgreSql;
using Testcontainers.Redis;

namespace MindOs.Service.Integration.Tests;

/// <summary>
/// Starts PostgreSQL and Redis for the test class, migrates the schema, and
/// builds the real service container against them.
/// </summary>
/// <remarks>
/// <para>
/// Real containers rather than an in-memory provider. The things most likely to
/// break in this layer are provider-specific — the enum-to-text conversion, the
/// snake_case mapping, <c>vector(768)</c>, the filtered unique indexes — and an
/// in-memory database would pass while every one of them was wrong.
/// </para>
/// <para>
/// The web host is deliberately not started. The OAuth handshake needs real
/// provider credentials, so these tests enter at the dispatcher instead: that
/// is the designed seam, where the API layer has finished the protocol and the
/// application layer takes over.
/// </para>
/// </remarks>
public sealed class AuthenticationFixture : IAsyncLifetime
{
    // The same images the application runs against, so pgvector is present and
    // the Redis version matches. Passed to the constructor rather than through
    // WithImage, which is obsolete.
    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("pgvector/pgvector:pg16")
        .WithDatabase("mindos_test")
        .WithUsername("mindos")
        .WithPassword("mindos_test_password")
        .Build();

    private readonly RedisContainer _redis = new RedisBuilder("redis:7-alpine").Build();

    private ServiceProvider? _services;

    /// <summary>The configured service container.</summary>
    public IServiceProvider Services =>
        _services ?? throw new InvalidOperationException("The fixture has not been initialised.");

    /// <summary>The signing key the fixture issues tokens with.</summary>
    public string SigningKey { get; } = "integration-test-signing-key-at-least-32-bytes";

    /// <summary>The PostgreSQL container's connection string, for tests that host the full API.</summary>
    public string DatabaseConnectionString => _postgres.GetConnectionString();

    /// <summary>The Redis container's connection string, for tests that host the full API.</summary>
    public string CacheConnectionString => _redis.GetConnectionString();

    /// <inheritdoc />
    public async ValueTask InitializeAsync()
    {
        await _postgres.StartAsync();
        await _redis.StartAsync();

        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Database:ConnectionString"] = _postgres.GetConnectionString(),
                ["Database:EnableSensitiveDataLogging"] = "true",
                ["Database:EnableDetailedErrors"] = "true",
                ["Cache:ConnectionString"] = _redis.GetConnectionString(),
                ["Cache:InstanceName"] = "test:",
                ["Authentication:Issuer"] = "https://mindos.test",
                ["Authentication:Audience"] = "mindos-test",
                ["Authentication:SigningKey"] = SigningKey,
                ["Authentication:AccessTokenLifetime"] = "00:15:00",
                ["Authentication:SessionAbsoluteLifetime"] = "30.00:00:00",
                ["Authentication:IdleTimeout"] = "00:30:00",
                ["Authentication:IdleWarningLeadTime"] = "00:02:00",
                ["Authentication:VerificationTokenLifetime"] = "01:00:00",
                ["Models:DefaultChatModel"] = "gemini-3.5-flash",
                ["Models:UtilityModel"] = "gemini-3.5-flash-lite",
                ["Models:EmbeddingModel"] = "gemini-embedding-001",
                // A local-dev style short secret on purpose: the token issuer
                // must sign with it, as `livekit-server --dev` requires.
                ["Voice:Url"] = "ws://livekit.test:7880",
                ["Voice:ApiKey"] = "devkey",
                ["Voice:ApiSecret"] = "secret",
            })
            .Build();

        var services = new ServiceCollection();

        // Warnings only. Raise the Database.Command category to Information
        // when a test needs to see the SQL EF actually sent.
        services.AddLogging(logging => logging.SetMinimumLevel(LogLevel.Warning));
        services.AddApplication();
        services.AddInfrastructure(configuration);

        // Supplied by the API layer in the running service: the principal comes
        // from the request, and the notifier from the SignalR hub. Neither
        // exists here, so the test provides both.
        services.AddSingleton<TestCurrentUser>();
        services.AddSingleton<ICurrentUser>(provider => provider.GetRequiredService<TestCurrentUser>());

        services.AddSingleton<RecordingMissionNotifier>();
        services.AddSingleton<IMissionNotifier>(provider =>
            provider.GetRequiredService<RecordingMissionNotifier>());

        _services = services.BuildServiceProvider();

        // The real migrations, not EnsureCreated: this also proves the
        // migrations themselves apply to an empty database.
        await using var scope = _services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<MindOsDbContext>().Database.MigrateAsync();
    }

    /// <inheritdoc />
    public async ValueTask DisposeAsync()
    {
        if (_services is not null)
        {
            await _services.DisposeAsync();
        }

        await _postgres.DisposeAsync();
        await _redis.DisposeAsync();
    }
}
