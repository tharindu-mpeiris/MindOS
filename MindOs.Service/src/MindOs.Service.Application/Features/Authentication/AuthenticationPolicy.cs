namespace MindOs.Service.Application.Features.Authentication;

/// <summary>
/// The session and token lifetimes the handlers enforce.
/// </summary>
/// <remarks>
/// A plain record in the application layer rather than an <c>IOptions</c>
/// dependency, so a handler test states the policy it is testing instead of
/// building a configuration object. Infrastructure registers it as a singleton
/// from <c>AuthenticationOptions</c>.
/// </remarks>
/// <param name="AccessTokenLifetime">How long an access token is valid.</param>
/// <param name="SessionAbsoluteLifetime">
/// Ceiling on a session's life, however active it is.
/// </param>
/// <param name="IdleTimeout">
/// How long a session may go unused before the user is signed out.
/// </param>
/// <param name="IdleWarningLeadTime">
/// How long before the idle deadline the client warns the user.
/// </param>
/// <param name="VerificationTokenLifetime">
/// How long an emailed verification link stays valid.
/// </param>
public sealed record AuthenticationPolicy(
    TimeSpan AccessTokenLifetime,
    TimeSpan SessionAbsoluteLifetime,
    TimeSpan IdleTimeout,
    TimeSpan IdleWarningLeadTime,
    TimeSpan VerificationTokenLifetime);

/// <summary>
/// Defaults applied to a user the first time they sign in.
/// </summary>
/// <param name="ChatModel">
/// The conversational model a new user's settings start on, taken from
/// configuration so no model name is compiled into the domain.
/// </param>
public sealed record UserProvisioningPolicy(string ChatModel);
