using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Authentication.Commands;
using MindOs.Service.Application.Features.Authentication.Dtos;
using MindOs.Service.Application.Features.Missions.Commands;
using MindOs.Service.Application.Features.Missions.Dtos;
using MindOs.Service.Application.Features.Missions.Queries;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Integration.Tests;

/// <summary>
/// Exercises the mission slice against real PostgreSQL and Redis.
/// </summary>
/// <remarks>
/// Entered at the dispatcher, which is where the API layer enters it too — so
/// these cover the behaviour pipeline, the handlers, the aggregate, the EF
/// mapping and the realtime pushes in one pass. Only the HTTP binding and the
/// hub transport are outside them.
/// </remarks>
public sealed class MissionFlowTests : IClassFixture<AuthenticationFixture>
{
    private readonly AuthenticationFixture _fixture;

    public MissionFlowTests(AuthenticationFixture fixture) => _fixture = fixture;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Creating_a_mission_seeds_the_standard_pipeline_and_signals()
    {
        await SignInAsAsync("mission-create@example.com");

        var created = await CreateMissionAsync("Recon sweep", "Map the target surface");

        created.IsSuccess.ShouldBeTrue(created.IsFailure ? created.Error.Message : null);

        var snapshot = created.Value;

        snapshot.Mission.Title.ShouldBe("Recon sweep");
        snapshot.Mission.Status.ShouldBe(MissionStatus.Running);

        // The default accent, applied because none was supplied.
        snapshot.Mission.Accent.ShouldBe("#22d3ee");

        // Five phases, five objectives each, in pipeline order.
        snapshot.Phases.Count.ShouldBe(5);
        snapshot.Phases[0].Key.ShouldBe(MissionPhaseKey.Recon);
        snapshot.Phases[4].Key.ShouldBe(MissionPhaseKey.Report);
        snapshot.Phases.ShouldAllBe(phase => phase.Objectives.Count == 5);

        // Started immediately, so the first phase is active and the rest wait.
        snapshot.ActivePhaseIndex.ShouldBe(0);
        snapshot.Phases[0].Status.ShouldBe(MissionPhaseStatus.Active);
        snapshot.Phases[1].Status.ShouldBe(MissionPhaseStatus.Pending);

        snapshot.Signals.Count.ShouldBe(8);
        snapshot.Metrics.Count.ShouldBe(4);

        // The terminal is never empty on the frame it first renders.
        snapshot.Events.ShouldNotBeEmpty();
        snapshot.Events[0].Text.ShouldContain("Recon sweep");
    }

    [Fact]
    public async Task A_second_live_mission_is_refused()
    {
        await SignInAsAsync("mission-single@example.com");

        var first = await CreateMissionAsync("First", "Directive one");
        first.IsSuccess.ShouldBeTrue();

        var second = await CreateMissionAsync("Second", "Directive two");

        second.IsFailure.ShouldBeTrue();
        second.Error.Code.ShouldBe("mission.already_running");
    }

    [Fact]
    public async Task Advancing_closes_one_phase_opens_the_next_and_pushes_the_pipeline()
    {
        await SignInAsAsync("mission-advance@example.com");

        var mission = (await CreateMissionAsync("Advance", "Walk the pipeline")).Value;
        var notifier = Notifier();
        notifier.Clear();

        var advanced = await DispatchAsync(new AdvanceMissionCommand(mission.Mission.Id));

        advanced.IsSuccess.ShouldBeTrue(advanced.IsFailure ? advanced.Error.Message : null);

        var phases = advanced.Value;

        phases[0].Status.ShouldBe(MissionPhaseStatus.Done);
        phases[0].ProgressPct.ShouldBe(100);
        phases[1].Status.ShouldBe(MissionPhaseStatus.Active);

        // One pipeline frame, not one per phase that moved.
        notifier.CountOf("mission:phase", mission.Mission.Id).ShouldBe(1);

        // Two log lines: the phase that closed and the one that opened.
        var snapshot = await SnapshotAsync(mission.Mission.Id);
        snapshot.Events.Count(entry => entry.Tag is "RECON" or "SCAN").ShouldBe(2);
    }

    [Fact]
    public async Task Advancing_past_the_last_phase_completes_the_mission()
    {
        await SignInAsAsync("mission-complete@example.com");

        var mission = (await CreateMissionAsync("Complete", "Run to the end")).Value;

        for (var i = 0; i < 5; i++)
        {
            (await DispatchAsync(new AdvanceMissionCommand(mission.Mission.Id))).IsSuccess
                .ShouldBeTrue();
        }

        var snapshot = await SnapshotAsync(mission.Mission.Id);

        snapshot.Mission.Status.ShouldBe(MissionStatus.Completed);
        snapshot.Mission.EndedAt.ShouldNotBeNull();
        snapshot.ActivePhaseIndex.ShouldBe(-1);

        // And a finished mission refuses further changes.
        var again = await DispatchAsync(new AdvanceMissionCommand(mission.Mission.Id));

        again.IsFailure.ShouldBeTrue();
        again.Error.Code.ShouldBe("mission.not_mutable");
    }

