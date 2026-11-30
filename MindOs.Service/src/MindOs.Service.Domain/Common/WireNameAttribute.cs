namespace MindOs.Service.Domain.Common;

/// <summary>
/// Overrides the wire name derived for an enum member.
/// </summary>
/// <remarks>
/// Needed where converting the C# identifier would not reproduce the existing
/// contract. <c>OAuth2</c> is the case that forced this to exist: splitting on
/// capitals yields <c>O_AUTH2</c>, not the <c>OAUTH2</c> the client and the old
/// database both use.
/// </remarks>
/// <param name="name">The exact name to put on the wire.</param>
[AttributeUsage(AttributeTargets.Field)]
public sealed class WireNameAttribute(string name) : Attribute
{
    /// <summary>The exact name to put on the wire.</summary>
    public string Name { get; } = name;
}
