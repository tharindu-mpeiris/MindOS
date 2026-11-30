using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Enums;

/// <summary>What a user is permitted to do.</summary>
public enum UserRole
{
    /// <summary>Owns and manages only their own data.</summary>
    User = 0,

    /// <summary>May additionally administer the instance.</summary>
    Admin = 1,
}

/// <summary>How a stored third-party credential authenticates.</summary>
public enum CredentialKind
{
    /// <summary>A static API key.</summary>
    ApiKey = 0,

    /// <summary>A bearer token.</summary>
    Bearer = 1,

    /// <summary>HTTP basic username and password.</summary>
    Basic = 2,

    /// <summary>An OAuth 2.0 grant with refresh.</summary>
    /// <remarks>
    /// Splitting the identifier on capitals would yield <c>O_AUTH2</c>, so the
    /// contract name is stated explicitly.
    /// </remarks>
    [WireName("OAUTH2")]
    OAuth2 = 3,
}

/// <summary>Who performed an audited action.</summary>
public enum AuditActor
{
    /// <summary>A person, acting through the UI or API.</summary>
    User = 0,

    /// <summary>An agent, acting on the user's behalf.</summary>
    Agent = 1,

    /// <summary>The platform itself, with no immediate actor.</summary>
    System = 2,
}
