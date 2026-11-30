using MindOs.Service.Application.Features.Authentication;

namespace MindOs.Service.Application.Tests.Features.Authentication;

/// <summary>
/// Covers when a provider's email address may be trusted to create or join an
/// account.
/// </summary>
/// <remarks>
/// The Microsoft cases are the account-takeover ones: a work tenant can put any
/// address in the <c>email</c> claim, so only the consumer tenant or a verified
/// domain makes the address count.
/// </remarks>
public sealed class ExternalEmailTrustTests
{
    private const string WorkTenantId = "72f988bf-86f1-41af-91ab-2d7cd011db47";

    [Theory]
    [InlineData("true", true)]
    [InlineData("True", true)]
    [InlineData("false", false)]
    [InlineData(null, false)]
    [InlineData("", false)]
    public void The_standard_claim_is_trusted_only_when_it_says_true(string? claim, bool expected) =>
        ExternalEmailTrust.FromEmailVerifiedClaim(claim).ShouldBe(expected);

    [Fact]
    public void A_personal_Microsoft_account_is_verified() =>
        ExternalEmailTrust.FromMicrosoftClaims(
            ExternalEmailTrust.MicrosoftConsumerTenantId,
            emailDomainOwnerVerified: null,
            fromEmailClaim: true).ShouldBeTrue();

    [Fact]
    public void A_work_account_without_a_verified_domain_is_not_verified() =>
        ExternalEmailTrust.FromMicrosoftClaims(WorkTenantId, emailDomainOwnerVerified: null, fromEmailClaim: true)
            .ShouldBeFalse();

    [Theory]
    [InlineData("true")]
    [InlineData("1")]
    public void A_work_account_whose_tenant_verified_the_domain_is_verified(string edov) =>
        ExternalEmailTrust.FromMicrosoftClaims(WorkTenantId, edov, fromEmailClaim: true).ShouldBeTrue();

    [Fact]
    public void A_verified_domain_does_not_vouch_for_preferred_username() =>
        ExternalEmailTrust.FromMicrosoftClaims(WorkTenantId, "true", fromEmailClaim: false).ShouldBeFalse();

    [Fact]
    public void A_missing_tenant_is_not_treated_as_personal() =>
        ExternalEmailTrust.FromMicrosoftClaims(tenantId: null, emailDomainOwnerVerified: null, fromEmailClaim: true)
            .ShouldBeFalse();
}
