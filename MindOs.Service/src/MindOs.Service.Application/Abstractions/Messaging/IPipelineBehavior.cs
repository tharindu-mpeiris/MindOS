namespace MindOs.Service.Application.Abstractions.Messaging;

/// <summary>
/// Continues the pipeline, eventually reaching the handler.
/// </summary>
/// <typeparam name="TResponse">The response type.</typeparam>
/// <returns>The response from the rest of the pipeline.</returns>
public delegate Task<TResponse> PipelineContinuation<TResponse>();

/// <summary>
/// A cross-cutting step wrapped around every handler of a matching request
/// shape — validation, logging, caching, and so on.
/// </summary>
/// <remarks>
/// Registered as an open generic, so one implementation covers every request.
/// Order of registration is order of execution, outermost first.
/// </remarks>
/// <typeparam name="TRequest">The request type.</typeparam>
/// <typeparam name="TResponse">The response type.</typeparam>
public interface IPipelineBehavior<in TRequest, TResponse>
{
    /// <summary>
    /// Runs this step, calling <paramref name="continuation"/> to continue.
    /// </summary>
    /// <param name="request">The request.</param>
    /// <param name="continuation">The rest of the pipeline.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The response.</returns>
    Task<TResponse> HandleAsync(
        TRequest request,
        PipelineContinuation<TResponse> continuation,
        CancellationToken cancellationToken);
}
