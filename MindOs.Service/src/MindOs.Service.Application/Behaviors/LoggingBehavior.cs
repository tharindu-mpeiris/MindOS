using System.Diagnostics;
using Microsoft.Extensions.Logging;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Behaviors;

/// <summary>
/// Logs the outcome and duration of every request that passes through the
/// dispatcher.
/// </summary>
/// <remarks>
/// <para>
/// Logs the request's type name and its error code, never its contents. A
/// command carries note bodies, transcripts and tokens, and serialising one
/// into a log line is how secrets end up in log storage.
/// </para>
/// <para>
/// A handled failure is logged at information level, not warning: a
/// not-found or a validation failure is the system working. Only an exception
/// escaping the handler is logged as an error.
/// </para>
/// </remarks>
/// <typeparam name="TRequest">The request type.</typeparam>
/// <typeparam name="TResponse">The response type, always a <see cref="Result"/>.</typeparam>
internal sealed partial class LoggingBehavior<TRequest, TResponse> : IPipelineBehavior<TRequest, TResponse>
    where TResponse : Result
{
    private readonly ILogger<LoggingBehavior<TRequest, TResponse>> _logger;

    /// <summary>Initialises the behaviour.</summary>
    /// <param name="logger">Log sink.</param>
    public LoggingBehavior(ILogger<LoggingBehavior<TRequest, TResponse>> logger) => _logger = logger;

    /// <inheritdoc />
    public async Task<TResponse> HandleAsync(
        TRequest request,
        PipelineContinuation<TResponse> continuation,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(continuation);

        var requestName = typeof(TRequest).Name;
        var timestamp = Stopwatch.GetTimestamp();

        try
        {
            var response = await continuation();
            var elapsed = Stopwatch.GetElapsedTime(timestamp);

            if (response.IsSuccess)
            {
                LogSucceeded(requestName, elapsed.TotalMilliseconds);
            }
            else
            {
                LogFailed(requestName, response.Error.Code, elapsed.TotalMilliseconds);
            }

            return response;
        }
        catch (Exception exception)
        {
            LogThrew(exception, requestName, Stopwatch.GetElapsedTime(timestamp).TotalMilliseconds);
            throw;
        }
    }

    [LoggerMessage(
        EventId = 100,
        Level = LogLevel.Information,
        Message = "{RequestName} succeeded in {ElapsedMs:F1}ms.")]
    private partial void LogSucceeded(string requestName, double elapsedMs);

    [LoggerMessage(
        EventId = 101,
        Level = LogLevel.Information,
        Message = "{RequestName} failed with {ErrorCode} in {ElapsedMs:F1}ms.")]
    private partial void LogFailed(string requestName, string errorCode, double elapsedMs);

    [LoggerMessage(
        EventId = 102,
        Level = LogLevel.Error,
        Message = "{RequestName} threw after {ElapsedMs:F1}ms.")]
    private partial void LogThrew(Exception exception, string requestName, double elapsedMs);
}
