using System.Globalization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using MindOs.Service.Infrastructure.Authentication;
using MindOs.Service.Infrastructure.Configuration;

namespace MindOs.Service.Api.Endpoints.Voice;

/// <summary>
/// The per-user limit on starting voice sessions.
/// </summary>
/// <remarks>
/// <para>
/// Applied at the HTTP edge rather than in the handler: a refused request never
/// reaches the database, never opens a conversation row and never signs a
/// token, so a flood costs one in-memory counter per request.
/// </para>
/// <para>
/// Partitioned by user, not by IP address. Every user behind one office NAT
/// would otherwise share a single allowance, while one user on a mobile network
/// changing address would get a fresh one each time.
/// </para>
/// </remarks>
public static class VoiceRateLimiting
{
    /// <summary>The policy name the start endpoint opts into.</summary>
    public const string SessionStartPolicy = "voice-session-start";

    /// <summary>Error code a refused start carries, for clients to branch on.</summary>
    public const string RateLimitedCode = "voice.rate_limited";

    /// <summary>Registers the policy and the rejection response.</summary>
    /// <param name="services">The service collection.</param>
    /// <param name="configuration">Application configuration.</param>
    /// <returns>The same collection, for chaining.</returns>
    public static IServiceCollection AddVoiceRateLimiting(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        var options = configuration.GetSection(VoiceOptions.SectionName).Get<VoiceOptions>() ?? new VoiceOptions();

        services.AddRateLimiter(limiter =>
        {
            limiter.AddPolicy(SessionStartPolicy, context =>
                RateLimitPartition.GetFixedWindowLimiter(
                    // The endpoint requires authorisation, so a user id is
                    // always present here; the fallback only guards against a
                    // misconfigured route sharing one anonymous bucket.
                    context.User.GetUserId()?.ToString() ?? "anonymous",
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = options.SessionStartLimit,
                        Window = options.SessionStartWindow,
                        // No queue: a voice start that waits minutes for a
                        // permit is worse than an immediate, explained refusal.
                        QueueLimit = 0,
                    }));

            limiter.OnRejected = async (rejected, cancellationToken) =>
            {
                var response = rejected.HttpContext.Response;
                response.StatusCode = StatusCodes.Status429TooManyRequests;

                if (rejected.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                {
                    response.Headers.RetryAfter =
                        ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
                }

                // The same problem-details shape every other failure uses, so
                // the client's error handling needs no special case.
                await response.WriteAsJsonAsync(
                    new
                    {
                        status = StatusCodes.Status429TooManyRequests,
                        title = "Too many voice sessions started. Wait a few minutes and try again.",
                        type = $"https://mindos.local/errors/{RateLimitedCode}",
                        code = RateLimitedCode,
                    },
                    cancellationToken);
            };
        });

        return services;
    }
}
