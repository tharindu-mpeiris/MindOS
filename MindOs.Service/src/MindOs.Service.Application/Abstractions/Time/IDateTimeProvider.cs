namespace MindOs.Service.Application.Abstractions.Time;

/// <summary>
/// The clock, injected rather than read from <see cref="DateTimeOffset.UtcNow"/>
/// so that expiry, decay and elapsed-time logic can be tested without waiting.
/// </summary>
/// <remarks>
/// This matters more here than in most codebases: session idle timeout, token
/// expiry, memory decay scoring and mission phase progress are all clock-driven,
/// and none of them is testable against a static call.
/// </remarks>
public interface IDateTimeProvider
{
    /// <summary>The current instant, in UTC.</summary>
    DateTimeOffset UtcNow { get; }
}