    [Fact]
    public async Task Moving_an_objective_pushes_it_with_its_phase()
    {
        await SignInAsAsync("mission-objective@example.com");

        var mission = (await CreateMissionAsync("Objectives", "Track the work")).Value;
        var objective = mission.Phases[0].Objectives[0];

        var notifier = Notifier();
        notifier.Clear();

        var changed = await DispatchAsync(
            new SetObjectiveStatusCommand(
                mission.Mission.Id,
                objective.Id,
                MissionObjectiveStatus.Done));

        changed.IsSuccess.ShouldBeTrue(changed.IsFailure ? changed.Error.Message : null);
        changed.Value.Status.ShouldBe(MissionObjectiveStatus.Done);

        notifier.CountOf("mission:objective", mission.Mission.Id).ShouldBe(1);

        var snapshot = await SnapshotAsync(mission.Mission.Id);
        snapshot.Phases[0].Objectives[0].Status.ShouldBe(MissionObjectiveStatus.Done);
    }

    [Fact]
    public async Task An_objective_from_another_mission_is_not_found()
    {
        await SignInAsAsync("mission-stray@example.com");

        var mission = (await CreateMissionAsync("Stray", "Reject unknown ids")).Value;

        var changed = await DispatchAsync(
            new SetObjectiveStatusCommand(
                mission.Mission.Id,
                Guid.CreateVersion7(),
                MissionObjectiveStatus.Done));

        changed.IsFailure.ShouldBeTrue();
        changed.Error.Code.ShouldBe("mission.objective_not_found");
    }

    [Fact]
    public async Task Setting_a_signal_upserts_on_its_key()
    {
        await SignInAsAsync("mission-signal@example.com");

        var mission = (await CreateMissionAsync("Signals", "Report posture")).Value;
        var before = mission.Signals.Count;

        // An existing key updates in place rather than adding a row.
        var updated = await DispatchAsync(new SetMissionSignalCommand(
            mission.Mission.Id,
            "external-egress",
            "External egress",
            MissionSignalGroup.External,
            MissionSignalState.Watching));

        updated.IsSuccess.ShouldBeTrue(updated.IsFailure ? updated.Error.Message : null);
        updated.Value.State.ShouldBe(MissionSignalState.Watching);

        // A new key adds one.
        (await DispatchAsync(new SetMissionSignalCommand(
            mission.Mission.Id,
            "clipboard-access",
            "Clipboard access",
            MissionSignalGroup.Suppression,
            MissionSignalState.Filtered))).IsSuccess.ShouldBeTrue();

        var snapshot = await SnapshotAsync(mission.Mission.Id);

        snapshot.Signals.Count.ShouldBe(before + 1);
        snapshot.Signals.Single(signal => signal.Key == "external-egress").State
            .ShouldBe(MissionSignalState.Watching);
    }

    [Fact]
    public async Task A_captured_metric_builds_its_sparkline_and_updates_the_focus_lock()
    {
        await SignInAsAsync("mission-metric@example.com");

        var mission = (await CreateMissionAsync("Metrics", "Read the gauges")).Value;

        foreach (var value in new[] { 40d, 60d, 80d })
        {
            (await DispatchAsync(new CaptureMissionMetricCommand(
                mission.Mission.Id,
                MissionMetricKey.FocusIntensity,
                value))).IsSuccess.ShouldBeTrue();
        }

        // Out of range on purpose: the aggregate clamps a percentage gauge, so
        // the dial cannot be asked to draw past its own arc.
        var clamped = await DispatchAsync(new CaptureMissionMetricCommand(
            mission.Mission.Id,
            MissionMetricKey.FocusIntensity,
            140));

        clamped.Value.Value.ShouldBe(100);
        clamped.Value.History.Count.ShouldBe(4);

        var snapshot = await SnapshotAsync(mission.Mission.Id);

        // The focus-lock field on the header tracks the gauge, so the identity
        // rail and the dial cannot disagree.
        snapshot.Mission.FocusLockPct.ShouldBe(100);

        // Every gauge is present whether sampled or not, so the row never
        // reflows mid-mission.
        snapshot.Metrics.Count.ShouldBe(4);
        snapshot.Metrics.Single(m => m.Key == MissionMetricKey.ToolThroughput).History
            .ShouldBeEmpty();
    }

    [Fact]
    public async Task The_terminal_log_returns_newest_first()
    {
        await SignInAsAsync("mission-log@example.com");

        var mission = (await CreateMissionAsync("Logs", "Write the terminal")).Value;

        foreach (var text in new[] { "First line", "Second line", "Third line" })
        {
            (await DispatchAsync(new AppendMissionEventCommand(
                mission.Mission.Id,
                MissionLogLevel.Info,
                "TEST",
                text))).IsSuccess.ShouldBeTrue();
        }

        var snapshot = await SnapshotAsync(mission.Mission.Id);

        snapshot.Events[0].Text.ShouldBe("Third line");
        snapshot.Events[1].Text.ShouldBe("Second line");
    }

