using System.Text.Json;
using FluentValidation;
using Microsoft.Extensions.Logging;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Agents.Ports;
using MindOs.Service.Application.Features.Authentication;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Application.Features.Voice.Dtos;
using MindOs.Service.Application.Features.Voice.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Agents;
using MindOs.Service.Domain.Features.Voice;

namespace MindOs.Service.Application.Features.Voice.Commands;

/// <summary>
/// Opens a voice conversation: a fresh room, the records that track it, and a
/// join token that also dispatches the voice agent into the room.
/// </summary>
/// <param name="Locale">Spoken locale, or null for the default.</param>
/// <param name="TimeZone">IANA time zone of the browser, if it reported one.</param>
public sealed record StartVoiceSessionCommand(string? Locale, string? TimeZone)
    : ICommand<VoiceSessionGrantDto>;

/// <summary>Validates <see cref="StartVoiceSessionCommand"/>.</summary>
/// <remarks>The lengths match the column and BCP 47 / IANA limits.</remarks>
internal sealed class StartVoiceSessionValidator : AbstractValidator<StartVoiceSessionCommand>
{
    public StartVoiceSessionValidator()
    {
        RuleFor(command => command.Locale)
            .MaximumLength(16)
            .Matches("^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$")
            .When(command => command.Locale is not null)
            .WithMessage("The locale must be a language tag, such as en-US.");

        RuleFor(command => command.TimeZone).MaximumLength(64);
    }
}

/// <summary>Handles <see cref="StartVoiceSessionCommand"/>.</summary>
internal sealed partial class StartVoiceSessionHandler
    : ICommandHandler<StartVoiceSessionCommand, VoiceSessionGrantDto>
{
    /// <summary>Name given to the assistant created on a user's first voice session.</summary>
    internal const string DefaultAgentName = "MindOS";

    /// <summary>Prompt the voice agent speaks with; the worker owns its text.</summary>
    internal const string VoicePromptId = "voice.assistant";

    private static readonly JsonSerializerOptions MetadataJson = new(JsonSerializerDefaults.Web);

    private readonly IVoiceTransport _transport;
    private readonly IVoiceSessionRepository _voiceSessions;
    private readonly IAgentRepository _agents;
    private readonly IAgentSessionRepository _agentSessions;
    private readonly IUserRepository _users;
    private readonly UserProvisioningPolicy _provisioning;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUser _currentUser;
    private readonly IDateTimeProvider _clock;
    private readonly ILogger<StartVoiceSessionHandler> _logger;

    public StartVoiceSessionHandler(
        IVoiceTransport transport,
        IVoiceSessionRepository voiceSessions,
        IAgentRepository agents,
        IAgentSessionRepository agentSessions,
        IUserRepository users,
        UserProvisioningPolicy provisioning,
        IUnitOfWork unitOfWork,
        ICurrentUser currentUser,
        IDateTimeProvider clock,
        ILogger<StartVoiceSessionHandler> logger)
    {
        _transport = transport;
        _voiceSessions = voiceSessions;
        _agents = agents;
        _agentSessions = agentSessions;
        _users = users;
        _provisioning = provisioning;
        _unitOfWork = unitOfWork;
        _currentUser = currentUser;
        _clock = clock;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<Result<VoiceSessionGrantDto>> HandleAsync(
        StartVoiceSessionCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        // Checked before anything is written, so an unconfigured server does
        // not accumulate sessions that no one could ever have joined.
        if (!_transport.IsConfigured)
        {
            return Result.Failure<VoiceSessionGrantDto>(VoiceErrors.NotConfigured);
        }

        var userId = _currentUser.RequireUserId();
        var now = _clock.UtcNow;

        await CloseAbandonedSessionsAsync(userId, now, cancellationToken);

        var agent = await EnsureAssistantAsync(userId, cancellationToken);
        if (agent.IsFailure)
        {
            return Result.Failure<VoiceSessionGrantDto>(agent.Error);
        }

        var conversation = AgentSession.Open(userId, agent.Value.Id, SessionModality.Voice, chatId: null, now);
        var voice = VoiceSession.Provision(userId, conversation.Id, VoiceSession.NewRoomName(), command.Locale, now);
        voice.MarkConnecting();

        _agentSessions.Add(conversation);
        _voiceSessions.Add(voice);

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var user = await _users.GetByIdAsync(userId, cancellationToken);
        var identity = $"user-{userId:N}";
        var metadata = new VoiceAgentMetadata(
            voice.Id,
            conversation.Id,
            identity,
            FirstName(user?.Name),
            voice.Locale,
            string.IsNullOrWhiteSpace(command.TimeZone) ? null : command.TimeZone,
            agent.Value.Model);

        var grant = _transport.IssueGrant(new VoiceGrantRequest(
            voice.RoomName,
            identity,
            user?.Name ?? "You",
            JsonSerializer.Serialize(metadata, MetadataJson)));

        LogStarted(voice.Id, userId);

        return Result.Success(new VoiceSessionGrantDto(
            voice.Id,
            grant.Url,
            voice.RoomName,
            identity,
            grant.Token,
            grant.ExpiresAt));
    }

    /// <summary>Closes sessions a closed tab or dropped network left open.</summary>
    private async Task CloseAbandonedSessionsAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        foreach (var stale in await _voiceSessions.ListOpenForUserAsync(userId, cancellationToken))
        {
            await stale.CloseWithConversationAsync(_agentSessions, "superseded", now, cancellationToken);
        }
    }

    /// <summary>
    /// The user's assistant, created on first use.
    /// </summary>
    /// <remarks>
    /// Voice is often the first thing a new user tries, before any agent has
    /// been configured. Creating a sensible default here means the first
    /// session just works instead of failing on a missing row.
    /// </remarks>
    private async Task<Result<Agent>> EnsureAssistantAsync(Guid userId, CancellationToken cancellationToken)
    {
        var existing = await _agents.FindDefaultAssistantAsync(userId, cancellationToken);
        if (existing is not null)
        {
            return Result.Success(existing);
        }

        var created = Agent.Create(userId, DefaultAgentName, AgentKind.Assistant, _provisioning.ChatModel, VoicePromptId);
        if (created.IsSuccess)
        {
            _agents.Add(created.Value);
        }

        return created;
    }

    /// <summary>
    /// The first word of a display name.
    /// </summary>
    /// <remarks>
    /// People are greeted by first name in conversation; "Good morning, Jane"
    /// sounds human where the full "Jane Q. Example" sounds like a form.
    /// </remarks>
    private static string? FirstName(string? name) =>
        string.IsNullOrWhiteSpace(name)
            ? null
            : name.Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries)[0];

    [LoggerMessage(
        EventId = 5000,
        Level = LogLevel.Information,
        Message = "Voice session {VoiceSessionId} started for user {UserId}.")]
    private partial void LogStarted(Guid voiceSessionId, Guid userId);
}
