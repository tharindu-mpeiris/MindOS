using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Application.Features.Missions;

/// <summary>
/// Shared lookups over <see cref="IMissionRepository"/>.
/// </summary>
/// <remarks>
/// Every mission command begins by loading the mission and failing with the
/// same not-found error if it is absent or belongs to someone else. Written
/// once here rather than six times, so the ownership check cannot be omitted
/// from one handler and the error code cannot drift between them.
/// </remarks>
internal static class MissionRepositoryExtensions
{
    /// <summary>Loads a mission, or fails with <see cref="MissionErrors.NotFound"/>.</summary>
    /// <param name="repository">The repository.</param>
    /// <param name="missionId">The mission.</param>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The mission, or the failure.</returns>
    public static async Task<Result<Mission>> LoadForUserAsync(
        this IMissionRepository repository,
        Guid missionId,
        Guid userId,
        CancellationToken cancellationToken)
    {
        var mission = await repository.FindForUserAsync(missionId, userId, cancellationToken);

        // A mission that belongs to someone else is reported as absent, not as
        // forbidden: telling a caller that an id exists but is not theirs is
        // itself a disclosure.
        return mission is null
            ? Result.Failure<Mission>(MissionErrors.NotFound)
            : Result.Success(mission);
    }
}