    [Fact]
    public async Task Another_users_mission_is_reported_as_absent()
    {
        await SignInAsAsync("mission-owner@example.com");
        var mission = (await CreateMissionAsync("Private", "Owned by someone else")).Value;

        // A different user asks for it by id.
        await SignInAsAsync("mission-intruder@example.com");

        var snapshot = await DispatchQueryAsync(new GetMissionSnapshotQuery(mission.Mission.Id));

        snapshot.IsFailure.ShouldBeTrue();

        // Not-found rather than forbidden: confirming the id exists would
        // itself be a disclosure.
        snapshot.Error.Code.ShouldBe("mission.not_found");
    }

    [Fact]
    public async Task The_active_mission_query_finds_the_live_one()
    {
        await SignInAsAsync("mission-active@example.com");

        var created = (await CreateMissionAsync("Active", "Find me on connect")).Value;

        var active = await DispatchQueryAsync(new GetActiveMissionQuery());

        active.IsSuccess.ShouldBeTrue(active.IsFailure ? active.Error.Message : null);
        active.Value.Mission.Id.ShouldBe(created.Mission.Id);

        // Once it is aborted it is no longer live, and the HUD gets an explicit
        // not-found rather than an empty snapshot.
        (await DispatchAsync(new UpdateMissionCommand(
            created.Mission.Id, null, null, null, null, MissionStatus.Aborted))).IsSuccess
            .ShouldBeTrue();

        (await DispatchQueryAsync(new GetActiveMissionQuery())).IsFailure.ShouldBeTrue();
    }

    [Fact]
    public async Task Deleting_a_mission_takes_its_telemetry_with_it()
    {
        await SignInAsAsync("mission-delete@example.com");

        var mission = (await CreateMissionAsync("Delete", "Cascade check")).Value;

        (await DispatchAsync(new AppendMissionEventCommand(
            mission.Mission.Id,
            MissionLogLevel.Info,
            "TEST",
            "A line to orphan"))).IsSuccess.ShouldBeTrue();

        (await DispatchAsync(new DeleteMissionCommand(mission.Mission.Id))).IsSuccess
            .ShouldBeTrue();

        (await DispatchQueryAsync(new GetMissionSnapshotQuery(mission.Mission.Id))).IsFailure
            .ShouldBeTrue();

        await using var scope = _fixture.Services.CreateAsyncScope();
        var context = scope.ServiceProvider
            .GetRequiredService<Infrastructure.Persistence.MindOsDbContext>();

        // The cascade is declared on the foreign key, so the log lines go with
        // the mission rather than being left behind as unreachable rows.
        (await context.MissionEvents
            .AnyAsync(entry => entry.MissionId == mission.Mission.Id, Ct))
            .ShouldBeFalse();
    }

    private RecordingMissionNotifier Notifier() =>
        _fixture.Services.GetRequiredService<RecordingMissionNotifier>();

    /// <summary>Signs a user in and makes them the current user for later calls.</summary>
    private async Task SignInAsAsync(string email)
    {
        await using var scope = _fixture.Services.CreateAsyncScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<IDispatcher>();

        var identity = new ExternalIdentity(
            AuthProvider.Google,
            $"subject-{email}",
            email,
            Name: "Mission Tester",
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

    private Task<Result<MissionSnapshotDto>> CreateMissionAsync(string title, string directive) =>
        DispatchAsync(new CreateMissionCommand(title, directive, null, null, null, null));

    private async Task<MissionSnapshotDto> SnapshotAsync(Guid missionId)
    {
        var result = await DispatchQueryAsync(new GetMissionSnapshotQuery(missionId));

        result.IsSuccess.ShouldBeTrue(result.IsFailure ? result.Error.Message : null);

        return result.Value;
    }

    private async Task<Result<TResponse>> DispatchAsync<TResponse>(ICommand<TResponse> command)
    {
        await using var scope = _fixture.Services.CreateAsyncScope();

        return await scope.ServiceProvider.GetRequiredService<IDispatcher>()
            .SendAsync(command, Ct);
    }

    private async Task<Result> DispatchAsync(ICommand command)
    {
        await using var scope = _fixture.Services.CreateAsyncScope();

        return await scope.ServiceProvider.GetRequiredService<IDispatcher>()
            .SendAsync(command, Ct);
    }

    private async Task<Result<TResponse>> DispatchQueryAsync<TResponse>(IQuery<TResponse> query)
    {
        await using var scope = _fixture.Services.CreateAsyncScope();

        return await scope.ServiceProvider.GetRequiredService<IDispatcher>()
            .QueryAsync(query, Ct);
    }
}
