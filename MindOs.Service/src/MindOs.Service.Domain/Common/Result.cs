namespace MindOs.Service.Domain.Common;

/// <summary>
/// Outcome of an operation that either succeeded or failed with an
/// <see cref="DomainError"/>.
/// </summary>
/// <remarks>
/// Handlers return a result rather than throwing for expected failures.
/// Exceptions stay reserved for genuinely unexpected faults, which keeps
/// "mission not found" off the exception path and out of the error logs.
/// </remarks>
public class Result
{
    /// <summary>Initialises a result.</summary>
    /// <param name="isSuccess">Whether the operation succeeded.</param>
    /// <param name="error">The failure, or <see cref="DomainError.None"/>.</param>
    /// <exception cref="ArgumentException">
    /// A success carries an error, or a failure carries none. Either would mean
    /// a caller could not trust <see cref="IsSuccess"/>.
    /// </exception>
    protected Result(bool isSuccess, DomainError error)
    {
        ArgumentNullException.ThrowIfNull(error);

        if (isSuccess && error != DomainError.None)
        {
            throw new ArgumentException("A successful result cannot carry an error.", nameof(error));
        }

        if (!isSuccess && error == DomainError.None)
        {
            throw new ArgumentException("A failed result must carry an error.", nameof(error));
        }

        IsSuccess = isSuccess;
        Error = error;
    }

    /// <summary>Whether the operation succeeded.</summary>
    public bool IsSuccess { get; }

    /// <summary>Whether the operation failed.</summary>
    public bool IsFailure => !IsSuccess;

    /// <summary>
    /// The failure. Equal to <see cref="DomainError.None"/> when
    /// <see cref="IsSuccess"/> is <see langword="true"/>.
    /// </summary>
    public DomainError Error { get; }

    /// <summary>Creates a successful result.</summary>
    /// <returns>The result.</returns>
    public static Result Success() => new(true, DomainError.None);

    /// <summary>Creates a failed result.</summary>
    /// <param name="error">The failure.</param>
    /// <returns>The result.</returns>
    public static Result Failure(DomainError error) => new(false, error);

    /// <summary>Creates a successful result carrying a value.</summary>
    /// <typeparam name="TValue">The value type.</typeparam>
    /// <param name="value">The value.</param>
    /// <returns>The result.</returns>
    public static Result<TValue> Success<TValue>(TValue value) => new(value, true, DomainError.None);

    /// <summary>Creates a failed result of a value-bearing type.</summary>
    /// <typeparam name="TValue">The value type.</typeparam>
    /// <param name="error">The failure.</param>
    /// <returns>The result.</returns>
    public static Result<TValue> Failure<TValue>(DomainError error) => new(default, false, error);
}

/// <summary>
/// Outcome of an operation that returns a value on success.
/// </summary>
/// <typeparam name="TValue">The value type.</typeparam>
public sealed class Result<TValue> : Result
{
    private readonly TValue? _value;

    /// <summary>Initialises a result.</summary>
    /// <param name="value">The value, or <see langword="default"/> on failure.</param>
    /// <param name="isSuccess">Whether the operation succeeded.</param>
    /// <param name="error">The failure, or <see cref="DomainError.None"/>.</param>
    internal Result(TValue? value, bool isSuccess, DomainError error)
        : base(isSuccess, error) => _value = value;

    /// <summary>The value produced on success.</summary>
    /// <exception cref="InvalidOperationException">
    /// The result is a failure. Reading a value that was never produced is a
    /// programming error, so it fails loudly rather than returning null.
    /// </exception>
    public TValue Value => IsSuccess
        ? _value!
        : throw new InvalidOperationException("A failed result has no value.");

    /// <summary>Wraps a value in a successful result.</summary>
    /// <param name="value">The value.</param>
    public static implicit operator Result<TValue>(TValue value) => Success(value);
}
