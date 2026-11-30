using System.IdentityModel.Tokens.Jwt;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Features.Authentication.Ports;
using MindOs.Service.Application.Features.Authentication.Commands;
using MindOs.Service.Application.Features.Authentication.Dtos;
using MindOs.Service.Application.Features.Authentication.Queries;
using MindOs.Service.Domain.Enums;
using MindOs.Service.Domain.Features.Identity;
using MindOs.Service.Infrastructure.Authentication;
using MindOs.Service.Infrastructure.Persistence;

namespace MindOs.Service.Integration.Tests;

/// <summary>
/// Exercises the whole backend sign-in path against real PostgreSQL and Redis.
/// </summary>
public sealed class AuthenticationFlowTests : IClassFixture<AuthenticationFixture>
{
    private readonly AuthenticationFixture _fixture;

    /// <summary>Initialises the test class.</summary>
    /// <param name="fixture">The shared containers and service container.</param>
    public AuthenticationFlowTests(AuthenticationFixture fixture) => _fixture = fixture;

    /// <summary>
    /// The running test's cancellation token, so a cancelled run stops waiting
    /// on the database instead of running to its own timeout.
    /// </summary>
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task A_first_sign_in_provisions_the_user_their_settings_and_a_session()
    {
        var identity = ExternalIdentityFor("google-subject-1", "First.User@Example.COM");

        var result = await SignInAsync(identity);

        result.IsSuccess.ShouldBeTrue(result.IsFailure ? result.Error.Message : null);

        // The address is normalised by the Email value object on the way in.
        result.Value.User.Email.ShouldBe("first.user@example.com");
        result.Value.User.Role.ShouldBe(UserRole.User);
        result.Value.AccessToken.ShouldNotBeNullOrWhiteSpace();
        result.Value.RefreshToken.ShouldNotBeNullOrWhiteSpace();

        await using var scope = _fixture.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<MindOsDbContext>();

        var stored = await context.Users
            .Include(user => user.Accounts)
            .Include(user => user.Settings)
            .SingleAsync(user => user.Id == result.Value.User.Id, Ct);

        stored.Settings.ShouldNotBeNull();
        stored.Settings.ChatModel.ShouldBe("gemini-3.5-flash");
        stored.Accounts.Count.ShouldBe(1);
        stored.Accounts[0].Provider.ShouldBe(AuthProvider.Google);

        // The audit interceptor stamped the row from the injected clock.
        stored.CreatedAt.ShouldNotBe(default);
        stored.UpdatedAt.ShouldNotBe(default);
    }

    [Fact]
    public async Task The_access_token_carries_the_user_and_session_claims()
    {
        var result = await SignInAsync(ExternalIdentityFor("google-subject-2", "claims@example.com"));

        result.IsSuccess.ShouldBeTrue();

        var token = new JwtSecurityTokenHandler().ReadJwtToken(result.Value.AccessToken);

        token.Issuer.ShouldBe("https://mindos.test");
        token.Audiences.ShouldContain("mindos-test");

        Claim(token, MindOsClaimTypes.Subject).ShouldBe(result.Value.User.Id.ToString());
        Claim(token, MindOsClaimTypes.Email).ShouldBe("claims@example.com");

        // Enums reach the wire as their UPPER_SNAKE names, not as integers.
        Claim(token, MindOsClaimTypes.Role).ShouldBe("USER");

        // The session claim is what lets the idle tracker attribute activity
        // without a database read.
        Claim(token, MindOsClaimTypes.SessionId).ShouldBe(result.Value.SessionId.ToString());
    }

    [Fact]
    public async Task Signing_in_again_reuses_the_user_and_opens_a_second_session()
    {
        var identity = ExternalIdentityFor("google-subject-3", "returning@example.com");

        var first = await SignInAsync(identity);
        var second = await SignInAsync(identity);

        first.IsSuccess.ShouldBeTrue();
        second.IsSuccess.ShouldBeTrue();

        second.Value.User.Id.ShouldBe(first.Value.User.Id);
        second.Value.SessionId.ShouldNotBe(first.Value.SessionId);
    }

    [Fact]
    public async Task A_second_provider_on_the_same_address_links_rather_than_duplicating()
    {
        const string Address = "shared@example.com";

        var viaGoogle = await SignInAsync(ExternalIdentityFor("google-subject-4", Address));
        var viaMicrosoft = await SignInAsync(
            ExternalIdentityFor("microsoft-subject-4", Address) with { Provider = AuthProvider.Microsoft });

        viaGoogle.IsSuccess.ShouldBeTrue();
        viaMicrosoft.IsSuccess.ShouldBeTrue();

        // The whole point: one account reachable from either provider.
        viaMicrosoft.Value.User.Id.ShouldBe(viaGoogle.Value.User.Id);

        await using var scope = _fixture.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<MindOsDbContext>();

        var accounts = await context.Users
            .Where(user => user.Id == viaGoogle.Value.User.Id)
            .SelectMany(user => user.Accounts)
            .Select(account => account.Provider)
            .ToListAsync(Ct);

        accounts.Count.ShouldBe(2);
        accounts.ShouldContain(AuthProvider.Google);
        accounts.ShouldContain(AuthProvider.Microsoft);
    }

