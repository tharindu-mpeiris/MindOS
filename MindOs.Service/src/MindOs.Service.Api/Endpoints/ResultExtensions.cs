using Microsoft.AspNetCore.Mvc;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Api.Endpoints;

/// <summary>
/// Turns a <see cref="Result"/> into an HTTP response.
/// </summary>
/// <remarks>
/// The one place a domain failure becomes a status code. The legacy API did the
/// same job in a single Nest exception filter; keeping it in one place here is
/// what lets a new failure mode be added to the domain without touching any
/// endpoint.
/// </remarks>
public static class ResultExtensions
{
    /// <summary>Maps a value-bearing result.</summary>
    /// <typeparam name="TValue">The value type.</typeparam>
    /// <param name="result">The result.</param>
    /// <returns>The response.</returns>
    public static IResult ToHttpResult<TValue>(this Result<TValue> result)
    {
        ArgumentNullException.ThrowIfNull(result);

        return result.IsSuccess
            ? Results.Ok(result.Value)
            : Problem(result.Error);
    }

    /// <summary>Maps a result with no value.</summary>
    /// <param name="result">The result.</param>
    /// <returns>The response.</returns>
    public static IResult ToHttpResult(this Result result)
    {
        ArgumentNullException.ThrowIfNull(result);

        return result.IsSuccess
            ? Results.NoContent()
            : Problem(result.Error);
    }

    /// <summary>
    /// Renders a failure as RFC 9457 problem details.
    /// </summary>
    /// <remarks>
    /// The stable <see cref="DomainError.Code"/> is carried in an extension
    /// member rather than only in the title, because that is what clients
    /// branch on — the title is prose and may be reworded.
    /// </remarks>
    /// <param name="error">The failure.</param>
    /// <returns>The response.</returns>
    public static IResult Problem(DomainError error)
    {
        ArgumentNullException.ThrowIfNull(error);

        return Results.Problem(new ProblemDetails
        {
            Status = StatusCodeFor(error.Type),
            Title = error.Message,
            Type = $"https://mindos.local/errors/{error.Code}",
            Extensions = { ["code"] = error.Code },
        });
    }

    /// <summary>The status code a failure classification maps to.</summary>
    /// <param name="type">The classification.</param>
    /// <returns>The HTTP status code.</returns>
    public static int StatusCodeFor(ErrorType type) => type switch
    {
        ErrorType.Validation => StatusCodes.Status400BadRequest,
        ErrorType.Unauthorized => StatusCodes.Status401Unauthorized,
        ErrorType.Forbidden => StatusCodes.Status403Forbidden,
        ErrorType.NotFound => StatusCodes.Status404NotFound,
        ErrorType.Conflict => StatusCodes.Status409Conflict,
        ErrorType.RateLimited => StatusCodes.Status429TooManyRequests,
        ErrorType.External => StatusCodes.Status502BadGateway,
        _ => StatusCodes.Status500InternalServerError,
    };
}
