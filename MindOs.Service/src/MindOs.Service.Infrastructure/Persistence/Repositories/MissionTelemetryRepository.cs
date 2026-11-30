using Microsoft.EntityFrameworkCore;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Missions;

namespace MindOs.Service.Infrastructure.Persistence.Repositories;

/// <summary>EF Core implementation of <see cref="IMissionTelemetryRepository"/>.</summary>
internal sealed class MissionTelemetryRepository : IMissionTelemetryRepository
{
    private readonly MindOsDbContext _context;

    public MissionTelemetryRepository(MindOsDbContext context) => _context = context;

    /// <inheritdoc />
    public void AddEvent(MissionEvent missionEvent) => _context.MissionEvents.Add(missionEvent);

    /// <inheritdoc />
    public void AddMetricSample(MissionMetricSample sample) =>
        _context.MissionMetricSamples.Add(sample);

    /// <inheritdoc />
    public async Task<IReadOnlyList<MissionEvent>> ListRecentEventsAsync(
        Guid missionId,
        int limit,
        CancellationToken cancellationToken = default) =>
        // Newest first, which is both how the terminal reads and the direction
        // the (mission_id, occurred_at DESC) index is built in.
        await _context.MissionEvents
            .AsNoTracking()
            .Where(entry => entry.MissionId == missionId)
            .OrderByDescending(entry => entry.OccurredAt)
            .Take(limit)
            .ToListAsync(cancellationToken);

    /// <inheritdoc />
    public async Task<IReadOnlyList<MissionMetricSample>> ListRecentSamplesAsync(
        Guid missionId,
        int perKeyLimit,
        CancellationToken cancellationToken = default)
    {
        var samples = new List<MissionMetricSample>(perKeyLimit * 4);

        /*
          One query per gauge rather than one query overall.

          The window has to be per gauge: taking the last N samples across all
          of them would let a frequently-sampled gauge crowd out a rare one and
          leave its sparkline empty. Expressing that in a single statement needs
          a window function and raw SQL; four queries against the
          (mission_id, key, captured_at DESC) index each read a couple of dozen
          rows straight off the index, which is not worth replacing with SQL the
          provider cannot check.
        */
        foreach (var key in Enum.GetValues<MissionMetricKey>())
        {
            var forKey = await _context.MissionMetricSamples
                .AsNoTracking()
                .Where(sample => sample.MissionId == missionId && sample.Key == key)
                .OrderByDescending(sample => sample.CapturedAt)
                .Take(perKeyLimit)
                .ToListAsync(cancellationToken);

            samples.AddRange(forKey);
        }

        return samples;
    }
}
