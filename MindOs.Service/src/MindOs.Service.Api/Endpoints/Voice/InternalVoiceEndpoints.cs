using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Voice.Commands;
using MindOs.Service.Infrastructure.Configuration;

namespace MindOs.Service.Api.Endpoints.Voice;

/// <summary>
/// The endpoints the voice worker reports to: per-reply statistics and the
/// session ending.
/// </summary>
/// <remarks>
/// <para>
/// Service-to-service, authenticated by a shared secret in the
/// <c>X-Internal-Token</c> header rather than a user's bearer token — the
/// worker acts for no particular user. Kept out of the OpenAPI document, which
/// describes the public surface only.
/// </para>
/// <para>
/// When no secret is configured the routes answer 404, exactly as if they did
/// not exist: an internal surface with no credential must be closed, never open.
/// </para>
/// </remarks>
public static class InternalVoiceEndpoints
{
    /// <summary>The header the worker presents its secret in.</summary>
    public const string TokenHeader = "X-Internal-Token";

    /// <summary>Registers the endpoints.</summary>
    /// <param name="app">The route builder.</param>
    /// <returns>The same builder, for chaining.</returns>
    public static IEndpointRouteBuilder MapInternalVoiceEndpoints(this IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app
            .MapGroup("/api/internal/voice")
            .AllowAnonymous()
            .ExcludeFromDescription()
            .AddEndpointFilter(RequireInternalTokenAsync);

        group.MapPost("/sessions/{id:guid}/turns", RecordTurnAsync);
        group.MapPost("/sessions/{id:guid}/end", CloseAsync);

        return app;
    }

    private static async ValueTask<object?> RequireInternalTokenAsync(
        EndpointFilterInvocationContext context,
        EndpointFilterDelegate next)
    {
        var options = context.HttpContext.RequestServices.GetRequiredService<IOptions<VoiceOptions>>().Value;

        if (!options.AcceptsWorkerReports)
        {
            return Results.NotFound();
        }

        var presented = context.HttpContext.Request.Headers[TokenHeader].ToString();

        // Constant-time: a byte-by-byte comparison that exits early would leak
        // how much of a guessed secret was right through response timing.
        return CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(presented),
            Encoding.UTF8.GetBytes(options.InternalToken))
            ? await next(context)
            : Results.Unauthorized();
    }

    private static async Task<IResult> RecordTurnAsync(
        Guid id,
        RecordVoiceTurnRequest request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var result = await dispatcher.SendAsync(
            new RecordVoiceTurnCommand(id, request.FirstAudioMs, request.Interrupted),
            cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> CloseAsync(
        Guid id,
        CloseVoiceSessionRequest request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var result = await dispatcher.SendAsync(new CloseVoiceSessionCommand(id, request.Reason), cancellationToken);

        return result.ToHttpResult();
    }
}

/// <summary>Body for one finished agent reply.</summary>
/// <param name="FirstAudioMs">End of user speech to first reply audio, when measured.</param>
/// <param name="Interrupted">Whether the user spoke over the reply.</param>
public sealed record RecordVoiceTurnRequest(int? FirstAudioMs, bool Interrupted);

/// <summary>Body for the worker closing a session.</summary>
/// <param name="Reason">Short reason code.</param>
public sealed record CloseVoiceSessionRequest(string Reason);
