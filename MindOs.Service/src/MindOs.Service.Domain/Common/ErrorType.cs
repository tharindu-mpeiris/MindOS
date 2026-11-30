namespace MindOs.Service.Domain.Common;

/// <summary>
/// Classifies a <see cref="DomainError"/> so one failure can be translated into the
/// right transport status in exactly one place.
/// </summary>
/// <remarks>
/// This is what replaces throwing framework exceptions from the domain. The
/// legacy Nest API mapped its <c>DomainError</c> subclasses to HTTP codes in a
/// single exception filter; this enum preserves that design, so adding a
/// failure mode never means touching the API layer.
/// </remarks>
public enum ErrorType
{
    /// <summary>An unexpected failure. Maps to 500.</summary>
    Failure = 0,

    /// <summary>Input failed validation. Maps to 400.</summary>
    Validation = 1,

    /// <summary>The requested resource does not exist. Maps to 404.</summary>
    NotFound = 2,

    /// <summary>The request conflicts with current state. Maps to 409.</summary>
    Conflict = 3,

    /// <summary>No or invalid credentials. Maps to 401.</summary>
    Unauthorized = 4,

    /// <summary>Authenticated but not permitted. Maps to 403.</summary>
    Forbidden = 5,

    /// <summary>A dependency refused or failed the call. Maps to 502.</summary>
    External = 6,

    /// <summary>A quota or rate limit was exhausted. Maps to 429.</summary>
    RateLimited = 7,
}
