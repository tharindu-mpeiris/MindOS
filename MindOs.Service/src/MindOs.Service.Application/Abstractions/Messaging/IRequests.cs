namespace MindOs.Service.Application.Abstractions.Messaging;

/// <summary>
/// Marks a request that changes state and returns nothing but success or
/// failure.
/// </summary>
public interface ICommand
{
}

/// <summary>
/// Marks a request that changes state and returns a value.
/// </summary>
/// <typeparam name="TResponse">The value returned on success.</typeparam>
public interface ICommand<out TResponse>
{
}

/// <summary>
/// Marks a read-only request.
/// </summary>
/// <remarks>
/// The distinction from <see cref="ICommand"/> is not cosmetic: queries are the
/// only requests the dispatcher is allowed to serve from cache, and the only
/// ones that may run against a no-tracking context.
/// </remarks>
/// <typeparam name="TResponse">The value returned on success.</typeparam>
public interface IQuery<out TResponse>
{
}

/// <summary>
/// Implemented by a query whose result may be cached, and which therefore has
/// to say under what key and for how long.
/// </summary>
/// <remarks>
/// Opt-in rather than automatic. A query that forgets to implement this is
/// simply not cached, which is the safe default; the alternative — caching
/// everything by reflected type and arguments — silently serves stale data the
/// first time a query grows a parameter nobody added to the key.
/// </remarks>
public interface ICacheableQuery
{
    /// <summary>
    /// Cache key for this exact request, including every argument that changes
    /// the result.
    /// </summary>
    string CacheKey { get; }

    /// <summary>How long the entry stays valid.</summary>
    TimeSpan CacheDuration { get; }
}
