using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Behaviors;
using MindOs.Service.Application.Features.Missions;
using MindOs.Service.Application.Messaging;

namespace MindOs.Service.Application;

/// <summary>
/// Registers the dispatcher, every handler, the behaviour pipeline and the
/// validators.
/// </summary>
public static class DependencyInjection
{
    /// <summary>Adds the application layer.</summary>
    /// <param name="services">The service collection.</param>
    /// <returns>The same collection, for chaining.</returns>
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);

        services.AddScoped<IDispatcher, Dispatcher>();

        // Registration order is execution order, outermost first: a request is
        // logged before it is validated, so a rejected request still appears in
        // the log with the reason it was rejected.
        services.AddScoped(typeof(IPipelineBehavior<,>), typeof(LoggingBehavior<,>));
        services.AddScoped(typeof(IPipelineBehavior<,>), typeof(ValidationBehavior<,>));

        // Innermost of the three, so a cache hit is still logged and a request
        // is still validated before its answer is served from cache.
        services.AddScoped(typeof(IPipelineBehavior<,>), typeof(CachingBehavior<,>));

        services.AddScoped<IMissionSnapshotBuilder, MissionSnapshotBuilder>();

        var assembly = typeof(DependencyInjection).Assembly;

        services.AddValidatorsFromAssembly(assembly, includeInternalTypes: true);
        services.AddHandlers(assembly);

        return services;
    }

    /// <summary>
    /// Registers every command and query handler found in an assembly.
    /// </summary>
    /// <remarks>
    /// By convention rather than by hand. A handler that is written but never
    /// registered fails at run time on the first request that needs it, which
    /// is exactly the kind of mistake a list of registrations invites; here the
    /// only way to miss one is to not write it.
    /// </remarks>
    /// <param name="services">The service collection.</param>
    /// <param name="assembly">The assembly to scan.</param>
    /// <returns>The same collection, for chaining.</returns>
    private static IServiceCollection AddHandlers(
        this IServiceCollection services,
        System.Reflection.Assembly assembly)
    {
        Type[] handlerInterfaces =
        [
            typeof(ICommandHandler<>),
            typeof(ICommandHandler<,>),
            typeof(IQueryHandler<,>),
        ];

        foreach (var type in assembly.GetTypes().Where(candidate => candidate is { IsAbstract: false, IsInterface: false }))
        {
            foreach (var implemented in type.GetInterfaces().Where(i => i.IsGenericType))
            {
                if (Array.IndexOf(handlerInterfaces, implemented.GetGenericTypeDefinition()) < 0)
                {
                    continue;
                }

                services.AddScoped(implemented, type);
            }
        }

        return services;
    }
}
