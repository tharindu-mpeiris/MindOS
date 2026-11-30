using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Authentication;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Infrastructure.Configuration;

namespace MindOs.Service.Infrastructure.Authentication;

/// <summary>
/// Issues signed access tokens and opaque refresh tokens.
/// </summary>
/// <remarks>
/// <para>
/// Access tokens are JWTs so the API can authorise a request without touching
/// the database. Refresh tokens are not: they are opaque random bytes, because
/// a refresh token's only job is to be presented back and matched, and making
/// it a JWT would put claims in a long-lived credential for no benefit.
/// </para>
/// <para>
/// Only the hash of a refresh token is ever stored. The plaintext exists in one
/// response and in the client's cookie, and nowhere else.
/// </para>
/// </remarks>
internal sealed class JwtTokenService : ITokenService
{
    /// <summary>
    /// Bytes of entropy in a refresh token.
    /// </summary>
    /// <remarks>
    /// 256 bits. The token is a bearer credential with a thirty-day life and no
    /// rate limit on presentation, so it is sized to be unguessable rather than
    /// short.
    /// </remarks>
    private const int RefreshTokenBytes = 32;

    private readonly AuthenticationOptions _options;
    private readonly AuthenticationPolicy _policy;
    private readonly IDateTimeProvider _clock;
    private readonly SigningCredentials _signingCredentials;
    private readonly JwtSecurityTokenHandler _handler = new();

    /// <summary>Initialises the token service.</summary>
    /// <param name="options">Issuer, audience and signing key.</param>
    /// <param name="policy">Token lifetimes.</param>
    /// <param name="clock">The clock.</param>
    public JwtTokenService(
        IOptions<AuthenticationOptions> options,
        AuthenticationPolicy policy,
        IDateTimeProvider clock)
    {
        ArgumentNullException.ThrowIfNull(options);

        _options = options.Value;
        _policy = policy;
        _clock = clock;

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_options.SigningKey));
        _signingCredentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
    }

    /// <inheritdoc />
    public AccessToken IssueAccessToken(User user, Guid sessionId)
    {
        ArgumentNullException.ThrowIfNull(user);

        var now = _clock.UtcNow;
        var expiresAt = now.Add(_policy.AccessTokenLifetime);

        Claim[] claims =
        [
            new(MindOsClaimTypes.Subject, user.Id.ToString()),
            new(MindOsClaimTypes.Email, user.Email.Value),
            new(MindOsClaimTypes.Role, EnumWireFormat.ToWire(user.Role)),
            new(MindOsClaimTypes.SessionId, sessionId.ToString()),
            new(
                JwtRegisteredClaimNames.Jti,
                Guid.CreateVersion7().ToString()),
            new(
                JwtRegisteredClaimNames.Iat,
                now.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture),
                ClaimValueTypes.Integer64),
        ];

        var token = new JwtSecurityToken(
            issuer: _options.Issuer,
            audience: _options.Audience,
            claims: claims,
            notBefore: now.UtcDateTime,
            expires: expiresAt.UtcDateTime,
            signingCredentials: _signingCredentials);

        return new AccessToken(_handler.WriteToken(token), expiresAt);
    }

    /// <inheritdoc />
    public RefreshToken IssueRefreshToken() => GenerateOpaqueToken();

    /// <inheritdoc />
    public RefreshToken IssueVerificationToken() => GenerateOpaqueToken();

    /// <inheritdoc />
    public string HashRefreshToken(string refreshToken)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(refreshToken);

        return Hash(refreshToken);
    }

    private static RefreshToken GenerateOpaqueToken()
    {
        var bytes = RandomNumberGenerator.GetBytes(RefreshTokenBytes);

        // Base64url, so the token survives a cookie, a header and a query
        // string without escaping.
        var value = Base64UrlEncoder.Encode(bytes);

        return new RefreshToken(value, Hash(value));
    }

    private static string Hash(string value)
    {
        var digest = SHA256.HashData(Encoding.UTF8.GetBytes(value));

        return Convert.ToHexStringLower(digest);
    }
}

/// <summary>
/// Registered JWT claim names this service writes that are not in
/// <see cref="MindOsClaimTypes"/>.
/// </summary>
internal static class JwtRegisteredClaimNames
{
    /// <summary>Unique token identifier.</summary>
    public const string Jti = "jti";

    /// <summary>When the token was issued, as a Unix timestamp.</summary>
    public const string Iat = "iat";
}
