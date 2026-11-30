using FluentValidation;
using Microsoft.Extensions.Logging;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Agents.Ports;
using MindOs.Service.Application.Features.Voice.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Voice;

namespace MindOs.Service.Application.Features.Voice.Commands;

/*
  Commands with no signed-in user: the voice worker's reports and the
  abandoned-session sweep.

  They address a session by id alone because the caller is the system, not a
  person. The ownership check the user-facing commands make is replaced by the
  internal-token check at the endpoint, which is what admits the worker.
*/

/// <summary>Folds one finished agent reply into the session's counters.</summary>
/// <param name="SessionId">The voice session.</param>
/// <param name="FirstAudioMs">
/// End of the user's speech to the first audio of the reply, when measured.
/// A greeting has no user turn before it, so it has none.
/// </param>
/// <param name="Interrupted">Whether the user spoke over the reply.</param>
public sealed record RecordVoiceTurnCommand(Guid SessionId, int? FirstAudioMs, bool Interrupted) : ICommand;

/// <summary>Validates <see cref="RecordVoiceTurnCommand"/>.</summary>
internal sealed class RecordVoiceTurnValidator : AbstractValidator<RecordVoiceTurnCommand>
{
    public RecordVoiceTurnValidator() =>
        // A reply slower than two minutes is a measurement fault, and letting
        // it into the running mean would distort the figure for the session.
        RuleFor(command => command.FirstAudioMs).InclusiveBetween(0, 120_000);
}

/// <summary>Handles <see cref="RecordVoiceTurnCommand"/>.</summary>
/// <remarks>
/// A report for a closed or unknown session succeeds and changes nothing: the
/// worker reports asynchronously and can trail the session's end by a moment,
/// and a failure it cannot act on would only add noise to its logs.
/// </remarks>
internal sealed class RecordVoiceTurnHandler : ICommandHandler<RecordVoiceTurnCommand>
{
    private readonly IVoiceSessionRepository _sessions;
    private readonly IUnitOfWork _unitOfWork;

    public RecordVoiceTurnHandler(IVoiceSessionRepository sessions, IUnitOfWork unitOfWork)
    {
        _sessions = sessions;
        _unitOfWork = unitOfWork;
    }

    /// <inheritdoc />
    public async Task<Result> HandleAsync(RecordVoiceTurnCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var session = await _sessions.GetByIdAsync(command.SessionId, cancellationToken);
        if (session is null || session.IsClosed)
        {
            return Result.Success();
        }

        session.RecordTurn(command.FirstAudioMs, command.Interrupted);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return Result.Success();
    }
}

/// <summary>Closes a session on the worker's word, such as when the room shuts down.</summary>
/// <param name="SessionId">The voice session.</param>
/// <param name="Reason">Short reason code from the worker.</param>
public sealed record CloseVoiceSessionCommand(Guid SessionId, string Reason) : ICommand;

/// <summary>Validates <see cref="CloseVoiceSessionCommand"/>.</summary>
internal sealed class CloseVoiceSessionValidator : AbstractValidator<CloseVoiceSessionCommand>
{
    public CloseVoiceSessionValidator() =>
        RuleFor(command => command.Reason).NotEmpty().MaximumLength(128);
}

/// <summary>Handles <see cref="CloseVoiceSessionCommand"/>.</summary>
/// <remarks>
/// The worker is the most reliable reporter of an ending — it sees the room
/// close even when the tab vanished without a word — so its report closes the
/// session whether or not the browser already did. Idempotent like the
/// browser's own end.
/// </remarks>
internal sealed class CloseVoiceSessionHandler : ICommandHandler<CloseVoiceSessionCommand>
{
    private readonly IVoiceSessionRepository _sessions;
    private readonly IAgentSessionRepository _agentSessions;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IDateTimeProvider _clock;

    public CloseVoiceSessionHandler(
        IVoiceSessionRepository sessions,
        IAgentSessionRepository agentSessions,
        IUnitOfWork unitOfWork,
        IDateTimeProvider clock)
    {
        _sessions = sessions;
        _agentSessions = agentSessions;
        _unitOfWork = unitOfWork;
        _clock = clock;
    }

    /// <inheritdoc />
    public async Task<Result> HandleAsync(CloseVoiceSessionCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var session = await _sessions.GetByIdAsync(command.SessionId, cancellationToken);
        if (session is null)
        {
            return Result.Failure(VoiceErrors.NotFound);
        }

        if (await session.CloseWithConversationAsync(_agentSessions, command.Reason, _clock.UtcNow, cancellationToken))
        {
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        return Result.Success();
    }
}

/// <summary>
/// Closes sessions whose end was never reported.
/// </summary>
/// <param name="ConnectingStartedBefore">
/// Sessions still connecting that started before this were abandoned mid-start.
/// </param>
/// <param name="OpenStartedBefore">
/// Sessions of any open status that started before this outlived any real conversation.
/// </param>
/// <returns>How many sessions were closed.</returns>
public sealed record CloseAbandonedVoiceSessionsCommand(
    DateTimeOffset ConnectingStartedBefore,
    DateTimeOffset OpenStartedBefore) : ICommand<int>;

/// <summary>Handles <see cref="CloseAbandonedVoiceSessionsCommand"/>.</summary>
/// <remarks>
/// Bounded per run so one sweep after a long outage cannot hold a transaction
/// over thousands of rows; the next run picks up where this one stopped.
/// </remarks>
internal sealed partial class CloseAbandonedVoiceSessionsHandler
    : ICommandHandler<CloseAbandonedVoiceSessionsCommand, int>
{
    /// <summary>Most sessions closed in one run.</summary>
    internal const int BatchSize = 200;

    private readonly IVoiceSessionRepository _sessions;
    private readonly IAgentSessionRepository _agentSessions;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IDateTimeProvider _clock;
    private readonly ILogger<CloseAbandonedVoiceSessionsHandler> _logger;

    public CloseAbandonedVoiceSessionsHandler(
        IVoiceSessionRepository sessions,
        IAgentSessionRepository agentSessions,
        IUnitOfWork unitOfWork,
        IDateTimeProvider clock,
        ILogger<CloseAbandonedVoiceSessionsHandler> logger)
    {
        _sessions = sessions;
        _agentSessions = agentSessions;
        _unitOfWork = unitOfWork;
        _clock = clock;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<Result<int>> HandleAsync(
        CloseAbandonedVoiceSessionsCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var stale = await _sessions.ListAbandonedAsync(
            command.ConnectingStartedBefore,
            command.OpenStartedBefore,
            BatchSize,
            cancellationToken);

        if (stale.Count == 0)
        {
            return Result.Success(0);
        }

        var now = _clock.UtcNow;
        var closed = 0;

        foreach (var session in stale)
        {
            if (await session.CloseWithConversationAsync(_agentSessions, "abandoned", now, cancellationToken))
            {
                closed++;
            }
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        LogSwept(closed);

        return Result.Success(closed);
    }

    [LoggerMessage(
        EventId = 5002,
        Level = LogLevel.Information,
        Message = "Closed {Count} abandoned voice sessions.")]
    private partial void LogSwept(int count);
}
