using Microsoft.Extensions.Logging;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Authentication.Dtos;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication.Commands;

/// <summary>
/// Exchanges a refresh token for a new access token, rotating the refresh
/// token and enforcing the idle timeout.
/// </summary>
/// <param name="RefreshToken">The token presented by the client.</param>
public sealed record RefreshSessionCommand(string RefreshToken) : ICommand<AuthenticationResultDto>;

/// <summary>Handles <see cref="RefreshSessionCommand"/>.</summary>
/// <remarks>
/// The only place a session's continued validity is actually checked. Access
/// tokens are verified by signature alone, so this is where revocation, the
/// absolute expiry and the idle timeout take effect — which is why the access
/// token lifetime is deliberately short.
/// </remarks>
internal sealed partial class RefreshSessionHandler
    : ICommandHandler<RefreshSessionCommand, AuthenticationResultDto>
{
    private readonly IUserSessionRepository _sessions;
    private readonly IUserRepository _users;
    private readonly ITokenService _tokens;
    private readonly ISessionActivityTracker _activity;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IDateTimeProvider _clock;
    private readonly AuthenticationPolicy _policy;
    private readonly ILogger<RefreshSessionHandler> _logger;

    /// <summary>Initialises the handler.</summary>
    /// <param name="sessions">Session repository.</param>
    /// <param name="users">User repository.</param>
    /// <param name="tokens">Token service.</param>
    /// <param name="activity">Idle-timeout activity tracker.</param>
    /// <param name="unitOfWork">Transactional boundary.</param>
    /// <param name="clock">The clock.</param>
    /// <param name="policy">Session and token lifetimes.</param>
    /// <param name="logger">Log sink.</param>
    public RefreshSessionHandler(
        IUserSessionRepository sessions,
        IUserRepository users,
        ITokenService tokens,
        ISessionActivityTracker activity,
        IUnitOfWork unitOfWork,
        IDateTimeProvider clock,
        AuthenticationPolicy policy,
        ILogger<RefreshSessionHandler> logger)
    {
        _sessions = sessions;
        _users = users;
        _tokens = tokens;
        _activity = activity;
        _unitOfWork = unitOfWork;
        _clock = clock;
        _policy = policy;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<Result<AuthenticationResultDto>> HandleAsync(
        RefreshSessionCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        if (string.IsNullOrWhiteSpace(command.RefreshToken))
        {
            return Result.Failure<AuthenticationResultDto>(IdentityErrors.RefreshTokenInvalid);
        }

        var presentedHash = _tokens.HashRefreshToken(command.RefreshToken);
        var session = await _sessions.FindByRefreshTokenHashAsync(presentedHash, cancellationToken);

        if (session is null)
        {
            // Unknown token. Reported the same way as every other refusal
            // below: telling a caller which of these it hit tells an attacker
            // the same thing.
            return Result.Failure<AuthenticationResultDto>(IdentityErrors.RefreshTokenInvalid);
        }

        var now = _clock.UtcNow;

        if (session.IsReplayOf(presentedHash))
        {
            // The token was already rotated away from, so two parties hold one
            // family. Which of them is genuine cannot be determined, so the
            // session goes and both have to sign in again.
            session.Revoke(now, SessionRevocationReason.TokenReuseDetected);

            await _unitOfWork.SaveChangesAsync(cancellationToken);
            await _activity.ClearAsync(session.Id, cancellationToken);

            LogTokenReuse(session.Id, session.UserId);

            return Result.Failure<AuthenticationResultDto>(IdentityErrors.RefreshTokenInvalid);
        }

        // Cached activity wins while present; the stored value is the fallback
        // after a cache loss or a restart.
        var lastSeen = await _activity.GetLastSeenAsync(session.Id, cancellationToken);

        if (lastSeen is not null)
        {
            session.Touch(lastSeen.Value);
        }

        var inactiveReason = session.GetInactiveReason(now, _policy.IdleTimeout);

        if (inactiveReason is not null)
        {
            if (!session.IsRevoked)
            {
                session.Revoke(now, inactiveReason.Value);
                await _unitOfWork.SaveChangesAsync(cancellationToken);
            }

            await _activity.ClearAsync(session.Id, cancellationToken);
            LogSessionEnded(session.Id, inactiveReason.Value);

            // Idle timeout is the one refusal that is explained, because the UI
            // tells the user why they were signed out.
            return Result.Failure<AuthenticationResultDto>(
                inactiveReason.Value == SessionRevocationReason.IdleTimeout
                    ? IdentityErrors.SessionIdleTimeout
                    : IdentityErrors.SessionNotActive);
        }

        var user = await _users.FindByIdAsync(session.UserId, cancellationToken);

        if (user is null)
        {
            // The user was deleted while the session was live.
            session.Revoke(now, SessionRevocationReason.RevokedByAdministrator);
            await _unitOfWork.SaveChangesAsync(cancellationToken);

            return Result.Failure<AuthenticationResultDto>(IdentityErrors.SessionNotActive);
        }

        var refreshToken = _tokens.IssueRefreshToken();
        session.RotateRefreshToken(refreshToken.Hash, now);

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await _activity.TouchAsync(session.Id, now, cancellationToken);

        var accessToken = _tokens.IssueAccessToken(user, session.Id);

        return Result.Success(new AuthenticationResultDto(
            accessToken.Value,
            accessToken.ExpiresAt,
            refreshToken.Value,
            session.Id,
            CurrentUserMapper.ToDto(user),
            new SessionStatusDto(
                session.LastSeenAt,
                _policy.IdleTimeout,
                _policy.IdleWarningLeadTime,
                session.ExpiresAt)));
    }

    [LoggerMessage(
        EventId = 2100,
        Level = LogLevel.Warning,
        Message = "Refresh token replay detected on session {SessionId} for user {UserId}; session revoked.")]
    private partial void LogTokenReuse(Guid sessionId, Guid userId);

    [LoggerMessage(
        EventId = 2101,
        Level = LogLevel.Information,
        Message = "Session {SessionId} ended: {Reason}.")]
    private partial void LogSessionEnded(Guid sessionId, SessionRevocationReason reason);
}