    [Fact]
    public async Task An_unverified_address_cannot_provision_an_account()
    {
        var result = await SignInAsync(
            ExternalIdentityFor("microsoft-subject-10", "unverified-new@example.com") with
            {
                Provider = AuthProvider.Microsoft,
                EmailVerified = false,
            });

        result.IsFailure.ShouldBeTrue();
        result.Error.ShouldBe(IdentityErrors.ExternalEmailUnverified);

        await using var scope = _fixture.Services.CreateAsyncScope();
        var users = scope.ServiceProvider.GetRequiredService<IUserRepository>();

        (await users.FindByEmailAsync(Email.Create("unverified-new@example.com").Value, Ct)).ShouldBeNull();
    }

    [Fact]
    public async Task An_unverified_address_cannot_join_an_existing_account()
    {
        // The nOAuth takeover: another tenant asserts the victim's address.
        const string Address = "victim@example.com";

        var victim = await SignInAsync(ExternalIdentityFor("google-subject-11", Address));
        var attacker = await SignInAsync(
            ExternalIdentityFor("microsoft-subject-11", Address) with
            {
                Provider = AuthProvider.Microsoft,
                EmailVerified = false,
            });

        victim.IsSuccess.ShouldBeTrue();
        attacker.IsFailure.ShouldBeTrue();
        attacker.Error.ShouldBe(IdentityErrors.ExternalEmailUnverified);

        await using var scope = _fixture.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<MindOsDbContext>();

        var providers = await context.Users
            .Where(user => user.Id == victim.Value.User.Id)
            .SelectMany(user => user.Accounts)
            .Select(account => account.Provider)
            .ToListAsync(Ct);

        providers.ShouldBe([AuthProvider.Google]);
    }

    [Fact]
    public async Task A_verified_address_cannot_join_an_account_that_never_verified_it()
    {
        const string Address = "squatted@example.com";

        // Created directly: the sign-in path no longer provisions unverified
        // users, but rows from before it did may still exist.
        await using (var seed = _fixture.Services.CreateAsyncScope())
        {
            var context = seed.ServiceProvider.GetRequiredService<MindOsDbContext>();

            context.Users.Add(User.CreateFromExternalSignIn(
                Email.Create(Address).Value,
                "Squatter",
                image: null,
                AuthProvider.Microsoft,
                "microsoft-subject-12",
                emailVerified: false,
                "gemini-3.5-flash"));

            await context.SaveChangesAsync(Ct);
        }

        var result = await SignInAsync(ExternalIdentityFor("google-subject-12", Address));

        result.IsFailure.ShouldBeTrue();
        result.Error.ShouldBe(IdentityErrors.AccountEmailUnverified);
    }

    [Fact]
    public async Task A_linked_account_still_signs_in_when_the_address_is_unverified()
    {
        // Returning users match on the provider's subject, so the address check
        // must not lock out someone already linked.
        var identity = ExternalIdentityFor("microsoft-subject-13", "linked@example.com") with
        {
            Provider = AuthProvider.Microsoft,
        };

        var first = await SignInAsync(identity);
        var returning = await SignInAsync(identity with { EmailVerified = false });

        first.IsSuccess.ShouldBeTrue();
        returning.IsSuccess.ShouldBeTrue(returning.IsFailure ? returning.Error.Message : null);
        returning.Value.User.Id.ShouldBe(first.Value.User.Id);
    }

    [Fact]
    public async Task Refresh_rotates_the_token_and_issues_a_new_access_token()
    {
        var signIn = await SignInAsync(ExternalIdentityFor("google-subject-5", "refresh@example.com"));
        signIn.IsSuccess.ShouldBeTrue();

        var refreshed = await RefreshAsync(signIn.Value.RefreshToken);

        refreshed.IsSuccess.ShouldBeTrue(refreshed.IsFailure ? refreshed.Error.Message : null);
        refreshed.Value.SessionId.ShouldBe(signIn.Value.SessionId);
        refreshed.Value.RefreshToken.ShouldNotBe(signIn.Value.RefreshToken);
        refreshed.Value.User.Id.ShouldBe(signIn.Value.User.Id);
    }

