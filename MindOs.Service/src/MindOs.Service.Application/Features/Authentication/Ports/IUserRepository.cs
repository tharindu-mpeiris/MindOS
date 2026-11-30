using MindOs.Service.Application.Abstractions.Persistence;
using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Application.Features.Authentication.Ports;

/// <summary>Write-side access to the <see cref="User"/> aggregate.</summary>
public interface IUserRepository : IRepository<User, Guid>
{
    /// <summary>
    /// Finds the user a provider account belongs to, with their accounts and
    /// settings loaded.
    /// </summary>
    /// <remarks>
    /// The first lookup every sign-in makes. Matched on the provider's subject
    /// identifier rather than the email address, because an address can be
    /// reassigned at the provider and a subject cannot.
    /// </remarks>
    /// <param name="provider">Which provider.</param>
    /// <param name="externalId">The provider's subject identifier.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The user, or <see langword="null"/>.</returns>
    Task<User?> FindByExternalAccountAsync(
        AuthProvider provider,
        string externalId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Finds a user by email address, with their accounts and settings loaded.
    /// </summary>
    /// <remarks>
    /// The second lookup: it is what lets a user who first signed in with
    /// Google and later uses Microsoft on the same address reach the same
    /// content instead of getting a duplicate account.
    /// </remarks>
    /// <param name="email">The address.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The user, or <see langword="null"/>.</returns>
    Task<User?> FindByEmailAsync(Email email, CancellationToken cancellationToken = default);

    /// <summary>Loads a user for the current-user projection.</summary>
    /// <param name="userId">The user.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The user, or <see langword="null"/>.</returns>
    Task<User?> FindByIdAsync(Guid userId, CancellationToken cancellationToken = default);
}
