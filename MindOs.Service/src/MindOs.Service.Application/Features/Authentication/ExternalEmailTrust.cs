namespace MindOs.Service.Application.Features.Authentication;

/// <summary>
/// Decides whether a provider has actually verified the email address it
/// asserted.
/// </summary>
/// <remarks>
/// MindOS keys users on their address and links a second provider to an
/// existing account by it, so an address only counts when the provider vouches
/// for it. Trusting an unverified one lets anyone who can put a victim's
/// address on an identity they control sign in as the victim. Kept free of
/// claim parsing so the rules can be tested without a provider.
/// </remarks>
public static class ExternalEmailTrust
{
    /// <summary>
    /// Microsoft's tenant id for personal accounts (Outlook.com, Hotmail, Live).
    /// </summary>
    public const string MicrosoftConsumerTenantId = "9188040d-6c67-4c5b-b112-36a304b66dad";

    /// <summary>
    /// The standard OpenID Connect rule: verified only when the provider says
    /// so.
    /// </summary>
    /// <remarks>
    /// An absent claim is unverified, not trusted. Google always sends it with
    /// the <c>email</c> scope, so this only refuses what was never vouched for.
    /// </remarks>
    /// <param name="emailVerifiedClaim">The <c>email_verified</c> claim, if present.</param>
    /// <returns><see langword="true"/> when the address is verified.</returns>
    public static bool FromEmailVerifiedClaim(string? emailVerifiedClaim) => IsTrue(emailVerifiedClaim);

    /// <summary>
    /// Microsoft's rule, which does not use <c>email_verified</c> at all.
    /// </summary>
    /// <remarks>
    /// <para>
    /// Personal accounts are verified by Microsoft itself. For work and school
    /// accounts the <c>email</c> claim is whatever the user's tenant admin
    /// typed in — any tenant can set any address, which is the "nOAuth"
    /// account-takeover. The <c>xms_edov</c> optional claim says the address's
    /// domain is verified by that tenant, and is the only signal Microsoft
    /// offers for it; the app registration must request it.
    /// </para>
    /// <para>
    /// <c>xms_edov</c> speaks for the <c>email</c> claim only. An address taken
    /// from <c>preferred_username</c> instead is mutable and documented as
    /// unfit for this, so it is never verified for a work account.
    /// </para>
    /// </remarks>
    /// <param name="tenantId">The <c>tid</c> claim.</param>
    /// <param name="emailDomainOwnerVerified">The <c>xms_edov</c> claim, if present.</param>
    /// <param name="fromEmailClaim">Whether the address came from the <c>email</c> claim.</param>
    /// <returns><see langword="true"/> when the address is verified.</returns>
    public static bool FromMicrosoftClaims(
        string? tenantId,
        string? emailDomainOwnerVerified,
        bool fromEmailClaim)
    {
        if (string.Equals(tenantId, MicrosoftConsumerTenantId, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return fromEmailClaim && IsTrue(emailDomainOwnerVerified);
    }

    /// <summary>
    /// Reads a boolean claim, which arrives as <c>"true"</c> from a JSON boolean
    /// but as <c>"1"</c> from some Microsoft optional claims.
    /// </summary>
    private static bool IsTrue(string? value) =>
        bool.TryParse(value, out var parsed) ? parsed : string.Equals(value, "1", StringComparison.Ordinal);
}
