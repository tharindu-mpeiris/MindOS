namespace MindOs.Service.Domain.Features.Identity;

/// <summary>
/// An external identity provider a user can sign in with.
/// </summary>
/// <remarks>
/// The legacy schema stored <c>accounts.providerId</c> as free text because
/// nothing ever wrote it — authentication was disabled. Now that sign-in exists,
/// it is an enum: an unrecognised provider should fail to compile rather than
/// reach the database and be discovered when a token exchange fails.
/// </remarks>
public enum AuthProvider
{
    /// <summary>Google, via OpenID Connect.</summary>
    Google = 0,

    /// <summary>Microsoft identity platform, via OpenID Connect.</summary>
    Microsoft = 1,
}
