namespace MindOs.Service.Infrastructure.Authentication;

/// <summary>
/// The claim names this service issues and reads.
/// </summary>
/// <remarks>
/// Short names on purpose. The access token travels on every request and every
/// SignalR frame, so the difference between <c>sid</c> and the full URI form of
/// the same claim is bytes per call.
/// </remarks>
public static class MindOsClaimTypes
{
    /// <summary>The user's id. Standard <c>sub</c>.</summary>
    public const string Subject = "sub";

    /// <summary>The user's email address.</summary>
    public const string Email = "email";

    /// <summary>The user's display name, as the provider supplies it.</summary>
    public const string Name = "name";

    /// <summary>The user's role.</summary>
    public const string Role = "role";

    /// <summary>
    /// The session the token was issued for. Standard <c>sid</c>.
    /// </summary>
    /// <remarks>
    /// Carried so a request can be tied to a session without a database read —
    /// which is what lets the idle-timeout tracker record activity against the
    /// right session for the cost of one Redis write.
    /// </remarks>
    public const string SessionId = "sid";
}
