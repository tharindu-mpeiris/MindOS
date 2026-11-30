using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Identity;

/// <summary>
/// Per-user preferences, one row per user.
/// </summary>
/// <remarks>
/// Part of the <see cref="User"/> aggregate. Created with the user so that no
/// code path has to cope with a user that has no settings row — the legacy
/// schema allowed that, and every reader had to default around it.
/// </remarks>
public sealed class UserSettings : Entity<Guid>, IAuditableEntity
{
    /// <summary>Theme value meaning "follow the operating system".</summary>
    public const string SystemTheme = "system";

    /// <summary>Default interface locale.</summary>
    public const string DefaultLocale = "en";

    private UserSettings(Guid id, Guid userId, string chatModel)
        : base(id)
    {
        UserId = userId;
        ChatModel = chatModel;
        Theme = SystemTheme;
        Locale = DefaultLocale;
        Preferences = "{}";
    }

    /// <summary>For EF Core materialisation only.</summary>
    private UserSettings()
    {
        Theme = SystemTheme;
        Locale = DefaultLocale;
        ChatModel = string.Empty;
        Preferences = "{}";
    }

    /// <summary>The user these settings belong to.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Interface theme: <c>system</c>, <c>light</c> or <c>dark</c>.</summary>
    /// <remarks>
    /// Mission Control is dark-only today, so this is carried for the other
    /// surfaces and for future use rather than being read by the HUD.
    /// </remarks>
    public string Theme { get; private set; }

    /// <summary>Interface locale.</summary>
    public string Locale { get; private set; }

    /// <summary>
    /// The conversational model this user's turns run on.
    /// </summary>
    /// <remarks>
    /// Seeded from configuration rather than a hard-coded literal. The legacy
    /// column still defaults to <c>gpt-4o-mini</c> in the database, years after
    /// the project moved to Gemini — a default nobody updated because nothing
    /// failed when it was wrong.
    /// </remarks>
    public string ChatModel { get; private set; }

    /// <summary>Free-form preference document, stored as JSONB.</summary>
    public string Preferences { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Creates the default settings for a new user.</summary>
    /// <param name="userId">The user.</param>
    /// <param name="defaultChatModel">
    /// The configured default model, supplied by the caller so the domain holds
    /// no model name of its own.
    /// </param>
    /// <returns>The settings.</returns>
    internal static UserSettings CreateDefault(Guid userId, string defaultChatModel) =>
        new(Guid.CreateVersion7(), userId, defaultChatModel);

    /// <summary>Applies a preference change.</summary>
    /// <param name="theme">New theme, or null to leave unchanged.</param>
    /// <param name="locale">New locale, or null to leave unchanged.</param>
    /// <param name="chatModel">New model, or null to leave unchanged.</param>
    /// <param name="preferences">New preference document, or null to leave unchanged.</param>
    public void Update(string? theme, string? locale, string? chatModel, string? preferences)
    {
        if (!string.IsNullOrWhiteSpace(theme))
        {
            Theme = theme;
        }

        if (!string.IsNullOrWhiteSpace(locale))
        {
            Locale = locale;
        }

        if (!string.IsNullOrWhiteSpace(chatModel))
        {
            ChatModel = chatModel;
        }

        if (!string.IsNullOrWhiteSpace(preferences))
        {
            Preferences = preferences;
        }
    }
}
