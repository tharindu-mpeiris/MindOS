using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Authentication.Dtos;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication.Queries;

/// <summary>
/// Returns the signed-in user, for the client to render its own chrome.
/// </summary>
/// <param name="UserId">The user to load.</param>
public sealed record GetCurrentUserQuery(Guid UserId) : IQuery<CurrentUserDto>;

/// <summary>Handles <see cref="GetCurrentUserQuery"/>.</summary>
internal sealed class GetCurrentUserHandler : IQueryHandler<GetCurrentUserQuery, CurrentUserDto>
{
    private readonly IUserRepository _users;

    /// <summary>Initialises the handler.</summary>
    /// <param name="users">User repository.</param>
    public GetCurrentUserHandler(IUserRepository users) => _users = users;

    /// <inheritdoc />
    public async Task<Result<CurrentUserDto>> HandleAsync(
        GetCurrentUserQuery query,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        var user = await _users.FindByIdAsync(query.UserId, cancellationToken);

        return user is null
            ? Result.Failure<CurrentUserDto>(IdentityErrors.UserNotFound)
            : Result.Success(CurrentUserMapper.ToDto(user));
    }
}
