using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Application.Features.Missions.Ports;

/// <summary>Write-side access to the <see cref="Mission"/> aggregate.</summary>
public interface IMissionRepository : IRepository<Mission, Guid>
{
    /// <summary>
    /// Loads a mission with its phases, objectives, signals and path graph,
    /// scoped to its owner.
    /// </summary>
    /// <remarks>
    /// The user id is a parameter rather than something the repository reads
    /// from the current request. A query that filters on ownership only when
    /// someone remembers to is one forgotten <c>Where</c> away from serving
    /// another user's mission.
    /// </remarks>
    /// <param name="missionId">The mission.</param>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The mission, or <see langword="null"/>.</returns>
    Task<Mission?> FindForUserAsync(
        Guid missionId,
        Guid userId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Finds the user's running or paused mission, if there is one.
    /// </summary>
    /// <remarks>
    /// What the HUD asks for on connect: it renders one mission and needs to
    /// know which. At most one can be live, which <see cref="HasLiveMissionAsync"/>
    /// enforces on creation.
    /// </remarks>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The mission, or <see langword="null"/>.</returns>
    Task<Mission?> FindLiveForUserAsync(Guid userId, CancellationToken cancellationToken = default);

    /// <summary>Whether the user already has a mission that has not finished.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns><see langword="true"/> when one is live.</returns>
    Task<bool> HasLiveMissionAsync(Guid userId, CancellationToken cancellationToken = default);

    /// <summary>Lists a user's missions, newest first.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="limit">Maximum rows to return.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The missions.</returns>
    Task<IReadOnlyList<Mission>> ListForUserAsync(
        Guid userId,
        int limit,
        CancellationToken cancellationToken = default);
}
