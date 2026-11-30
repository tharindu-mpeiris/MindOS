using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Authentication.Commands;
using MindOs.Service.Application.Features.Authentication.Dtos;
using MindOs.Service.Application.Features.Voice.Commands;
using MindOs.Service.Application.Features.Voice.Dtos;
using MindOs.Service.Application.Features.Voice.Queries;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Infrastructure.Persistence;

namespace MindOs.Service.Integration.Tests;

/// <summary>
/// Exercises the voice slice against real PostgreSQL and Redis.
/// </summary>
/// <remarks>
/// The transport itself is not contacted — issuing a grant is local signing —
/// so these cover everything the server does for a voice session: the default
/// assistant, the paired conversation and voice rows, the lifecycle, and the
/// cleanup of sessions a closed tab abandoned.
/// </remarks>
public sealed class VoiceFlowTests : IClassFixture<AuthenticationFixture>
{
    private readonly AuthenticationFixture _fixture;

    public VoiceFlowTests(AuthenticationFixture fixture) => _fixture = fixture;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Voice_is_reported_available_when_the_transport_is_configured()
    {
        await SignInAsAsync("voice-available@example.com");

        var result = await QueryAsync(new GetVoiceAvailabilityQuery());

        result.IsSuccess.ShouldBeTrue();
        result.Value.Available.ShouldBeTrue();
    }

    [Fact]
    public async Task Starting_a_session_creates_the_assistant_conversation_and_a_join_grant()
    {
        await SignInAsAsync("voice-start@example.com");

        var started = await SendAsync(new StartVoiceSessionCommand("en-GB", "Europe/London"));

        started.IsSuccess.ShouldBeTrue(started.IsFailure ? started.Error.Message : null);

        var grant = started.Value;
        grant.Url.ShouldBe("ws://livekit.test:7880");
        grant.Room.ShouldStartWith("mindos-voice-");
        grant.Identity.ShouldStartWith("user-");
        grant.Token.Split('.').Length.ShouldBe(3);

        await using var scope = _fixture.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MindOsDbContext>();

        var voice = await db.VoiceSessions.AsNoTracking().SingleAsync(s => s.Id == grant.SessionId, Ct);
        voice.Status.ShouldBe(VoiceSessionStatus.Connecting);
        voice.Locale.ShouldBe("en-GB");
        voice.RoomName.ShouldBe(grant.Room);

        var conversation = await db.AgentSessions.AsNoTracking().SingleAsync(s => s.Id == voice.AgentSessionId, Ct);
        conversation.Modality.ShouldBe(SessionModality.Voice);
        conversation.IsOpen.ShouldBeTrue();

        // Created on first use, so a new user's first session just works.
        var agent = await db.Agents.AsNoTracking().SingleAsync(a => a.Id == conversation.AgentId, Ct);
        agent.Kind.ShouldBe(AgentKind.Assistant);
    }

    [Fact]
    public async Task A_second_session_reuses_the_assistant_and_closes_the_abandoned_one()
    {
        await SignInAsAsync("voice-supersede@example.com");

        var first = (await SendAsync(new StartVoiceSessionCommand(null, null))).Value;
        var second = (await SendAsync(new StartVoiceSessionCommand(null, null))).Value;

        await using var scope = _fixture.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MindOsDbContext>();

        var stale = await db.VoiceSessions.AsNoTracking().SingleAsync(s => s.Id == first.SessionId, Ct);
        stale.Status.ShouldBe(VoiceSessionStatus.Ended);
        stale.EndReason.ShouldBe("superseded");

        var staleConversation = await db.AgentSessions.AsNoTracking().SingleAsync(s => s.Id == stale.AgentSessionId, Ct);
        staleConversation.IsOpen.ShouldBeFalse();

        var fresh = await db.VoiceSessions.AsNoTracking().SingleAsync(s => s.Id == second.SessionId, Ct);
        var freshConversation = await db.AgentSessions.AsNoTracking().SingleAsync(s => s.Id == fresh.AgentSessionId, Ct);
        freshConversation.AgentId.ShouldBe(staleConversation.AgentId);
    }

    [Fact]
    public async Task A_session_goes_live_then_ends_and_ending_twice_is_harmless()
    {
        await SignInAsAsync("voice-lifecycle@example.com");

        var grant = (await SendAsync(new StartVoiceSessionCommand(null, null))).Value;

        (await SendAsync(new MarkVoiceSessionActiveCommand(grant.SessionId))).IsSuccess.ShouldBeTrue();
        (await SendAsync(new EndVoiceSessionCommand(grant.SessionId, "goodbye"))).IsSuccess.ShouldBeTrue();
        (await SendAsync(new EndVoiceSessionCommand(grant.SessionId, "user"))).IsSuccess.ShouldBeTrue();

        await using var scope = _fixture.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MindOsDbContext>();

        var voice = await db.VoiceSessions.AsNoTracking().SingleAsync(s => s.Id == grant.SessionId, Ct);
        voice.Status.ShouldBe(VoiceSessionStatus.Ended);
        voice.ConnectedAt.ShouldNotBeNull();

        // The first reason stands; the racing second end changed nothing.
        voice.EndReason.ShouldBe("goodbye");

        var reopened = await SendAsync(new MarkVoiceSessionActiveCommand(grant.SessionId));
        reopened.IsFailure.ShouldBeTrue();
        reopened.Error.Code.ShouldBe("voice.already_ended");
    }

