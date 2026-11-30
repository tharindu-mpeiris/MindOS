using MindOs.Service.Infrastructure.Ai;

namespace MindOs.Service.Infrastructure.Tests.Ai;

/// <summary>
/// Covers the request budget's admission arithmetic.
/// </summary>
/// <remarks>
/// Worth testing directly because the behaviour is subtle in exactly the places
/// that matter under load: a reservation is consumed even when the caller is
/// told to wait, the daily ceiling is a wall rather than a queue, and a
/// provider penalty has to win over a bucket that looks healthy.
/// </remarks>
public sealed class ModelRateLimiterTests
{
    private const string Model = "test-model";

    /// <summary>
    /// Four a minute, with a daily allowance high enough never to bind, so a
    /// minute-bucket test is testing the minute bucket.
    /// </summary>
    private static readonly Dictionary<string, ModelBudget> MinuteBudget =
        new(StringComparer.OrdinalIgnoreCase)
        {
            [Model] = new(RequestsPerMinute: 4, RequestsPerDay: 1_000),
        };

    /// <summary>Six a day, for the tests about the daily wall.</summary>
    private static readonly Dictionary<string, ModelBudget> DailyBudget =
        new(StringComparer.OrdinalIgnoreCase)
        {
            [Model] = new(RequestsPerMinute: 4, RequestsPerDay: 6),
        };

    [Fact]
    public void Reserve_AdmitsUpToTheMinuteAllowanceWithoutWaiting()
    {
        var limiter = new ModelRateLimiter(new MutableClock(), MinuteBudget);

        for (var request = 0; request < 4; request++)
        {
            limiter.Reserve(Model).ShouldBe(TimeSpan.Zero);
        }
    }

    [Fact]
    public void Reserve_QueuesOnceTheMinuteAllowanceIsSpent()
    {
        var limiter = new ModelRateLimiter(new MutableClock(), MinuteBudget);

        for (var request = 0; request < 4; request++)
        {
            limiter.Reserve(Model);
        }

        // Four per minute is one every fifteen seconds, so the fifth caller
        // waits one slot and the sixth waits two. They stack rather than all
        // computing the same short wait and then firing together.
        limiter.Reserve(Model).ShouldBe(TimeSpan.FromSeconds(15));
        limiter.Reserve(Model).ShouldBe(TimeSpan.FromSeconds(30));
    }

    [Fact]
    public void Reserve_RefillsContinuously()
    {
        var clock = new MutableClock();
        var limiter = new ModelRateLimiter(clock, MinuteBudget);

        for (var request = 0; request < 4; request++)
        {
            limiter.Reserve(Model);
        }

        clock.Advance(TimeSpan.FromSeconds(30));

        // Half a minute returns half the allowance, so a burst is forgiven as
        // long as the average holds.
        limiter.Reserve(Model).ShouldBe(TimeSpan.Zero);
        limiter.Reserve(Model).ShouldBe(TimeSpan.Zero);
        limiter.Reserve(Model).ShouldBe(TimeSpan.FromSeconds(15));
    }

    [Fact]
    public void Reserve_ReportsTheWaitToTomorrowOnceTheDailyAllowanceIsSpent()
    {
        var clock = new MutableClock();
        var limiter = new ModelRateLimiter(clock, DailyBudget);

        // Six per day, spread out enough that the minute bucket never binds.
        for (var request = 0; request < 6; request++)
        {
            limiter.Reserve(Model);
            clock.Advance(TimeSpan.FromMinutes(1));
        }

        var wait = limiter.Reserve(Model);

        // The daily quota resets on the UTC day, not a rolling window, so the
        // caller is told the real distance to the reset and can fail fast
        // rather than sleep for hours.
        var tomorrow = new DateTimeOffset(
            MutableClock.Start.UtcDateTime.Date.AddDays(1),
            TimeSpan.Zero);

        wait.ShouldBe(tomorrow - clock.UtcNow);
    }

    [Fact]
    public void Reserve_ResetsTheDailyCountOnTheUtcDayBoundary()
    {
        var clock = new MutableClock();
        var limiter = new ModelRateLimiter(clock, DailyBudget);

        for (var request = 0; request < 6; request++)
        {
            limiter.Reserve(Model);
            clock.Advance(TimeSpan.FromMinutes(1));
        }

        limiter.Snapshot(Model).DayRemaining.ShouldBe(0);

        clock.Advance(TimeSpan.FromDays(1));

        limiter.Snapshot(Model).DayRemaining.ShouldBe(6);
        limiter.Reserve(Model).ShouldBe(TimeSpan.Zero);
    }

    [Fact]
    public void Reserve_ThrowsRatherThanQueuePastTheCallersDeadline()
    {
        var clock = new MutableClock();
        var limiter = new ModelRateLimiter(clock, MinuteBudget);

        for (var request = 0; request < 4; request++)
        {
            limiter.Reserve(Model);
        }

        var deadline = clock.UtcNow.AddSeconds(5);
        var exhausted = Should.Throw<ModelBudgetExhaustedException>(
            () => limiter.Reserve(Model, deadline));

        exhausted.Model.ShouldBe(Model);
        exhausted.WaitRequired.ShouldBe(TimeSpan.FromSeconds(15));
    }

    [Fact]
    public void Reserve_HandsBackTheSlotWhenItRefusesTheCaller()
    {
        var clock = new MutableClock();
        var limiter = new ModelRateLimiter(clock, DailyBudget);

        for (var request = 0; request < 4; request++)
        {
            limiter.Reserve(Model);
        }

        var before = limiter.Snapshot(Model).DayRemaining;

        Should.Throw<ModelBudgetExhaustedException>(
            () => limiter.Reserve(Model, clock.UtcNow));

        // A caller that was turned away never dialled out, so charging it
        // against the daily quota would spend the allowance on nothing.
        limiter.Snapshot(Model).DayRemaining.ShouldBe(before);
    }

    [Fact]
    public void Penalize_MakesTheNextCallerQueueEvenWithCapacityToSpare()
    {
        var clock = new MutableClock();
        var limiter = new ModelRateLimiter(clock, MinuteBudget);

        limiter.Snapshot(Model).MinuteRemaining.ShouldBe(4);

        limiter.Penalize(Model, TimeSpan.FromSeconds(20));

        // The provider has already started refusing, so admitting the next
        // caller immediately would walk it straight into another refusal.
        limiter.Reserve(Model).ShouldBe(TimeSpan.FromSeconds(20));
    }

    [Fact]
    public void Penalize_ExpiresOnItsOwn()
    {
        var clock = new MutableClock();
        var limiter = new ModelRateLimiter(clock, MinuteBudget);

        limiter.Penalize(Model, TimeSpan.FromSeconds(20));
        clock.Advance(TimeSpan.FromSeconds(21));

        limiter.Reserve(Model).ShouldBe(TimeSpan.Zero);
    }

    [Fact]
    public void Snapshot_FallsBackToAConservativeBudgetForAnUnknownModel()
    {
        var limiter = new ModelRateLimiter(new MutableClock());

        var (minuteRemaining, dayRemaining) = limiter.Snapshot("model-nobody-published");

        // Guessing high on a model we have no numbers for would discover the
        // real ceiling as a refusal mid-turn.
        minuteRemaining.ShouldBe(5);
        dayRemaining.ShouldBe(100);
    }

    [Fact]
    public void Snapshot_UsesThePublishedBudgetForAKnownModel()
    {
        var limiter = new ModelRateLimiter(new MutableClock());

        limiter.Snapshot("gemini-3.5-flash").ShouldBe((8, 200));
    }
}
