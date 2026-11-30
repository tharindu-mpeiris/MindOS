using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Missions.Commands;
using MindOs.Service.Application.Features.Missions.Dtos;
using MindOs.Service.Application.Features.Missions.Queries;
using MindOs.Service.Domain.Constants;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Api.Endpoints.Missions;

/// <summary>
/// The mission endpoints, reproducing the legacy <c>/api/missions</c> surface.
/// </summary>
/// <remarks>
/// Every route is the one the previous API served, so the paths the web client
/// already knows keep working. The bodies are request records rather than the
/// commands themselves: a command carries the mission id from the route, and
/// binding it from the body as well would let the two disagree.
/// </remarks>
public static class MissionEndpoints
{
    /// <summary>Registers the endpoints.</summary>
    /// <param name="app">The route builder.</param>
    /// <returns>The same builder, for chaining.</returns>
    public static IEndpointRouteBuilder MapMissionEndpoints(this IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app
            .MapGroup("/api/missions")
            .WithTags("Missions")
            .RequireAuthorization();

        group.MapGet("/", ListAsync).WithSummary("Lists the user's missions, newest first.");
        group.MapGet("/active", GetActiveAsync).WithSummary("The user's live mission.");
        group.MapGet("/{id:guid}", GetAsync).WithSummary("One mission's full HUD snapshot.");

        group.MapPost("/", CreateAsync).WithSummary("Starts a mission.");
        group.MapPatch("/{id:guid}", UpdateAsync).WithSummary("Edits a mission's header.");
        group.MapDelete("/{id:guid}", DeleteAsync).WithSummary("Deletes a mission.");

        group.MapPost("/{id:guid}/advance", AdvanceAsync)
            .WithSummary("Closes the active phase and opens the next.");

        group.MapPost("/{id:guid}/objectives/{objectiveId:guid}", SetObjectiveAsync)
            .WithSummary("Moves one objective to a new state.");

        group.MapPost("/{id:guid}/signals", SetSignalAsync)
            .WithSummary("Sets a signal, creating it on first use.");

        group.MapPost("/{id:guid}/events", AppendEventAsync)
            .WithSummary("Appends one line to the terminal log.");

        group.MapPost("/{id:guid}/metrics", CaptureMetricAsync)
            .WithSummary("Records one gauge reading.");

        return app;
    }

    private static async Task<IResult> ListAsync(
        IDispatcher dispatcher,
        CancellationToken cancellationToken,
        int limit = PaginationDefaults.DefaultLimit)
    {
        var result = await dispatcher.QueryAsync(new ListMissionsQuery(limit), cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> GetActiveAsync(
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        var result = await dispatcher.QueryAsync(new GetActiveMissionQuery(), cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> GetAsync(
        Guid id,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        var result = await dispatcher.QueryAsync(new GetMissionSnapshotQuery(id), cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> CreateAsync(
        CreateMissionRequest request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var result = await dispatcher.SendAsync(
            new CreateMissionCommand(
                request.Title,
                request.Directive,
                request.Scope,
                request.Accent,
                request.AgentId,
                request.SessionId,
                request.StartImmediately),
            cancellationToken);

        return result.IsSuccess
            ? Results.Created($"/api/missions/{result.Value.Mission.Id}", result.Value)
            : ResultExtensions.Problem(result.Error);
    }

    private static async Task<IResult> UpdateAsync(
        Guid id,
        UpdateMissionRequest request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var result = await dispatcher.SendAsync(
            new UpdateMissionCommand(
                id,
                request.Title,
                request.Directive,
                request.Scope,
                request.Accent,
                request.Status),
            cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> DeleteAsync(
        Guid id,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        var result = await dispatcher.SendAsync(new DeleteMissionCommand(id), cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> AdvanceAsync(
        Guid id,
        AdvanceMissionRequest? request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        // The body is optional: advancing with no payload means "complete the
        // phase", which is what the HUD's own control does.
        var result = await dispatcher.SendAsync(
            new AdvanceMissionCommand(id, request?.Complete ?? true),
            cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> SetObjectiveAsync(
        Guid id,
        Guid objectiveId,
        SetObjectiveStatusRequest request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var result = await dispatcher.SendAsync(
            new SetObjectiveStatusCommand(id, objectiveId, request.Status),
            cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> SetSignalAsync(
        Guid id,
        SetMissionSignalRequest request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var result = await dispatcher.SendAsync(
            new SetMissionSignalCommand(id, request.Key, request.Label, request.Group, request.State),
            cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> AppendEventAsync(
        Guid id,
        AppendMissionEventRequest request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var result = await dispatcher.SendAsync(
            new AppendMissionEventCommand(id, request.Level, request.Tag, request.Text),
            cancellationToken);

        return result.ToHttpResult();
    }

    private static async Task<IResult> CaptureMetricAsync(
        Guid id,
        CaptureMissionMetricRequest request,
        IDispatcher dispatcher,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var result = await dispatcher.SendAsync(
            new CaptureMissionMetricCommand(id, request.Key, request.Value),
            cancellationToken);

        return result.ToHttpResult();
    }
}

/// <summary>Body for starting a mission.</summary>
/// <param name="Title">Short name.</param>
/// <param name="Directive">What the mission is to achieve.</param>
/// <param name="Scope">Operating constraints.</param>
/// <param name="Accent">Six-digit hex colour.</param>
/// <param name="AgentId">Assigned agent.</param>
/// <param name="SessionId">Owning conversation.</param>
/// <param name="StartImmediately">Whether to activate the first phase now.</param>
public sealed record CreateMissionRequest(
    string Title,
    string Directive,
    string? Scope,
    string? Accent,
    Guid? AgentId,
    Guid? SessionId,
    bool StartImmediately = true);

/// <summary>Body for editing a mission's header.</summary>
/// <param name="Title">New title.</param>
/// <param name="Directive">New directive.</param>
/// <param name="Scope">New scope.</param>
/// <param name="Accent">New accent.</param>
/// <param name="Status">A lifecycle move.</param>
public sealed record UpdateMissionRequest(
    string? Title,
    string? Directive,
    string? Scope,
    string? Accent,
    MissionStatus? Status);

/// <summary>Body for advancing the pipeline.</summary>
/// <param name="Complete">
/// <see langword="false"/> marks the active phase skipped rather than done.
/// </param>
public sealed record AdvanceMissionRequest(bool Complete = true);

/// <summary>Body for moving an objective.</summary>
/// <param name="Status">The new state.</param>
public sealed record SetObjectiveStatusRequest(MissionObjectiveStatus Status);

/// <summary>Body for setting a signal.</summary>
/// <param name="Key">Stable identifier within the mission.</param>
/// <param name="Label">Display name.</param>
/// <param name="Group">Which panel renders it.</param>
/// <param name="State">The observed condition.</param>
public sealed record SetMissionSignalRequest(
    string Key,
    string Label,
    MissionSignalGroup Group,
    MissionSignalState State);

/// <summary>Body for appending a log line.</summary>
/// <param name="Level">Severity.</param>
/// <param name="Tag">Short uppercase source tag.</param>
/// <param name="Text">The message.</param>
public sealed record AppendMissionEventRequest(
    MissionLogLevel Level,
    string Tag,
    string Text);

/// <summary>Body for recording a gauge reading.</summary>
/// <param name="Key">Which gauge.</param>
/// <param name="Value">The reading.</param>
public sealed record CaptureMissionMetricRequest(MissionMetricKey Key, double Value);
