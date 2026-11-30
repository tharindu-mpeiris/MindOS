using System.ComponentModel.DataAnnotations;

namespace MindOs.Service.Infrastructure.Configuration;

/// <summary>
/// Which models the service uses.
/// </summary>
/// <remarks>
/// Configuration, not constants. These are the values the legacy schema
/// hard-coded as column defaults and then never updated — <c>gpt-4o-mini</c> on
/// user settings and <c>gpt-5.5</c> on agents and chats, years after the move to
/// Gemini. Nothing failed, because nothing read them; keeping them here means a
/// model change is a configuration change.
/// </remarks>
public sealed class ModelOptions
{
    /// <summary>Configuration section name.</summary>
    public const string SectionName = "Models";

    /// <summary>The conversational model new users and chats start on.</summary>
    [Required(AllowEmptyStrings = false)]
    public string DefaultChatModel { get; init; } = string.Empty;

    /// <summary>The model used for extraction and summarisation.</summary>
    [Required(AllowEmptyStrings = false)]
    public string UtilityModel { get; init; } = string.Empty;

    /// <summary>The embedding model.</summary>
    [Required(AllowEmptyStrings = false)]
    public string EmbeddingModel { get; init; } = string.Empty;
}
