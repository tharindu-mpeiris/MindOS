namespace MindOs.Service.Infrastructure.Ai;

/// <summary>
/// Classification of a failed model call.
/// </summary>
/// <remarks>
/// The distinction that matters operationally is
/// <see cref="RateLimited"/> against <see cref="Upstream"/>: a 429 on the free
/// tier is expected traffic shaping and should be waited out, while a 5xx is a
/// fault and should be retried then given up on. Treating them alike either
/// hammers a quota that will not budge or abandons a transient blip.
/// </remarks>
public enum ModelErrorClass
{
    /// <summary>Unrecognised failure.</summary>
    Unknown = 0,

    /// <summary>Too fast. The same request can succeed shortly.</summary>
    RateLimited = 1,

    /// <summary>Out of quota for the window. Retrying will not help.</summary>
    QuotaExhausted = 2,

    /// <summary>The request itself is wrong.</summary>
    InvalidRequest = 3,

    /// <summary>Credentials rejected.</summary>
    Authentication = 4,

    /// <summary>The provider faulted.</summary>
    Upstream = 5,

    /// <summary>The caller cancelled.</summary>
    Cancelled = 6,

    /// <summary>The call ran out of time.</summary>
    Timeout = 7,
}

/// <summary>A failed call to the model provider, with its classification.</summary>
public sealed class GeminiException : Exception
{
    /// <summary>Initialises the exception.</summary>
    /// <param name="message">What went wrong.</param>
    /// <param name="errorClass">How to treat it.</param>
    /// <param name="retryAfter">Provider-advised wait, when it supplied one.</param>
    /// <param name="innerException">The cause.</param>
    public GeminiException(
        string message,
        ModelErrorClass errorClass,
        TimeSpan? retryAfter = null,
        Exception? innerException = null)
        : base(message, innerException)
    {
        ErrorClass = errorClass;
        RetryAfter = retryAfter;
    }

    /// <summary>Initialises the exception.</summary>
    public GeminiException() => ErrorClass = ModelErrorClass.Unknown;

    /// <summary>Initialises the exception.</summary>
    /// <param name="message">What went wrong.</param>
    public GeminiException(string message) : base(message) => ErrorClass = ModelErrorClass.Unknown;

    /// <summary>Initialises the exception.</summary>
    /// <param name="message">What went wrong.</param>
    /// <param name="innerException">The cause.</param>
    public GeminiException(string message, Exception innerException)
        : base(message, innerException) => ErrorClass = ModelErrorClass.Unknown;

    /// <summary>How to treat the failure.</summary>
    public ModelErrorClass ErrorClass { get; }

    /// <summary>Provider-advised wait before retrying, when it supplied one.</summary>
    public TimeSpan? RetryAfter { get; }

    /// <summary>Whether retrying this exact request could plausibly succeed.</summary>
    public bool IsRetryable =>
        ErrorClass is ModelErrorClass.RateLimited
            or ModelErrorClass.Upstream
            or ModelErrorClass.Timeout;
}
