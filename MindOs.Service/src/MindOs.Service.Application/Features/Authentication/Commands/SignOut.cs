using Microsoft.Extensions.Logging;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication.Commands;

/// <summary>
/// Ends a session.
/// </summary>
/// <param name="SessionId">The session to end.</param>
/// <param name="EverywhereElse">
/// When true, also ends every other session the user has — the "sign out of all
/// devices" action.
/// </param>
public sealed record SignOutCommand(Guid SessionId, bool EverywhereElse = false) : ICommand;

/// <summary>Handles <see cref="SignOutCommand"/>.</summary>
internal sealed partial class SignOutHandler : ICommandHandler<SignOutCommand>
{
    private readonly IUserSessionRepository _sessions;
    private readonly ISessionActivityTracker _activity;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IDateTimeProvider _clock;
    private readonly ILogger<SignOutHandler> _logger;

    /// <summary>Initialises the handler.</summary>
    /// <param name="sessions">Session repository.</param>
    /// <param name="activity">Idle-timeout activity tracker.</param>
    /// <param name="unitOfWork">Transactional boundary.</param>
    /// <param name="clock">The clock.</param>
    /// <param name="logger">Log sink.</param>
    public SignOutHandler(
        IUserSessionRepository sessions,
        ISessionActivityTracker activity,
        IUnitOfWork unitOfWork,
        IDateTimeProvider clock,
        ILogger<SignOutHandler> logger)
    {
        _sessions = sessions;
        _activity = activity;
        _unitOfWork = unitOfWork;
        _clock = clock;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<Result> HandleAsync(SignOutCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var session = await _sessions.GetByIdAsync(command.SessionId, cancellationToken);

        // Signing out of a session that is already gone is the outcome the
        // caller wanted, so it succeeds rather than reporting not-found.
        if (session is null)
        {
            return Result.Success();
        }

        var now = _clock.UtcNow;

        session.Revoke(now, SessionRevocationReason.SignedOut);

        if (command.EverywhereElse)
        {
            var revoked = await _sessions.RevokeAllAsync(
                session.UserId,
                SessionRevocationReason.SignedOut,
                exceptSessionId: session.Id,
                cancellationToken);

            LogSignedOutEverywhere(session.UserId, revoked);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await _activity.ClearAsync(session.Id, cancellationToken);

        LogSignedOut(session.UserId, session.Id);

        return Result.Success();
    }

    [LoggerMessage(
        EventId = 2200,
        Level = LogLevel.Information,
        Message = "User {UserId} signed out of session {SessionId}.")]
    private partial void LogSignedOut(Guid userId, Guid sessionId);

    [LoggerMessage(
        EventId = 2201,
        Level = LogLevel.Information,
        Message = "User {UserId} signed out of {RevokedCount} other session(s).")]
    private partial void LogSignedOutEverywhere(Guid userId, int revokedCount);
}
