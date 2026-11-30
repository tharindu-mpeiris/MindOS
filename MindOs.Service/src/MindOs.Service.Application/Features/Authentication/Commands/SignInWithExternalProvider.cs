using Microsoft.Extensions.Logging;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Authentication.Dtos;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication.Commands;

/// <summary>
/// Completes a sign-in once an external provider has authenticated the user.
/// </summary>
/// <remarks>
/// The OAuth exchange itself happens in the API layer; by the time this command
/// is dispatched the provider's claims are already verified. This step is the
/// domain half: find or create the user, link the account, open a session and
/// issue tokens.
/// </remarks>
/// <param name="Identity">The claims the provider asserted.</param>
/// <param name="Client">Where the request came from.</param>
public sealed record SignInWithExternalProviderCommand(
    ExternalIdentity Identity,
    ClientFingerprint Client) : ICommand<AuthenticationResultDto>;

/// <summary>Handles <see cref="SignInWithExternalProviderCommand"/>.</summary>
internal sealed partial class SignInWithExternalProviderHandler
    : ICommandHandler<SignInWithExternalProviderCommand, AuthenticationResultDto>
{
    private readonly IUserRepository _users;
    private readonly IUserSessionRepository _sessions;
    private readonly ITokenService _tokens;
    private readonly ISessionActivityTracker _activity;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IDateTimeProvider _clock;
    private readonly AuthenticationPolicy _policy;
    private readonly UserProvisioningPolicy _provisioning;
    private readonly ILogger<SignInWithExternalProviderHandler> _logger;

    /// <summary>Initialises the handler.</summary>
    /// <param name="users">User repository.</param>
    /// <param name="sessions">Session repository.</param>
    /// <param name="tokens">Token service.</param>
    /// <param name="activity">Idle-timeout activity tracker.</param>
    /// <param name="unitOfWork">Transactional boundary.</param>
    /// <param name="clock">The clock.</param>
    /// <param name="policy">Session and token lifetimes.</param>
    /// <param name="provisioning">Defaults for a newly created user.</param>
    /// <param name="logger">Log sink.</param>
    public SignInWithExternalProviderHandler(
        IUserRepository users,
        IUserSessionRepository sessions,
        ITokenService tokens,
        ISessionActivityTracker activity,
        IUnitOfWork unitOfWork,
        IDateTimeProvider clock,
        AuthenticationPolicy policy,
        UserProvisioningPolicy provisioning,
        ILogger<SignInWithExternalProviderHandler> logger)
    {
        _users = users;
        _sessions = sessions;
        _tokens = tokens;
        _activity = activity;
        _unitOfWork = unitOfWork;
        _clock = clock;
        _policy = policy;
        _provisioning = provisioning;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<Result<AuthenticationResultDto>> HandleAsync(
        SignInWithExternalProviderCommand command,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var identity = command.Identity;

        if (string.IsNullOrWhiteSpace(identity.Email))
        {
            LogMissingEmail(identity.Provider);
            return Result.Failure<AuthenticationResultDto>(IdentityErrors.ExternalEmailMissing);
        }

        var email = Email.Create(identity.Email);

        if (email.IsFailure)
        {
            return Result.Failure<AuthenticationResultDto>(
                IdentityErrors.ExternalEmailInvalid(email.Error.Message));
        }

        var now = _clock.UtcNow;

        var resolved = await ResolveUserAsync(identity, email.Value, cancellationToken);

        if (resolved.IsFailure)
        {
            return Result.Failure<AuthenticationResultDto>(resolved.Error);
        }

        var user = resolved.Value;

        user.RecordSignIn(
            identity.Provider,
            identity.ExternalId,
            identity.AccessToken,
            identity.RefreshToken,
            identity.IdToken,
            identity.AccessTokenExpiresAt,
            identity.RefreshTokenExpiresAt,
            identity.Scope);

        // Profile fields are refreshed from the provider on every sign-in: it
        // is the only moment a changed display name or avatar reaches us.
        user.UpdateProfile(identity.Name, identity.Image);

        var refreshToken = _tokens.IssueRefreshToken();

        var session = UserSession.Open(
            user.Id,
            refreshToken.Hash,
            now,
            _policy.SessionAbsoluteLifetime,
            command.Client.IpAddress,
            command.Client.UserAgent);

        _sessions.Add(session);

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await _activity.TouchAsync(session.Id, now, cancellationToken);

        LogSignedIn(user.Id, identity.Provider, session.Id);

        var accessToken = _tokens.IssueAccessToken(user, session.Id);

        return Result.Success(new AuthenticationResultDto(
            accessToken.Value,
            accessToken.ExpiresAt,
            refreshToken.Value,
            session.Id,
            CurrentUserMapper.ToDto(user),
            new SessionStatusDto(
                session.LastSeenAt,
                _policy.IdleTimeout,
                _policy.IdleWarningLeadTime,
                session.ExpiresAt)));
    }

    /// <summary>
    /// Finds the user this sign-in belongs to, or creates one.
    /// </summary>
    /// <remarks>
    /// Only the subject match is unconditional. Every path keyed on the address
    /// — linking or provisioning — needs a verified address, because whoever
    /// controls an unverified one could otherwise claim the account it names.
    /// </remarks>
    private async Task<Result<User>> ResolveUserAsync(
        ExternalIdentity identity,
        Email email,
        CancellationToken cancellationToken)
    {
        // Subject first: the stable identifier, and the normal path for a
        // returning user.
        var existing = await _users.FindByExternalAccountAsync(
            identity.Provider,
            identity.ExternalId,
            cancellationToken);

        if (existing is not null)
        {
            return existing;
        }

        if (!identity.EmailVerified)
        {
            LogUnverifiedEmailRefused(identity.Provider);
            return Result.Failure<User>(IdentityErrors.ExternalEmailUnverified);
        }

        // Then by address, so signing in with a second provider on an address
        // that already has an account links to it rather than duplicating it.
        existing = await _users.FindByEmailAsync(email, cancellationToken);

        if (existing is not null)
        {
            // Both sides must have proved the address. An unverified holder may
            // have typed it in to wait for the real owner to arrive.
            if (!existing.EmailVerified)
            {
                LogUnverifiedAccountLinkRefused(existing.Id, identity.Provider);
                return Result.Failure<User>(IdentityErrors.AccountEmailUnverified);
            }

            LogLinkingProvider(existing.Id, identity.Provider);
            return existing;
        }

        var created = User.CreateFromExternalSignIn(
            email,
            identity.Name,
            identity.Image,
            identity.Provider,
            identity.ExternalId,
            identity.EmailVerified,
            _provisioning.ChatModel);

        _users.Add(created);
        LogUserProvisioned(created.Id, identity.Provider);

        return created;
    }

    [LoggerMessage(
        EventId = 2000,
        Level = LogLevel.Information,
        Message = "User {UserId} signed in with {Provider}; session {SessionId} opened.")]
    private partial void LogSignedIn(Guid userId, AuthProvider provider, Guid sessionId);

    [LoggerMessage(
        EventId = 2001,
        Level = LogLevel.Information,
        Message = "Provisioned user {UserId} from first {Provider} sign-in.")]
    private partial void LogUserProvisioned(Guid userId, AuthProvider provider);

    [LoggerMessage(
        EventId = 2002,
        Level = LogLevel.Information,
        Message = "Linking {Provider} to existing user {UserId} matched by email address.")]
    private partial void LogLinkingProvider(Guid userId, AuthProvider provider);

    [LoggerMessage(
        EventId = 2003,
        Level = LogLevel.Warning,
        Message = "{Provider} completed a sign-in without supplying an email address.")]
    private partial void LogMissingEmail(AuthProvider provider);

    [LoggerMessage(
        EventId = 2005,
        Level = LogLevel.Warning,
        Message = "Refused a {Provider} sign-in with an unverified email address and no linked account.")]
    private partial void LogUnverifiedEmailRefused(AuthProvider provider);

    [LoggerMessage(
        EventId = 2006,
        Level = LogLevel.Warning,
        Message = "Refused to link {Provider} to user {UserId}, whose email address is unverified.")]
    private partial void LogUnverifiedAccountLinkRefused(Guid userId, AuthProvider provider);
}
