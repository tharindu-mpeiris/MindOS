using MindOs.Service.Application.Features.Agents.Ports;
using MindOs.Service.Application.Features.Voice.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Voice;

namespace MindOs.Service.Application.Features.Voice;

/// <summary>Shared operations over <see cref="IVoiceSessionRepository"/>.</summary>
/// <remarks>
/// Every lifecycle command loads a session the same way, and four different
/// callers close one (the user, the worker, a superseding start and the
/// sweeper). Both are written once here so the ownership check, the error
/// code and the "close the conversation too" rule cannot drift between them.
/// </remarks>
internal static class VoiceSessionRepositoryExtensions
{
    /// <summary>Loads a session, or fails with <see cref="VoiceErrors.NotFound"/>.</summary>
    /// <param name="repository">The repository.</param>
    /// <param name="sessionId">The session.</param>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The session, or the failure.</returns>
    public static async Task<Result<VoiceSession>> LoadForUserAsync(
        this IVoiceSessionRepository repository,
        Guid sessionId,
        Guid userId,
        CancellationToken cancellationToken)
    {
        var session = await repository.FindForUserAsync(sessionId, userId, cancellationToken);

        // Someone else's session is reported as absent, not forbidden:
        // confirming that an id exists is itself a disclosure.
        return session is null
            ? Result.Failure<VoiceSession>(VoiceErrors.NotFound)
            : Result.Success(session);
    }

    /// <summary>
    /// Ends a voice session and the conversation it carried. Does nothing to a
    /// session that has already closed, so the first reason recorded stands.
    /// </summary>
    /// <remarks>Staged only; the caller commits through the unit of work.</remarks>
    /// <param name="session">The session.</param>
    /// <param name="agentSessions">Where the paired conversation lives.</param>
    /// <param name="reason">Short reason code.</param>
    /// <param name="now">Current instant.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns><see langword="true"/> when the session was open and is now closed.</returns>
    public static async Task<bool> CloseWithConversationAsync(
        this VoiceSession session,
        IAgentSessionRepository agentSessions,
        string reason,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        if (session.IsClosed)
        {
            return false;
        }

        session.End(reason, now);

        var conversation = await agentSessions.GetByIdAsync(session.AgentSessionId, cancellationToken);
        conversation?.End(now);

        return true;
    }
}
