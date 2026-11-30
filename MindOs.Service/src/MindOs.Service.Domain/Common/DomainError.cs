namespace MindOs.Service.Domain.Common;

/// <summary>
/// A single, serialisable failure: a stable machine-readable
/// <paramref name="Code"/>, a human-readable <paramref name="Message"/>, and a
/// <paramref name="Type"/> that decides the transport status.
/// </summary>
/// <param name="Code">
/// Stable identifier in <c>feature.condition</c> form, for example
/// <c>mission.not_found</c>. Clients branch on this, never on the message, so
/// changing it is a breaking API change.
/// </param>
/// <param name="Message">Human-readable description, safe to show a user.</param>
/// <param name="Type">Classification used to pick the HTTP status.</param>
public sealed record DomainError(string Code, string Message, ErrorType Type)
{
    /// <summary>The absence of an error. Used by successful results.</summary>
    public static readonly DomainError None = new(string.Empty, string.Empty, ErrorType.Failure);

    /// <summary>Creates a <see cref="ErrorType.Validation"/> error.</summary>
    /// <param name="code">Stable error code.</param>
    /// <param name="message">Human-readable description.</param>
    /// <returns>The error.</returns>
    public static DomainError Validation(string code, string message) =>
        new(code, message, ErrorType.Validation);

    /// <summary>Creates a <see cref="ErrorType.NotFound"/> error.</summary>
    /// <param name="code">Stable error code.</param>
    /// <param name="message">Human-readable description.</param>
    /// <returns>The error.</returns>
    public static DomainError NotFound(string code, string message) =>
        new(code, message, ErrorType.NotFound);

    /// <summary>Creates a <see cref="ErrorType.Conflict"/> error.</summary>
    /// <param name="code">Stable error code.</param>
    /// <param name="message">Human-readable description.</param>
    /// <returns>The error.</returns>
    public static DomainError Conflict(string code, string message) =>
        new(code, message, ErrorType.Conflict);

    /// <summary>Creates an <see cref="ErrorType.Unauthorized"/> error.</summary>
    /// <param name="code">Stable error code.</param>
    /// <param name="message">Human-readable description.</param>
    /// <returns>The error.</returns>
    public static DomainError Unauthorized(string code, string message) =>
        new(code, message, ErrorType.Unauthorized);

    /// <summary>Creates a <see cref="ErrorType.Forbidden"/> error.</summary>
    /// <param name="code">Stable error code.</param>
    /// <param name="message">Human-readable description.</param>
    /// <returns>The error.</returns>
    public static DomainError Forbidden(string code, string message) =>
        new(code, message, ErrorType.Forbidden);

    /// <summary>Creates an <see cref="ErrorType.External"/> error.</summary>
    /// <param name="code">Stable error code.</param>
    /// <param name="message">Human-readable description.</param>
    /// <returns>The error.</returns>
    public static DomainError External(string code, string message) =>
        new(code, message, ErrorType.External);

    /// <summary>Creates a <see cref="ErrorType.RateLimited"/> error.</summary>
    /// <param name="code">Stable error code.</param>
    /// <param name="message">Human-readable description.</param>
    /// <returns>The error.</returns>
    public static DomainError RateLimited(string code, string message) =>
        new(code, message, ErrorType.RateLimited);

    /// <summary>Creates a <see cref="ErrorType.Failure"/> error.</summary>
    /// <param name="code">Stable error code.</param>
    /// <param name="message">Human-readable description.</param>
    /// <returns>The error.</returns>
    public static DomainError Failure(string code, string message) =>
        new(code, message, ErrorType.Failure);
}
