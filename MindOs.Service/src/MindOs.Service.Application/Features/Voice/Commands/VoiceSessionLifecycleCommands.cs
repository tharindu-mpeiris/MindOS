using FluentValidation;
using Microsoft.Extensions.Logging;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Agents.Ports;
using MindOs.Service.Application.Features.Voice.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Voice;

namespace MindOs.Service.Application.Features.Voice.Commands;

/*
  The two moves the browser reports after a session starts: the agent joined
  and the conversation is live, and the conversation is over. Both come from
  the browser because it is the one party that knows — the room exists before
  either participant joins, and only the client sees the agent arrive.
*/

/// <summary>Records that the agent joined and audio is flowing.</summary>
/// <param name="SessionId">The voice session.</param>
public sealed record MarkVoiceSessionActiveCommand(Guid SessionId) : ICommand;

/// <summary>Handles <see cref="MarkVoiceSessionActiveCommand"/>.</summary>
internal sealed class MarkVoiceSessionActiveHandler : ICommandHandler<MarkVoiceSessionActiveCommand>
{
    private readonly IVoiceSessionRepository _sessions;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly IDateTimeProvider _clock;

    public MarkVoiceSessionActiveHandler(
        IVoiceSessionRepository sessions,
        IUnitOfWork unitOfWork,
        ICurrentUser currentUser,
        IDateTimeProvider clock)
    {
        _sessions = sessions;
        _unitOfWork = unitOfWork;
        _currentUser = currentUser;
        _clock = clock;
    }

    /// <inheritdoc />
    public async Task<Result> HandleAsync(MarkVoiceSessionActiveCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var loaded = await _sessions.LoadForUserAsync(command.SessionId, _currentUser.RequireUserId(), cancellationToken);
        if (loaded.IsFailure)
        {
            return loaded;
        }

        if (loaded.Value.IsClosed)
        {
            return Result.Failure(VoiceErrors.AlreadyEnded);
        }

        loaded.Value.MarkConnected(_clock.UtcNow);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return Result.Success();
    }
}

/// <summary>Closes a voice session and the conversation it carried.</summary>
/// <param name="SessionId">The voice session.</param>
/// <param name="Reason">Short machine-readable reason, such as <c>user</c> or <c>idle</c>.</param>
public sealed record EndVoiceSessionCommand(Guid SessionId, string? Reason) : ICommand;

/// <summary>Validates <see cref="EndVoiceSessionCommand"/>.</summary>
internal sealed class EndVoiceSessionValidator : AbstractValidator<EndVoiceSessionCommand>
{
    public EndVoiceSessionValidator() =>
        RuleFor(command => command.Reason).MaximumLength(128);
}

/// <summary>Handles <see cref="EndVoiceSessionCommand"/>.</summary>
/// <remarks>
/// Idempotent: ending an already-ended session succeeds. The browser ends a
/// session from several places (a button, the agent saying goodbye, the tab
/// closing) and they can race; the second call must not surface as an error.
/// </remarks>
internal sealed partial class EndVoiceSessionHandler : ICommandHandler<EndVoiceSessionCommand>
{
    private readonly IVoiceSessionRepository _sessions;
    private readonly IAgentSessionRepository _agentSessions;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly IDateTimeProvider _clock;
    private readonly ILogger<EndVoiceSessionHandler> _logger;

    public EndVoiceSessionHandler(
        IVoiceSessionRepository sessions,
        IAgentSessionRepository agentSessions,
        IUnitOfWork unitOfWork,
        ICurrentUser currentUser,
        IDateTimeProvider clock,
        ILogger<EndVoiceSessionHandler> logger)
    {
        _sessions = sessions;
        _agentSessions = agentSessions;
        _unitOfWork = unitOfWork;
        _currentUser = currentUser;
        _clock = clock;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<Result> HandleAsync(EndVoiceSessionCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var loaded = await _sessions.LoadForUserAsync(command.SessionId, _currentUser.RequireUserId(), cancellationToken);
        if (loaded.IsFailure)
        {
            return loaded;
        }

        var session = loaded.Value;
        var closed = await session.CloseWithConversationAsync(
            _agentSessions,
            command.Reason ?? "user",
            _clock.UtcNow,
            cancellationToken);

        if (closed)
        {
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            LogEnded(session.Id, session.EndReason);
        }

        return Result.Success();
    }

    [LoggerMessage(
        EventId = 5001,
        Level = LogLevel.Information,
        Message = "Voice session {VoiceSessionId} ended ({Reason}).")]
    private partial void LogEnded(Guid voiceSessionId, string? reason);
}
