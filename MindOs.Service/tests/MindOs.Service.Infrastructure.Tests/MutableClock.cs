using MindOs.Service.Application.Abstractions.Time;

namespace MindOs.Service.Infrastructure.Tests;

/// <summary>
/// A clock the test moves by hand.
/// </summary>
/// <remarks>
/// Written out rather than substituted. The budget tests advance time
/// repeatedly and assert on what the limiter does at each step, which reads far
/// better as <c>clock.Advance(...)</c> than as a sequence of configured return
/// values.
/// </remarks>
internal sealed class MutableClock : IDateTimeProvider
{
    /// <summary>A fixed, unremarkable instant well inside a UTC day.</summary>
    public static readonly DateTimeOffset Start =
        new(2026, 3, 14, 9, 30, 0, TimeSpan.Zero);

    public MutableClock(DateTimeOffset? now = null) => UtcNow = now ?? Start;

    /// <inheritdoc />
    public DateTimeOffset UtcNow { get; private set; }

    /// <summary>Moves the clock forward.</summary>
    /// <param name="elapsed">How far.</param>
    public void Advance(TimeSpan elapsed) => UtcNow += elapsed;
}
