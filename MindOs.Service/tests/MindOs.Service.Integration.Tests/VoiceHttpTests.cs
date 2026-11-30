using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Authentication.Commands;
using MindOs.Service.Application.Features.Authentication.Dtos;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Infrastructure.Persistence;

namespace MindOs.Service.Integration.Tests;

/// <summary>
/// The voice guards that only exist at the HTTP edge: the session-start rate
/// limit and the worker's internal-token check.
/// </summary>
/// <remarks>
/// Hosted through <see cref="WebApplicationFactory{TEntryPoint}"/> against the
/// same PostgreSQL and Redis containers as the dispatcher-level tests, so the
/// real middleware order, endpoint filters and problem-details shapes are what
/// is asserted — not a re-statement of them.
/// </remarks>
public sealed class VoiceHttpTests : IClassFixture<VoiceHttpFixture>
{
    private readonly WebApplicationFactory<Program> _factory;

    public VoiceHttpTests(VoiceHttpFixture fixture) => _factory = fixture.Factory;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Starting_sessions_past_the_limit_is_refused_with_a_coded_429()
    {
        using var client = await SignedInClientAsync("voice-http-limit@example.com");

        for (var i = 0; i < VoiceHttpFixture.StartLimit; i++)
        {
            (await client.PostAsJsonAsync("/api/voice/sessions", new { }, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        }

        var refused = await client.PostAsJsonAsync("/api/voice/sessions", new { }, Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        refused.Headers.RetryAfter.ShouldNotBeNull();

        using var problem = JsonDocument.Parse(await refused.Content.ReadAsStringAsync(Ct));
        problem.RootElement.GetProperty("code").GetString().ShouldBe("voice.rate_limited");
    }

    [Fact]
    public async Task The_limit_is_per_user_so_one_user_cannot_exhaust_another()
    {
        using var noisy = await SignedInClientAsync("voice-http-noisy@example.com");
        for (var i = 0; i <= VoiceHttpFixture.StartLimit; i++)
        {
            await noisy.PostAsJsonAsync("/api/voice/sessions", new { }, Ct);
        }

        using var quiet = await SignedInClientAsync("voice-http-quiet@example.com");

        (await quiet.PostAsJsonAsync("/api/voice/sessions", new { }, Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Worker_reports_need_the_internal_token()
    {
        using var client = _factory.CreateClient();
        var url = $"/api/internal/voice/sessions/{Guid.NewGuid()}/turns";

        (await client.PostAsJsonAsync(url, new { firstAudioMs = 500, interrupted = false }, Ct))
            .StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        using var wrong = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = JsonContent.Create(new { firstAudioMs = 500, interrupted = false }),
        };
        wrong.Headers.Add("X-Internal-Token", "guess");

        (await client.SendAsync(wrong, Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Worker_reports_fold_turns_into_the_session_and_close_it()
    {
        using var user = await SignedInClientAsync("voice-http-worker@example.com");
        var grant = await (await user.PostAsJsonAsync("/api/voice/sessions", new { }, Ct))
            .Content.ReadFromJsonAsync<JsonElement>(Ct);
        var sessionId = grant.GetProperty("sessionId").GetGuid();

        using var worker = _factory.CreateClient();
        worker.DefaultRequestHeaders.Add("X-Internal-Token", VoiceHttpFixture.InternalToken);

        (await worker.PostAsJsonAsync($"/api/internal/voice/sessions/{sessionId}/turns", new { firstAudioMs = 600, interrupted = false }, Ct))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await worker.PostAsJsonAsync($"/api/internal/voice/sessions/{sessionId}/turns", new { firstAudioMs = 800, interrupted = true }, Ct))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await worker.PostAsJsonAsync($"/api/internal/voice/sessions/{sessionId}/end", new { reason = "participant_disconnected" }, Ct))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);

        await using var scope = _factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MindOsDbContext>();
        var session = await db.VoiceSessions.AsNoTracking().SingleAsync(s => s.Id == sessionId, Ct);

        session.TurnCount.ShouldBe(2);
        session.InterruptionCount.ShouldBe(1);
        session.AverageFirstAudioMs.ShouldBe(700);
        session.Status.ShouldBe(VoiceSessionStatus.Ended);
        session.EndReason.ShouldBe("participant_disconnected");
    }

    /// <summary>Signs a user in through the hosted app and returns a client carrying their bearer token.</summary>
    private async Task<HttpClient> SignedInClientAsync(string email)
    {
        await using var scope = _factory.Services.CreateAsyncScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<IDispatcher>();

        var identity = new ExternalIdentity(
            AuthProvider.Google,
            $"subject-{email}",
            email,
            Name: "Http Tester",
            Image: null,
            EmailVerified: true,
            AccessToken: null,
            RefreshToken: null,
            IdToken: null,
            AccessTokenExpiresAt: null,
            RefreshTokenExpiresAt: null,
            Scope: null);

        var signedIn = await dispatcher.SendAsync(new SignInWithExternalProviderCommand(identity, ClientFingerprint.Unknown), Ct);
        signedIn.IsSuccess.ShouldBeTrue(signedIn.IsFailure ? signedIn.Error.Message : null);

        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", signedIn.Value.AccessToken);

        return client;
    }
}

/// <summary>
/// Hosts the real API once for the whole class, over its own containers.
/// </summary>
/// <remarks>
/// Once, not per test: the API's Serilog bootstrap logger can be frozen only
/// once per process, so a second host would fail to start. The rate limit is
/// partitioned per user, so tests sharing one host stay independent as long as
/// each uses its own email.
/// </remarks>
public sealed class VoiceHttpFixture : IAsyncLifetime
{
    /// <summary>The worker secret the hosted API is configured with.</summary>
    public const string InternalToken = "integration-internal-token";

    /// <summary>Session starts allowed per user per window.</summary>
    public const int StartLimit = 2;

    private readonly AuthenticationFixture _database = new();
    private WebApplicationFactory<Program>? _factory;

    /// <summary>The hosted API.</summary>
    public WebApplicationFactory<Program> Factory =>
        _factory ?? throw new InvalidOperationException("The fixture has not been initialised.");

    /// <inheritdoc />
    public async ValueTask InitializeAsync()
    {
        // Starts the containers and applies the migrations.
        await _database.InitializeAsync();

        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(host => host
            .UseEnvironment("Testing")
            .UseSetting("Database:ConnectionString", _database.DatabaseConnectionString)
            .UseSetting("Cache:ConnectionString", _database.CacheConnectionString)
            .UseSetting("Authentication:Issuer", "https://mindos.http-test")
            .UseSetting("Authentication:Audience", "mindos-http-test")
            .UseSetting("Authentication:SigningKey", _database.SigningKey)
            .UseSetting("Voice:Url", "ws://livekit.test:7880")
            .UseSetting("Voice:ApiKey", "devkey")
            .UseSetting("Voice:ApiSecret", "secret")
            .UseSetting("Voice:InternalToken", InternalToken)
            .UseSetting("Voice:SessionStartLimit", StartLimit.ToString(System.Globalization.CultureInfo.InvariantCulture)));
    }

    /// <inheritdoc />
    public async ValueTask DisposeAsync()
    {
        if (_factory is not null)
        {
            await _factory.DisposeAsync();
        }

        await _database.DisposeAsync();
    }
}
