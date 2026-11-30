using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication.Ports;

/// <summary>A freshly issued access token and when it stops working.</summary>
/// <param name="Value">The signed JWT.</param>
/// <param name="ExpiresAt">When it expires.</param>
public sealed record AccessToken(string Value, DateTimeOffset ExpiresAt);

/// <summary>
/// A freshly issued refresh token, and the hash that is stored in its place.
/// </summary>
/// <remarks>
/// Returned as a pair because the caller needs both and they must not drift:
/// the plaintext goes to the client once and is never persisted, the hash is
/// persisted and never leaves the server.
/// </remarks>
/// <param name="Value">The opaque token handed to the client.</param>
/// <param name="Hash">Hex-encoded SHA-256 of <paramref name="Value"/>.</param>
public sealed record RefreshToken(string Value, string Hash);

/// <summary>Issues and hashes the tokens a session is built from.</summary>
public interface ITokenService
{
    /// <summary>Issues a signed access token for a user and session.</summary>
    /// <param name="user">The signed-in user.</param>
    /// <param name="sessionId">
    /// The session the token belongs to, carried as a claim so a request can be
    /// tied back to a session without a database read.
    /// </param>
    /// <returns>The token.</returns>
    AccessToken IssueAccessToken(User user, Guid sessionId);

    /// <summary>
    /// Generates a cryptographically random refresh token and its hash.
    /// </summary>
    /// <returns>The token and its hash.</returns>
    RefreshToken IssueRefreshToken();

    /// <summary>
    /// Hashes a refresh token presented by a client, so it can be compared
    /// against the stored hash.
    /// </summary>
    /// <param name="refreshToken">The presented token.</param>
    /// <returns>The hex-encoded SHA-256 hash.</returns>
    string HashRefreshToken(string refreshToken);

    /// <summary>Generates a verification token and its hash.</summary>
    /// <returns>The token and its hash.</returns>
    RefreshToken IssueVerificationToken();
}