    [Fact]
    public async Task Another_users_session_is_reported_as_not_found()
    {
        await SignInAsAsync("voice-owner@example.com");
        var grant = (await SendAsync(new StartVoiceSessionCommand(null, null))).Value;

        await SignInAsAsync("voice-intruder@example.com");
        var ended = await SendAsync(new EndVoiceSessionCommand(grant.SessionId, null));

        ended.IsFailure.ShouldBeTrue();
        ended.Error.Code.ShouldBe("voice.not_found");
    }

    [Fact]
    public async Task A_malformed_locale_is_refused_before_anything_is_written()
    {
        await SignInAsAsync("voice-locale@example.com");

        var started = await SendAsync(new StartVoiceSessionCommand("not a locale!", null));

        started.IsFailure.ShouldBeTrue();
        started.Error.Type.ShouldBe(ErrorType.Validation);
    }

    [Fact]
    public async Task The_sweep_closes_sessions_that_never_connected_and_spares_live_ones()
    {
        await SignInAsAsync("voice-sweep-abandoned@example.com");
        var abandoned = (await SendAsync(new StartVoiceSessionCommand(null, null))).Value;

        await SignInAsAsync("voice-sweep-live@example.com");
        var live = (await SendAsync(new StartVoiceSessionCommand(null, null))).Value;
        (await SendAsync(new MarkVoiceSessionActiveCommand(live.SessionId))).IsSuccess.ShouldBeTrue();

        // Every connecting session counts as abandoned; only sessions older
        // than an hour count as outliving a conversation, which spares the
        // live one.
        var now = DateTimeOffset.UtcNow;
        var swept = await DispatchAsync(new CloseAbandonedVoiceSessionsCommand(
            ConnectingStartedBefore: now.AddMinutes(1),
            OpenStartedBefore: now.AddHours(-1)));

        swept.IsSuccess.ShouldBeTrue();
        swept.Value.ShouldBeGreaterThanOrEqualTo(1);

        await using var scope = _fixture.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MindOsDbContext>();

        var closed = await db.VoiceSessions.AsNoTracking().SingleAsync(s => s.Id == abandoned.SessionId, Ct);
        closed.Status.ShouldBe(VoiceSessionStatus.Ended);
        closed.EndReason.ShouldBe("abandoned");
        (await db.AgentSessions.AsNoTracking().SingleAsync(s => s.Id == closed.AgentSessionId, Ct)).IsOpen.ShouldBeFalse();

        var spared = await db.VoiceSessions.AsNoTracking().SingleAsync(s => s.Id == live.SessionId, Ct);
        spared.Status.ShouldBe(VoiceSessionStatus.Active);
    }

    [Fact]
    public async Task A_turn_reported_after_the_session_ended_changes_nothing()
    {
        await SignInAsAsync("voice-late-turn@example.com");
        var grant = (await SendAsync(new StartVoiceSessionCommand(null, null))).Value;
        (await SendAsync(new EndVoiceSessionCommand(grant.SessionId, "user"))).IsSuccess.ShouldBeTrue();

        var late = await SendAsync(new RecordVoiceTurnCommand(grant.SessionId, 500, Interrupted: false));

        late.IsSuccess.ShouldBeTrue();

        await using var scope = _fixture.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MindOsDbContext>();
        (await db.VoiceSessions.AsNoTracking().SingleAsync(s => s.Id == grant.SessionId, Ct)).TurnCount.ShouldBe(0);
    }

    /// <summary>Signs a user in and makes them the current user for later calls.</summary>
    private async Task SignInAsAsync(string email)
    {
        await using var scope = _fixture.Services.CreateAsyncScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<IDispatcher>();

        var identity = new ExternalIdentity(
            AuthProvider.Google,
            $"subject-{email}",
            email,
            Name: "Voice Tester",
            Image: null,
            EmailVerified: true,
            AccessToken: null,
            RefreshToken: null,
            IdToken: null,
            AccessTokenExpiresAt: null,
            RefreshTokenExpiresAt: null,
            Scope: null);

        var result = await dispatcher.SendAsync(
            new SignInWithExternalProviderCommand(identity, ClientFingerprint.Unknown),
            Ct);

        result.IsSuccess.ShouldBeTrue(result.IsFailure ? result.Error.Message : null);

        var currentUser = _fixture.Services.GetRequiredService<TestCurrentUser>();
        currentUser.UserId = result.Value.User.Id;
        currentUser.Email = result.Value.User.Email;
    }

    private async Task<Result<VoiceSessionGrantDto>> SendAsync(StartVoiceSessionCommand command)
    {
        await using var scope = _fixture.Services.CreateAsyncScope();

        return await scope.ServiceProvider.GetRequiredService<IDispatcher>().SendAsync(command, Ct);
    }

    private async Task<Result> SendAsync(ICommand command)
    {
        await using var scope = _fixture.Services.CreateAsyncScope();

        return await scope.ServiceProvider.GetRequiredService<IDispatcher>().SendAsync(command, Ct);
    }

    private async Task<Result<TResponse>> DispatchAsync<TResponse>(ICommand<TResponse> command)
    {
        await using var scope = _fixture.Services.CreateAsyncScope();

        return await scope.ServiceProvider.GetRequiredService<IDispatcher>().SendAsync(command, Ct);
    }

    private async Task<Result<TResponse>> QueryAsync<TResponse>(IQuery<TResponse> query)
    {
        await using var scope = _fixture.Services.CreateAsyncScope();

        return await scope.ServiceProvider.GetRequiredService<IDispatcher>().QueryAsync(query, Ct);
    }
}
