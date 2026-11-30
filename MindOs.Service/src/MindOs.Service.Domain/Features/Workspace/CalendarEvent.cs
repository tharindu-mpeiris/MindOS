using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Workspace;

/// <summary>
/// An entry on the user's calendar.
/// </summary>
public sealed class CalendarEvent : AggregateRoot<Guid>, IAuditableEntity
{
    private CalendarEvent(
        Guid id,
        Guid userId,
        string title,
        DateTimeOffset startAt,
        DateTimeOffset endAt,
        bool allDay)
        : base(id)
    {
        UserId = userId;
        Title = title;
        StartAt = startAt;
        EndAt = endAt;
        AllDay = allDay;
        Metadata = "{}";
    }

    /// <summary>For EF Core materialisation only.</summary>
    private CalendarEvent()
    {
        Title = string.Empty;
        Metadata = "{}";
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>What the entry is.</summary>
    public string Title { get; private set; }

    /// <summary>Optional detail.</summary>
    public string? Description { get; private set; }

    /// <summary>Where it happens.</summary>
    public string? Location { get; private set; }

    /// <summary>When it starts.</summary>
    public DateTimeOffset StartAt { get; private set; }

    /// <summary>When it ends.</summary>
    public DateTimeOffset EndAt { get; private set; }

    /// <summary>Whether it occupies the whole day rather than a time range.</summary>
    public bool AllDay { get; private set; }

    /// <summary>
    /// Display colour, as supplied by the user or a synced source.
    /// </summary>
    /// <remarks>
    /// The one place in the domain where a colour is stored, because a calendar
    /// colour is the user's own categorisation rather than a state the UI is
    /// classifying. Everything else returns an enum and lets the client pick.
    /// </remarks>
    public string? Color { get; private set; }

    /// <summary>Free-form metadata document, stored as JSONB.</summary>
    public string Metadata { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>How long the entry lasts.</summary>
    public TimeSpan Duration => EndAt - StartAt;

    /// <summary>Creates an entry.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="title">What it is.</param>
    /// <param name="startAt">When it starts.</param>
    /// <param name="endAt">When it ends.</param>
    /// <param name="allDay">Whether it is all day.</param>
    /// <param name="description">Optional detail.</param>
    /// <param name="location">Where it happens.</param>
    /// <param name="color">Display colour.</param>
    /// <returns>The entry, or a validation failure.</returns>
    public static Result<CalendarEvent> Create(
        Guid userId,
        string title,
        DateTimeOffset startAt,
        DateTimeOffset endAt,
        bool allDay,
        string? description,
        string? location,
        string? color)
    {
        if (string.IsNullOrWhiteSpace(title))
        {
            return Result.Failure<CalendarEvent>(
                DomainError.Validation("calendar.title_required", "An event needs a title."));
        }

        if (endAt < startAt)
        {
            return Result.Failure<CalendarEvent>(
                DomainError.Validation("calendar.range_invalid", "An event cannot end before it starts."));
        }

        return Result.Success(new CalendarEvent(Guid.CreateVersion7(), userId, title.Trim(), startAt, endAt, allDay)
        {
            Description = description,
            Location = location,
            Color = color,
        });
    }

    /// <summary>Moves the entry to a new time range.</summary>
    /// <param name="startAt">New start.</param>
    /// <param name="endAt">New end.</param>
    /// <returns>Success, or a validation failure.</returns>
    public Result Reschedule(DateTimeOffset startAt, DateTimeOffset endAt)
    {
        if (endAt < startAt)
        {
            return Result.Failure(
                DomainError.Validation("calendar.range_invalid", "An event cannot end before it starts."));
        }

        StartAt = startAt;
        EndAt = endAt;

        return Result.Success();
    }
}
