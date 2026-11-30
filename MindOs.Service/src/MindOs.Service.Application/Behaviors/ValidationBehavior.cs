using FluentValidation;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Behaviors;

/// <summary>
/// Runs every registered validator for a request before its handler sees it.
/// </summary>
/// <remarks>
/// <para>
/// Validation failures come back as a <see cref="Result"/>, not an exception.
/// A malformed request is an expected outcome of accepting input from a client,
/// and routing it through the exception path would put it in the error logs
/// alongside genuine faults.
/// </para>
/// <para>
/// A request with no validator passes straight through, so only the requests
/// that need checking pay for it.
/// </para>
/// </remarks>
/// <typeparam name="TRequest">The request type.</typeparam>
/// <typeparam name="TResponse">The response type, always a <see cref="Result"/>.</typeparam>
internal sealed class ValidationBehavior<TRequest, TResponse> : IPipelineBehavior<TRequest, TResponse>
    where TResponse : Result
{
    private readonly IEnumerable<IValidator<TRequest>> _validators;

    /// <summary>Initialises the behaviour.</summary>
    /// <param name="validators">Validators registered for this request.</param>
    public ValidationBehavior(IEnumerable<IValidator<TRequest>> validators) =>
        _validators = validators;

    /// <inheritdoc />
    public async Task<TResponse> HandleAsync(
        TRequest request,
        PipelineContinuation<TResponse> continuation,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(continuation);

        var failures = new List<string>();

        foreach (var validator in _validators)
        {
            var result = await validator.ValidateAsync(
                new ValidationContext<TRequest>(request),
                cancellationToken);

            if (!result.IsValid)
            {
                failures.AddRange(result.Errors.Select(failure => failure.ErrorMessage));
            }
        }

        if (failures.Count == 0)
        {
            return await continuation();
        }

        var error = DomainError.Validation("request.invalid", string.Join(" ", failures));

        return ResultFactory.Failure<TResponse>(error);
    }
}
