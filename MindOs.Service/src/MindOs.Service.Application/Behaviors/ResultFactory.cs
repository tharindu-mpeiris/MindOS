using System.Collections.Concurrent;
using System.Reflection;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Behaviors;

/// <summary>
/// Builds a failed result of a type only known as a generic parameter.
/// </summary>
/// <remarks>
/// A pipeline behaviour is generic over its response type, which may be
/// <see cref="Result"/> or any <see cref="Result{TValue}"/>. Short-circuiting
/// with a failure therefore means constructing a type the behaviour cannot name.
/// The reflective step is taken once per response type and cached as a
/// delegate, so the steady-state cost is a dictionary lookup rather than an
/// invoke.
/// </remarks>
internal static class ResultFactory
{
    private static readonly ConcurrentDictionary<Type, Func<DomainError, Result>> Factories = new();

    /// <summary>Creates a failed result of the requested type.</summary>
    /// <typeparam name="TResult">
    /// <see cref="Result"/> or a closed <see cref="Result{TValue}"/>.
    /// </typeparam>
    /// <param name="error">The failure.</param>
    /// <returns>The failed result.</returns>
    public static TResult Failure<TResult>(DomainError error)
        where TResult : Result
    {
        var factory = Factories.GetOrAdd(typeof(TResult), BuildFactory);

        return (TResult)factory(error);
    }

    private static Func<DomainError, Result> BuildFactory(Type resultType)
    {
        if (resultType == typeof(Result))
        {
            return Result.Failure;
        }

        if (!resultType.IsGenericType || resultType.GetGenericTypeDefinition() != typeof(Result<>))
        {
            throw new InvalidOperationException(
                $"'{resultType}' is not a Result or Result<T>, so a failure cannot be built for it.");
        }

        var valueType = resultType.GetGenericArguments()[0];

        var method = typeof(Result)
            .GetMethods(BindingFlags.Public | BindingFlags.Static)
            .Single(candidate =>
                candidate is { Name: nameof(Result.Failure), IsGenericMethodDefinition: true }
                && candidate.GetParameters().Length == 1)
            .MakeGenericMethod(valueType);

        return error => (Result)method.Invoke(null, [error])!;
    }
}
