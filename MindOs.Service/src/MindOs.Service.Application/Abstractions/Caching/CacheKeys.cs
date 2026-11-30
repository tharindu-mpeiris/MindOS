namespace MindOs.Service.Application.Abstractions.Caching;

/// <summary>
/// Builds every cache key the service uses.
/// </summary>
/// <remarks>
/// <para>
/// Keys are composed here and nowhere else. The reason is invalidation: a write
/// has to evict the reads it affects, and it can only do that reliably if the
/// prefix it evicts and the key the reader wrote are produced by the same code.
/// Hand-formatted keys at call sites drift, and the failure is silent — stale
/// data, not an exception.
/// </para>
/// <para>
/// Every key is scoped by user id. Nothing user-owned is cached under a key
/// that another user's request could construct.
/// </para>
/// </remarks>
public static class CacheKeys
{
    private const string Separator = ":";

    /// <summary>Prefix covering everything cached for one user.</summary>
    /// <param name="userId">The owning user.</param>
    /// <returns>The prefix, ending in the separator.</returns>
    public static string UserPrefix(Guid userId) =>
        string.Concat("user", Separator, userId.ToString("N"), Separator);

    /// <summary>Prefix covering every cached projection of one mission.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="missionId">The mission.</param>
    /// <returns>The prefix, ending in the separator.</returns>
    public static string MissionPrefix(Guid userId, Guid missionId) =>
        string.Concat(UserPrefix(userId), "mission", Separator, missionId.ToString("N"), Separator);

    /// <summary>Key for a mission's assembled HUD snapshot.</summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="missionId">The mission.</param>
    /// <returns>The cache key.</returns>
    public static string MissionSnapshot(Guid userId, Guid missionId) =>
        MissionPrefix(userId, missionId) + "snapshot";

    /// <summary>Key for a user's mission list.</summary>
    /// <param name="userId">The owning user.</param>
    /// <returns>The cache key.</returns>
    public static string MissionList(Guid userId) => UserPrefix(userId) + "missions";

    /// <summary>Key for a user's configured MCP servers.</summary>
    /// <param name="userId">The owning user.</param>
    /// <returns>The cache key.</returns>
    public static string McpServers(Guid userId) => UserPrefix(userId) + "mcp:servers";

    /// <summary>Key for the tool catalogue visible to a user.</summary>
    /// <param name="userId">The owning user.</param>
    /// <returns>The cache key.</returns>
    public static string ToolCatalogue(Guid userId) => UserPrefix(userId) + "tools";

    /// <summary>Key for a user's settings row.</summary>
    /// <param name="userId">The owning user.</param>
    /// <returns>The cache key.</returns>
    public static string UserSettings(Guid userId) => UserPrefix(userId) + "settings";

    /// <summary>
    /// Key under which a refresh-token family is tracked, so that reusing a
    /// rotated token can be detected and the family revoked.
    /// </summary>
    /// <param name="sessionId">The session the token belongs to.</param>
    /// <returns>The cache key.</returns>
    public static string SessionRefreshFamily(Guid sessionId) =>
        string.Concat("session", Separator, sessionId.ToString("N"), Separator, "refresh");

    /// <summary>
    /// Key holding the last-seen instant for a session, which is what the idle
    /// timeout is measured against.
    /// </summary>
    /// <param name="sessionId">The session.</param>
    /// <returns>The cache key.</returns>
    public static string SessionActivity(Guid sessionId) =>
        string.Concat("session", Separator, sessionId.ToString("N"), Separator, "activity");
}
