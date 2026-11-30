using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Missions;

/// <summary>
/// One line in a mission's terminal log.
/// </summary>
/// <remarks>
/// An aggregate root of its own, not a child of <see cref="Mission"/>. The log
/// is append-only and unbounded: a long mission produces thousands of lines, and
/// loading the mission to add one would mean materialising all of them.
/// </remarks>
public sealed class MissionEvent : AggregateRoot<Guid>
{
    /// <summary>Longest source tag accepted.</summary>
    public const int MaxTagLength = 12;

    /// <summary>Longest message accepted.</summary>
    public const int MaxTextLength = 500;

    private MissionEvent(
        Guid id,
        Guid missionId,
        Guid? phaseId,
        MissionLogLevel level,
        string tag,
        string text,
        DateTimeOffset occurredAt)
        : base(id)
    {
        MissionId = missionId;
        PhaseId = phaseId;
        Level = level;
        Tag = tag;
        Text = text;
        OccurredAt = occurredAt;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private MissionEvent()
    {
        Tag = string.Empty;
        Text = string.Empty;
    }

    /// <summary>The mission this line belongs to.</summary>
    public Guid MissionId { get; private set; }

    /// <summary>The phase that produced it, when one was active.</summary>
    public Guid? PhaseId { get; private set; }

    /// <summary>Severity, which the HUD maps to a tone.</summary>
    public MissionLogLevel Level { get; private set; }

    /// <summary>Short uppercase source tag, rendered before the message.</summary>
    public string Tag { get; private set; }

    /// <summary>The message.</summary>
    public string Text { get; private set; }

    /// <summary>When it happened.</summary>
    public DateTimeOffset OccurredAt { get; private set; }

    /// <summary>Appends a log line.</summary>
    /// <param name="missionId">Owning mission.</param>
    /// <param name="phaseId">Active phase, if any.</param>
    /// <param name="level">Severity.</param>
    /// <param name="tag">Source tag.</param>
    /// <param name="text">The message.</param>
    /// <param name="now">Current instant.</param>
    /// <returns>The line, or a validation failure.</returns>
    public static Result<MissionEvent> Create(
        Guid missionId,
        Guid? phaseId,
        MissionLogLevel level,
        string tag,
        string text,
        DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return Result.Failure<MissionEvent>(MissionErrors.EventTextRequired);
        }

        if (text.Length > MaxTextLength)
        {
            return Result.Failure<MissionEvent>(MissionErrors.EventTextTooLong);
        }

        // Truncated rather than rejected: a tag is decoration, and losing a
        // log line because its source name was long would hide the very
        // information the line was written to record.
        var normalizedTag = string.IsNullOrWhiteSpace(tag)
            ? EnumWireFormat.ToWire(MissionLogLevel.Info)
            : tag.Trim().ToUpperInvariant();

        if (normalizedTag.Length > MaxTagLength)
        {
            normalizedTag = normalizedTag[..MaxTagLength];
        }

        return Result.Success(
            new MissionEvent(Guid.CreateVersion7(), missionId, phaseId, level, normalizedTag, text, now));
    }
}
