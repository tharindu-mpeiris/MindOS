using Microsoft.EntityFrameworkCore;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Infrastructure.Persistence.Repositories;

/// <summary>EF Core implementation of <see cref="IUserRepository"/>.</summary>
internal sealed class UserRepository : Repository<User, Guid>, IUserRepository
{
    /// <summary>Initialises the repository.</summary>
    /// <param name="context">The tracked context.</param>
    public UserRepository(MindOsDbContext context) : base(context)
    {
    }

    /// <inheritdoc />
    public async Task<User?> FindByExternalAccountAsync(
        AuthProvider provider,
        string externalId,
        CancellationToken cancellationToken = default) =>
        await WithAggregate()
            .FirstOrDefaultAsync(
                user => user.Accounts.Any(account =>
                    account.Provider == provider && account.ExternalId == externalId),
                cancellationToken);

    /// <inheritdoc />
    public async Task<User?> FindByEmailAsync(Email email, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(email);

        // Compared against the converted column, which stores the normalised
        // value, so this is an index seek rather than a function scan.
        return await WithAggregate()
            .FirstOrDefaultAsync(user => user.Email == email, cancellationToken);
    }

    /// <inheritdoc />
    public async Task<User?> FindByIdAsync(Guid userId, CancellationToken cancellationToken = default) =>
        await WithAggregate().FirstOrDefaultAsync(user => user.Id == userId, cancellationToken);

    /// <summary>
    /// The user with the rest of their aggregate loaded.
    /// </summary>
    /// <remarks>
    /// Sign-in mutates both the accounts and the profile, so the aggregate has
    /// to be tracked and complete; a projection would not let
    /// <see cref="User.RecordSignIn"/> run.
    /// </remarks>
    private IQueryable<User> WithAggregate() =>
        Set.Include(user => user.Accounts).Include(user => user.Settings);
}
