using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Voice.Ports;
using MindOs.Service.Infrastructure.Configuration;

namespace MindOs.Service.Infrastructure.Voice;

/// <summary>
/// Issues LiveKit join tokens that also dispatch the voice agent.
/// </summary>
/// <remarks>
/// <para>
/// The agent is dispatched through the token's <c>roomConfig</c> rather than
/// a separate call to LiveKit's dispatch API. The room is created when the
/// browser joins, and the agent is sent in at that moment, so there is no
/// network round trip in the start path and no window in which a room exists
/// without its agent having been requested.
/// </para>
/// <para>
/// The JWT is signed here with <see cref="HMACSHA256"/> rather than through
/// a JWT library. LiveKit's tokens carry nested JSON grants whose shape must
/// be exact, and the local <c>livekit-server --dev</c> secret is shorter than
/// the minimum key size the IdentityModel handlers enforce for HS256, which
/// would make local development impossible. Twenty lines of explicit
/// encoding avoid both problems.
/// </para>
/// </remarks>
internal sealed class LiveKitVoiceTransport : IVoiceTransport
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>The JOSE header is constant for HS256, so it is encoded once.</summary>
    private static readonly string EncodedHeader =
        Base64Url.EncodeToString("""{"alg":"HS256","typ":"JWT"}"""u8);

    private readonly VoiceOptions _options;
    private readonly IDateTimeProvider _clock;

    public LiveKitVoiceTransport(IOptions<VoiceOptions> options, IDateTimeProvider clock)
    {
        _options = options.Value;
        _clock = clock;
    }

    /// <inheritdoc />
    public bool IsConfigured => _options.IsConfigured;

    /// <inheritdoc />
    public VoiceTransportGrant IssueGrant(VoiceGrantRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!IsConfigured)
        {
            throw new InvalidOperationException("The voice transport has no credentials.");
        }

        var now = _clock.UtcNow;
        var expiresAt = now + _options.TokenLifetime;

        var claims = new LiveKitClaims(
            Iss: _options.ApiKey,
            Sub: request.Identity,
            Name: request.DisplayName,
            Nbf: now.ToUnixTimeSeconds(),
            Exp: expiresAt.ToUnixTimeSeconds(),
            Video: new VideoGrant(
                RoomJoin: true,
                Room: request.RoomName,
                CanPublish: true,
                CanSubscribe: true,
                CanPublishData: true),
            RoomConfig: new RoomConfiguration(
                [new RoomAgentDispatch(_options.AgentName, request.AgentMetadata)]));

        return new VoiceTransportGrant(_options.Url, Sign(claims), expiresAt);
    }

    private string Sign(LiveKitClaims claims)
    {
        var payload = Base64Url.EncodeToString(JsonSerializer.SerializeToUtf8Bytes(claims, Json));
        var signingInput = $"{EncodedHeader}.{payload}";

        var signature = HMACSHA256.HashData(
            Encoding.UTF8.GetBytes(_options.ApiSecret),
            Encoding.UTF8.GetBytes(signingInput));

        return $"{signingInput}.{Base64Url.EncodeToString(signature)}";
    }

    // The wire shape LiveKit reads. Web defaults give the camelCase names its
    // protobuf JSON mapping expects (roomJoin, canPublishData, agentName).
    private sealed record LiveKitClaims(
        string Iss,
        string Sub,
        string Name,
        long Nbf,
        long Exp,
        VideoGrant Video,
        RoomConfiguration RoomConfig);

    private sealed record VideoGrant(
        bool RoomJoin,
        string Room,
        bool CanPublish,
        bool CanSubscribe,
        bool CanPublishData);

    private sealed record RoomConfiguration(IReadOnlyList<RoomAgentDispatch> Agents);

    private sealed record RoomAgentDispatch(string AgentName, string Metadata);
}
