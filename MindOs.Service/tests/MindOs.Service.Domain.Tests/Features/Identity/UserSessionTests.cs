using MindOs.Service.Domain.Features.Identity;

namespace MindOs.Service.Domain.Tests.Features.Identity;

/// <summary>
/// Covers the two session rules that are easy to get subtly wrong: the idle
/// timeout, and recognising a replayed refresh token.
/// </summary>
public sealed class UserSessionTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 21, 12, 0, 0, TimeSpan.Zero);
    private static readonly TimeSpan IdleTimeout = TimeSpan.FromMinutes(30);
    private static readonly TimeSpan AbsoluteLifetime = TimeSpan.FromDays(30);

    private static UserSession Open(DateTimeOffset at) =>
        UserSession.Open(Guid.CreateVersion7(), "hash-1", at, AbsoluteLifetime, "127.0.0.1", "test-agent");

    [Fact]
    public void A_new_session_is_active()
    {
        var session = Open(Now);

        session.IsActive(Now, IdleTimeout).ShouldBeTrue();
        session.GetInactiveReason(Now, IdleTimeout).ShouldBeNull();
    }

    [Fact]
    public void A_session_used_within_the_idle_window_stays_active()
    {
        var session = Open(Now);

        session.IsActive(Now.AddMinutes(29), IdleTimeout).ShouldBeTrue();
    }

    [Fact]
    public void A_session_idle_for_exactly_the_window_is_timed_out()
    {
        // The boundary is inclusive, so a timeout of thirty minutes ends a
        // session at thirty minutes rather than at thirty and a tick.
        var session = Open(Now);

        session.IsActive(Now.AddMinutes(30), IdleTimeout).ShouldBeFalse();
        session.GetInactiveReason(Now.AddMinutes(30), IdleTimeout)
            .ShouldBe(SessionRevocationReason.IdleTimeout);
    }

    [Fact]
    public void Activity_defers_the_idle_timeout()
    {
        var session = Open(Now);

        session.Touch(Now.AddMinutes(29));

        session.IsActive(Now.AddMinutes(50), IdleTimeout).ShouldBeTrue();
    }

    [Fact]
    public void The_absolute_lifetime_ends_a_continuously_active_session()
    {
        var session = Open(Now);
        var later = Now.Add(AbsoluteLifetime).AddMinutes(1);

        // Active right up to the ceiling, then over regardless of activity.
        session.Touch(later);

        session.IsActive(later, IdleTimeout).ShouldBeFalse();
        session.GetInactiveReason(later, IdleTimeout).ShouldBe(SessionRevocationReason.Expired);
    }

    [Fact]
    public void Revocation_reports_its_own_reason_ahead_of_expiry()
    {
        var session = Open(Now);

        session.Revoke(Now, SessionRevocationReason.TokenReuseDetected);

        session.GetInactiveReason(Now, IdleTimeout)
            .ShouldBe(SessionRevocationReason.TokenReuseDetected);
    }

    [Fact]
    public void Revoking_twice_keeps_the_first_reason()
    {
        // Otherwise a routine sign-out arriving after reuse detection would
        // overwrite the record of why the session really went.
        var session = Open(Now);

        session.Revoke(Now, SessionRevocationReason.TokenReuseDetected);
        session.Revoke(Now.AddMinutes(1), SessionRevocationReason.SignedOut);

        session.RevocationReason.ShouldBe(SessionRevocationReason.TokenReuseDetected);
        session.RevokedAt.ShouldBe(Now);
    }

    [Fact]
    public void An_unrotated_session_recognises_no_replay()
    {
        var session = Open(Now);

        session.IsReplayOf("hash-1").ShouldBeFalse();
        session.PreviousRefreshTokenHash.ShouldBeNull();
    }

    [Fact]
    public void Rotation_makes_the_old_token_a_recognisable_replay()
    {
        var session = Open(Now);

        session.RotateRefreshToken("hash-2", Now.AddMinutes(5));

        session.RefreshTokenHash.ShouldBe("hash-2");
        session.IsReplayOf("hash-1").ShouldBeTrue();
        session.IsReplayOf("hash-2").ShouldBeFalse();
        session.LastSeenAt.ShouldBe(Now.AddMinutes(5));
    }

    [Fact]
    public void Only_the_immediately_previous_token_is_tracked()
    {
        // A two-step-old token is not recognised, which is the accepted limit
        // of keeping a single previous hash rather than a full family.
        var session = Open(Now);

        session.RotateRefreshToken("hash-2", Now.AddMinutes(5));
        session.RotateRefreshToken("hash-3", Now.AddMinutes(10));

        session.IsReplayOf("hash-2").ShouldBeTrue();
        session.IsReplayOf("hash-1").ShouldBeFalse();
    }
}
