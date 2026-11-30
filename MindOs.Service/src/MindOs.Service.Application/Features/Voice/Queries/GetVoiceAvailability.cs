using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Voice.Dtos;
using MindOs.Service.Application.Features.Voice.Ports;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Features.Voice.Queries;

/// <summary>Whether voice can be offered to the client.</summary>
/// <remarks>
/// Not cached: it reads one in-memory flag, which is cheaper than a cache
/// round trip.
/// </remarks>
public sealed record GetVoiceAvailabilityQuery : IQuery<VoiceAvailabilityDto>;

/// <summary>Handles <see cref="GetVoiceAvailabilityQuery"/>.</summary>
internal sealed class GetVoiceAvailabilityHandler : IQueryHandler<GetVoiceAvailabilityQuery, VoiceAvailabilityDto>
{
    private readonly IVoiceTransport _transport;

    public GetVoiceAvailabilityHandler(IVoiceTransport transport) => _transport = transport;

    /// <inheritdoc />
    public Task<Result<VoiceAvailabilityDto>> HandleAsync(
        GetVoiceAvailabilityQuery query,
        CancellationToken cancellationToken) =>
        Task.FromResult(Result.Success(new VoiceAvailabilityDto(_transport.IsConfigured)));
}
