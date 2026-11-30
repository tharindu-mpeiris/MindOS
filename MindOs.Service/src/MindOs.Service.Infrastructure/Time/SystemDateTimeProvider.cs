using MindOs.Service.Application.Abstractions.Time;

namespace MindOs.Service.Infrastructure.Time;

/// <summary>
/// The real clock, reading UTC from the host.
/// </summary>
/// <remarks>
/// Registered as a singleton. Tests substitute <see cref="IDateTimeProvider"/>
/// rather than using this, which is the whole reason the port exists.
/// </remarks>
public sealed class SystemDateTimeProvider : IDateTimeProvider
{
    /// <inheritdoc />
    public DateTimeOffset UtcNow => DateTimeOffset.UtcNow;
}
