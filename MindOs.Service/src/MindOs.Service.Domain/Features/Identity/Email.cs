using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Identity;

/// <summary>
/// A validated, normalised email address.
/// </summary>
/// <remarks>
/// <para>
/// Normalisation (trim and lower-case) happens in <see cref="Create"/>, which is
/// the only way to obtain an instance. That is the point of the type: an address
/// cannot reach the database in a form that would make
/// <c>WHERE email = @p</c> miss a row that exists.
/// </para>
/// <para>
/// This replaces the alternative of a <c>citext</c> column. Doing it in the
/// domain keeps the rule testable without a database and avoids coupling the
/// schema to a PostgreSQL extension, at the cost of having to go through
/// <see cref="Create"/> — which is enforced by the private constructor.
/// </para>
/// </remarks>
public sealed record Email
{
    /// <summary>Longest address accepted, per the SMTP practical limit.</summary>
    public const int MaxLength = 254;

    private Email(string value) => Value = value;

    /// <summary>The normalised address.</summary>
    public string Value { get; }

    /// <summary>
    /// Validates and normalises an address.
    /// </summary>
    /// <param name="candidate">The raw input.</param>
    /// <returns>The address, or a validation failure.</returns>
    public static Result<Email> Create(string? candidate)
    {
        if (string.IsNullOrWhiteSpace(candidate))
        {
            return Result.Failure<Email>(
                DomainError.Validation("identity.email_required", "An email address is required."));
        }

        var normalized = candidate.Trim().ToLowerInvariant();

        if (normalized.Length > MaxLength)
        {
            return Result.Failure<Email>(
                DomainError.Validation(
                    "identity.email_too_long",
                    $"An email address may be at most {MaxLength} characters."));
        }

        // Deliberately not a full RFC 5322 grammar. The only thing worth
        // asserting here is that there is exactly one '@' with content on both
        // sides; anything stricter rejects addresses that genuinely deliver,
        // and anything laxer is not worth the check. Real verification is the
        // confirmation email.
        var at = normalized.IndexOf('@', StringComparison.Ordinal);

        if (at <= 0 ||
            at != normalized.LastIndexOf('@') ||
            at == normalized.Length - 1)
        {
            return Result.Failure<Email>(
                DomainError.Validation("identity.email_invalid", "That is not a valid email address."));
        }

        return Result.Success(new Email(normalized));
    }

    /// <inheritdoc />
    public override string ToString() => Value;
}
