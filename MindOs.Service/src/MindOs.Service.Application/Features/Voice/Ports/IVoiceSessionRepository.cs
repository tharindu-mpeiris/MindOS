using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Domain.Features.Voice;

namespace MindOs.Service.Application.Features.Voice.Ports;

/// <summary>Write-side access to the <see cref="VoiceSession"/> aggregate.</summary>
public interface IVoiceSessionRepository : IRepository<VoiceSession, Guid>
{
    /// <summary>Loads a session scoped to its owner.</summary>
    /// <remarks>
    /// The owner is a parameter, never read implicitly, so a handler cannot
    /// forget the ownership filter and act on another user's session.
    /// </remarks>
    /// <param name="sessionId">The session.</param>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The session, or <see langword="null"/>.</returns>
    Task<VoiceSession?> FindForUserAsync(
        Guid sessionId,
        Guid userId,
        CancellationToken cancellationToken = default);

    /// <summary>Every session of the user that has not reached a terminal state.</summary>
    /// <remarks>
    /// A closed tab never says goodbye, so open sessions can outlive their
    /// conversation. Starting a new one closes these rather than leaving them
    /// open forever.
    /// </remarks>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The open sessions.</returns>
    Task<IReadOnlyList<VoiceSession>> ListOpenForUserAsync(
        Guid userId,
        CancellationToken cancellationToken = default);

    /// <summary>Open sessions whose end was never reported, oldest first.</summary>
    /// <param name="connectingStartedBefore">
    /// Still-connecting sessions that started before this never had a
    /// conversation.
    /// </param>
    /// <param name="openStartedBefore">Any open session that started before this.</param>
    /// <param name="limit">Maximum rows to return.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The sessions, tracked for update.</returns>
    Task<IReadOnlyList<VoiceSession>> ListAbandonedAsync(
        DateTimeOffset connectingStartedBefore,
        DateTimeOffset openStartedBefore,
        int limit,
        CancellationToken cancellationToken = default);
}
