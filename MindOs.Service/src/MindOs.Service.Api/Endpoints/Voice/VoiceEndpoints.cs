using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Voice.Commands;
using MindOs.Service.Application.Features.Voice.Queries;

namespace MindOs.Service.Api.Endpoints.Voice;

/// <summary>
/// The voice endpoints: whether voice is offered, and the session lifecycle.
/// </summary>
/// <remarks>
/// The conversation itself never passes through here. Audio flows between the
/// browser and the voice agent over the realtime transport; this surface only
/// opens a room, hands out a join token and records how the session ended.
/// </remarks>
public static class VoiceEndpoints
{
    /// <summary>Registers the endpoints.</summary>
    /// <param name="app">The route builder.</param>
    /// <returns>The same builder, for chaining.</returns>
    public static IEndpointRouteBuilder MapVoiceEndpoints(this IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app
            .MapGroup("/api/voice")
            .WithTags("Voice")
            .RequireAuthorization();

        group.MapGet("/", GetAvailabilityAsync).WithSummary("Whether voice can be offered.");

        group.MapPost("/sessions", StartAsync)
            .RequireRateLimiting(VoiceRateLimiting.SessionStartPolicy)
            .WithSummary("Opens a voice session and returns a join token.");

        group.MapPost("/sessions/{id:guid}/active", MarkActiveAsync)
            .WithSummary("Records that the agent joined and the conversation is live.");

        group.MapPost("/sessions/{id:guid}/end", EndAsync)
            .WithSummary("Closes a voice session. Idempotent.");

        return app;
    }

    private static async Task<IResult> GetAvailabilityAsync(
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        var result = await dispatcher.QueryAsync(new GetVoiceAvailabilityQuery(), cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> StartAsync(
        StartVoiceSessionRequest? request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        var result = await dispatcher.SendAsync(
            new StartVoiceSessionCommand(request?.Locale, request?.TimeZone),
            cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> MarkActiveAsync(
        Guid id,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        var result = await dispatcher.SendAsync(new MarkVoiceSessionActiveCommand(id), cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> EndAsync(
        Guid id,
        EndVoiceSessionRequest? request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        var result = await dispatcher.SendAsync(new EndVoiceSessionCommand(id, request?.Reason), cancellationToken);

        return result.ToHttpResult();
    }
}

/// <summary>Body for opening a voice session; every field is optional.</summary>
/// <param name="Locale">Spoken locale, such as <c>en-US</c>.</param>
/// <param name="TimeZone">IANA time zone of the browser.</param>
public sealed record StartVoiceSessionRequest(string? Locale, string? TimeZone);

/// <summary>Body for closing a voice session.</summary>
/// <param name="Reason">Short reason code, such as <c>user</c>, <c>goodbye</c> or <c>idle</c>.</param>
public sealed record EndVoiceSessionRequest(string? Reason);
