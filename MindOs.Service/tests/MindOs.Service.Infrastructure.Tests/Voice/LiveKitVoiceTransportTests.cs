using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MindOs.Service.Application.Features.Voice.Ports;
using MindOs.Service.Infrastructure.Configuration;
using MindOs.Service.Infrastructure.Voice;

namespace MindOs.Service.Infrastructure.Tests.Voice;

/// <summary>
/// Covers the LiveKit join token.
/// </summary>
/// <remarks>
/// LiveKit rejects a token whose grant shape is wrong without saying which
/// field, and the failure only shows up as "the agent never joined" in a live
/// session. Pinning the exact claim names and the signature here turns that
/// silent failure into a test failure.
/// </remarks>
public sealed class LiveKitVoiceTransportTests
{
    private static readonly VoiceOptions Configured = new()
    {
        Url = "wss://voice.example",
        ApiKey = "devkey",
        // Deliberately shorter than IdentityModel's HS256 minimum, as the
        // local `livekit-server --dev` secret is.
        ApiSecret = "secret",
        AgentName = "mindos",
        TokenLifetime = TimeSpan.FromMinutes(10),
    };

    private static readonly VoiceGrantRequest Request = new(
        "mindos-voice-room",
        "user-123",
        "Jane Example",
        """{"voiceSessionId":"abc"}""");

    [Fact]
    public void A_grant_carries_the_room_join_grant_and_dispatches_the_agent()
    {
        var clock = new MutableClock();
        var grant = Transport(clock).IssueGrant(Request);

        using var payload = JsonDocument.Parse(DecodeSegment(grant.Token, 1));
        var root = payload.RootElement;

        root.GetProperty("iss").GetString().ShouldBe("devkey");
        root.GetProperty("sub").GetString().ShouldBe("user-123");
        root.GetProperty("name").GetString().ShouldBe("Jane Example");
        root.GetProperty("exp").GetInt64().ShouldBe(clock.UtcNow.AddMinutes(10).ToUnixTimeSeconds());

        var video = root.GetProperty("video");
        video.GetProperty("roomJoin").GetBoolean().ShouldBeTrue();
        video.GetProperty("room").GetString().ShouldBe("mindos-voice-room");
        video.GetProperty("canPublishData").GetBoolean().ShouldBeTrue();

        var dispatch = root.GetProperty("roomConfig").GetProperty("agents")[0];
        dispatch.GetProperty("agentName").GetString().ShouldBe("mindos");
        dispatch.GetProperty("metadata").GetString().ShouldBe("""{"voiceSessionId":"abc"}""");

        grant.Url.ShouldBe("wss://voice.example");
        grant.ExpiresAt.ShouldBe(clock.UtcNow.AddMinutes(10));
    }

    [Fact]
    public void A_grant_is_signed_with_the_api_secret()
    {
        var token = Transport(new MutableClock()).IssueGrant(Request).Token;
        var parts = token.Split('.');

        var expected = HMACSHA256.HashData(
            Encoding.UTF8.GetBytes("secret"),
            Encoding.UTF8.GetBytes($"{parts[0]}.{parts[1]}"));

        parts[2].ShouldBe(Base64Url.EncodeToString(expected));
        Encoding.UTF8.GetString(Base64Url.DecodeFromChars(parts[0])).ShouldContain("\"HS256\"");
    }

    [Fact]
    public void An_unconfigured_transport_says_so_and_refuses_to_sign()
    {
        var transport = new LiveKitVoiceTransport(
            Microsoft.Extensions.Options.Options.Create(new VoiceOptions()),
            new MutableClock());

        transport.IsConfigured.ShouldBeFalse();
        Should.Throw<InvalidOperationException>(() => transport.IssueGrant(Request));
    }

    private static LiveKitVoiceTransport Transport(MutableClock clock) =>
        new(Microsoft.Extensions.Options.Options.Create(Configured), clock);

    private static string DecodeSegment(string token, int index) =>
        Encoding.UTF8.GetString(Base64Url.DecodeFromChars(token.Split('.')[index]));
}