    [Fact]
    public async Task Replaying_a_rotated_refresh_token_revokes_the_session()
    {
        var signIn = await SignInAsync(ExternalIdentityFor("google-subject-6", "replay@example.com"));
        var original = signIn.Value.RefreshToken;

        var rotated = await RefreshAsync(original);
        rotated.IsSuccess.ShouldBeTrue();

        // The attacker presents the token the genuine client already rotated.
        var replay = await RefreshAsync(original);

        replay.IsFailure.ShouldBeTrue();
        replay.Error.Code.ShouldBe("identity.refresh_token_invalid");

        // And the whole session is gone, so the token the genuine client is
        // now holding stops working too — both parties must sign in again.
        var afterReplay = await RefreshAsync(rotated.Value.RefreshToken);
        afterReplay.IsFailure.ShouldBeTrue();

        await using var scope = _fixture.Services.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<MindOsDbContext>();

        var session = await context.UserSessions.SingleAsync(s => s.Id == signIn.Value.SessionId, Ct);

        session.IsRevoked.ShouldBeTrue();
        session.RevocationReason.ShouldBe(SessionRevocationReason.TokenReuseDetected);
    }

    [Fact]
    public async Task An_unknown_refresh_token_is_refused()
    {
        var result = await RefreshAsync("not-a-token-that-was-ever-issued");

        result.IsFailure.ShouldBeTrue();
        result.Error.Code.ShouldBe("identity.refresh_token_invalid");
    }

    [Fact]
    public async Task Signing_out_ends_the_session_and_stops_refresh()
    {
        var signIn = await SignInAsync(ExternalIdentityFor("google-subject-7", "signout@example.com"));

        await using (var scope = _fixture.Services.CreateAsyncScope())
        {
            var dispatcher = scope.ServiceProvider.GetRequiredService<IDispatcher>();
            var result = await dispatcher.SendAsync(new SignOutCommand(signIn.Value.SessionId), Ct);

            result.IsSuccess.ShouldBeTrue();
        }

        var afterSignOut = await RefreshAsync(signIn.Value.RefreshToken);

        afterSignOut.IsFailure.ShouldBeTrue();
        afterSignOut.Error.Code.ShouldBe("identity.session_not_active");
    }

    [Fact]
    public async Task A_provider_without_credentials_is_not_offered()
    {
        await using var scope = _fixture.Services.CreateAsyncScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<IDispatcher>();

        var result = await dispatcher.QueryAsync(new GetSignInOptionsQuery(), Ct);

        result.IsSuccess.ShouldBeTrue();

        // The fixture configures no client ids, so the login page gets no
        // buttons rather than buttons that could only fail.
        result.Value.Providers.ShouldBeEmpty();
    }

    [Fact]
    public async Task The_current_user_query_returns_the_signed_in_user()
    {
        var signIn = await SignInAsync(ExternalIdentityFor("google-subject-8", "me@example.com"));

        await using var scope = _fixture.Services.CreateAsyncScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<IDispatcher>();

        var result = await dispatcher.QueryAsync(new GetCurrentUserQuery(signIn.Value.User.Id), Ct);

        result.IsSuccess.ShouldBeTrue();
        result.Value.Email.ShouldBe("me@example.com");
    }

    private static ExternalIdentity ExternalIdentityFor(string subject, string email) =>
        new(
            AuthProvider.Google,
            subject,
            email,
            Name: "Test User",
            Image: null,
            EmailVerified: true,
            AccessToken: "provider-access-token",
            RefreshToken: "provider-refresh-token",
            IdToken: "provider-id-token",
            AccessTokenExpiresAt: DateTimeOffset.UtcNow.AddHours(1),
            RefreshTokenExpiresAt: null,
            Scope: "openid profile email");

    private static string? Claim(JwtSecurityToken token, string claimType) =>
        token.Claims.FirstOrDefault(claim => claim.Type == claimType)?.Value;

    private async Task<Domain.Common.Result<AuthenticationResultDto>> SignInAsync(ExternalIdentity identity)
    {
        // A scope per call, as a request would get, so each step runs against
        // its own DbContext rather than a tracker warmed by the previous one.
        await using var scope = _fixture.Services.CreateAsyncScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<IDispatcher>();

        return await dispatcher.SendAsync(new SignInWithExternalProviderCommand(
            identity,
            new ClientFingerprint("203.0.113.10", "integration-tests")), Ct);
    }

    private async Task<Domain.Common.Result<AuthenticationResultDto>> RefreshAsync(string refreshToken)
    {
        await using var scope = _fixture.Services.CreateAsyncScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<IDispatcher>();

        return await dispatcher.SendAsync(new RefreshSessionCommand(refreshToken), Ct);
    }
}
