using System.Collections.Concurrent;
using Microsoft.Extensions.DependencyInjection;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Messaging;

/// <summary>
/// Default <see cref="IDispatcher"/>: resolves the handler registered for the
/// request's runtime type and runs it through the behaviour pipeline.
/// </summary>
/// <remarks>
/// <para>
/// The indirection exists because the API layer holds a request as its
/// interface (<see cref="ICommand{TResponse}"/>) while the handler is
/// registered against its concrete type. Bridging that needs one reflective
/// step, so it is taken once per request type and cached: the closed generic
/// adapter below is built on first use and reused for every later call, which
/// keeps the steady-state cost to a dictionary lookup and a virtual call rather
/// than a reflective invoke.
/// </para>
/// </remarks>
internal sealed class Dispatcher : IDispatcher
{
    private static readonly ConcurrentDictionary<(Type Request, Type Response), object> Adapters = new();

    private readonly IServiceProvider _serviceProvider;

    /// <summary>Initialises the dispatcher.</summary>
    /// <param name="serviceProvider">Scope the handlers are resolved from.</param>
    public Dispatcher(IServiceProvider serviceProvider) => _serviceProvider = serviceProvider;

    /// <inheritdoc />
    public Task<Result> SendAsync(ICommand command, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(command);

        var adapter = (VoidCommandAdapter)GetAdapter(
            command.GetType(),
            typeof(void),
            static requestType => typeof(VoidCommandAdapter<>).MakeGenericType(requestType));

        return adapter.HandleAsync(command, _serviceProvider, cancellationToken);
    }

    /// <inheritdoc />
    public Task<Result<TResponse>> SendAsync<TResponse>(
        ICommand<TResponse> command,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(command);

        var adapter = (CommandAdapter<TResponse>)GetAdapter(
            command.GetType(),
            typeof(TResponse),
            requestType => typeof(CommandAdapter<,>).MakeGenericType(requestType, typeof(TResponse)));

        return adapter.HandleAsync(command, _serviceProvider, cancellationToken);
    }

    /// <inheritdoc />
    public Task<Result<TResponse>> QueryAsync<TResponse>(
        IQuery<TResponse> query,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(query);

        var adapter = (QueryAdapter<TResponse>)GetAdapter(
            query.GetType(),
            typeof(TResponse),
            requestType => typeof(QueryAdapter<,>).MakeGenericType(requestType, typeof(TResponse)));

        return adapter.HandleAsync(query, _serviceProvider, cancellationToken);
    }

    private static object GetAdapter(Type requestType, Type responseType, Func<Type, Type> closeGeneric) =>
        Adapters.GetOrAdd(
            (requestType, responseType),
            static (key, factory) => Activator.CreateInstance(factory(key.Request))
                ?? throw new InvalidOperationException(
                    $"Could not create a dispatch adapter for '{key.Request}'."),
            closeGeneric);

    /// <summary>
    /// Wraps the pipeline-and-handler chain so the dispatcher can invoke it
    /// without knowing the request's concrete type.
    /// </summary>
    private static async Task<TPipelineResult> RunPipelineAsync<TRequest, TPipelineResult>(
        TRequest request,
        IServiceProvider serviceProvider,
        PipelineContinuation<TPipelineResult> handler,
        CancellationToken cancellationToken)
    {
        // Reversed so that registration order reads as execution order:
        // the first behaviour registered is the outermost.
        var behaviors = serviceProvider
            .GetServices<IPipelineBehavior<TRequest, TPipelineResult>>()
            .Reverse();

        var next = handler;

        foreach (var behavior in behaviors)
        {
            // Captured per iteration — closing over the loop variable directly
            // would make every link call the last behaviour.
            var inner = next;
            var current = behavior;
            next = () => current.HandleAsync(request, inner, cancellationToken);
        }

        return await next().ConfigureAwait(false);
    }

    private abstract class VoidCommandAdapter
    {
        public abstract Task<Result> HandleAsync(
            ICommand command,
            IServiceProvider serviceProvider,
            CancellationToken cancellationToken);
    }

    private sealed class VoidCommandAdapter<TCommand> : VoidCommandAdapter
        where TCommand : ICommand
    {
        public override Task<Result> HandleAsync(
            ICommand command,
            IServiceProvider serviceProvider,
            CancellationToken cancellationToken)
        {
            var typed = (TCommand)command;
            var handler = serviceProvider.GetRequiredService<ICommandHandler<TCommand>>();

            return RunPipelineAsync(
                typed,
                serviceProvider,
                () => handler.HandleAsync(typed, cancellationToken),
                cancellationToken);
        }
    }

    private abstract class CommandAdapter<TResponse>
    {
        public abstract Task<Result<TResponse>> HandleAsync(
            ICommand<TResponse> command,
            IServiceProvider serviceProvider,
            CancellationToken cancellationToken);
    }

    private sealed class CommandAdapter<TCommand, TResponse> : CommandAdapter<TResponse>
        where TCommand : ICommand<TResponse>
    {
        public override Task<Result<TResponse>> HandleAsync(
            ICommand<TResponse> command,
            IServiceProvider serviceProvider,
            CancellationToken cancellationToken)
        {
            var typed = (TCommand)command;
            var handler = serviceProvider.GetRequiredService<ICommandHandler<TCommand, TResponse>>();

            return RunPipelineAsync(
                typed,
                serviceProvider,
                () => handler.HandleAsync(typed, cancellationToken),
                cancellationToken);
        }
    }

    private abstract class QueryAdapter<TResponse>
    {
        public abstract Task<Result<TResponse>> HandleAsync(
            IQuery<TResponse> query,
            IServiceProvider serviceProvider,
            CancellationToken cancellationToken);
    }

    private sealed class QueryAdapter<TQuery, TResponse> : QueryAdapter<TResponse>
        where TQuery : IQuery<TResponse>
    {
        public override Task<Result<TResponse>> HandleAsync(
            IQuery<TResponse> query,
            IServiceProvider serviceProvider,
            CancellationToken cancellationToken)
        {
            var typed = (TQuery)query;
            var handler = serviceProvider.GetRequiredService<IQueryHandler<TQuery, TResponse>>();

            return RunPipelineAsync(
                typed,
                serviceProvider,
                () => handler.HandleAsync(typed, cancellationToken),
                cancellationToken);
        }
    }
}
