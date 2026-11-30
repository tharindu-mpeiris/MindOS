using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Abstractions.Messaging;

/// <summary>
/// Single entry point from the API layer into the application layer: resolves
/// the handler for a request, runs it through the behaviour pipeline, and
/// returns its <see cref="Result"/>.
/// </summary>
/// <remarks>
/// <para>
/// This is the "service" step in the request path — an endpoint depends on this
/// one interface rather than on each handler, so cross-cutting concerns
/// (validation, logging, caching, transaction scope) are applied in one place
/// instead of being repeated per endpoint.
/// </para>
/// <para>
/// Hand-written rather than taken from MediatR, which moved to a commercial
/// licence. The surface here is deliberately the three methods this codebase
/// uses; notifications and streaming were left out because nothing needs them,
/// and SignalR already covers server push.
/// </para>
/// </remarks>
public interface IDispatcher
{
    /// <summary>Executes a command that returns no value.</summary>
    /// <param name="command">The command.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>Success, or the failure that stopped it.</returns>
    Task<Result> SendAsync(ICommand command, CancellationToken cancellationToken = default);

    /// <summary>Executes a command that returns a value.</summary>
    /// <typeparam name="TResponse">The value returned on success.</typeparam>
    /// <param name="command">The command.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The value, or the failure that stopped it.</returns>
    Task<Result<TResponse>> SendAsync<TResponse>(
        ICommand<TResponse> command,
        CancellationToken cancellationToken = default);

    /// <summary>Executes a read-only query.</summary>
    /// <typeparam name="TResponse">The value returned on success.</typeparam>
    /// <param name="query">The query.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The value, or the failure that stopped it.</returns>
    Task<Result<TResponse>> QueryAsync<TResponse>(
        IQuery<TResponse> query,
        CancellationToken cancellationToken = default);
}
