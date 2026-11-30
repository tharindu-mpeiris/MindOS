using System.Collections.Concurrent;
using MindOs.Service.Application.Abstractions.Time;

namespace MindOs.Service.Infrastructure.Ai;

/// <summary>
/// Raised when a request cannot be admitted before its caller's deadline.
/// </summary>
/// <remarks>
/// Distinct from a provider 429: this one never left the process. The caller
/// still has its deadline, so it can degrade — drop retrieval, skip extraction
/// — instead of stalling.
/// </remarks>
public sealed class ModelBudgetExhaustedException : Exception
{
    /// <summary>Initialises the exception.</summary>
    /// <param name="model">The model that could not be admitted.</param>
    /// <param name="waitRequired">How long admission would have taken.</param>
    public ModelBudgetExhaustedException(string model, TimeSpan waitRequired)
        : base($"The request budget for '{model}' is exhausted; admission would take {waitRequired}.")
    {
        Model = model;
        WaitRequired = waitRequired;
    }

    /// <summary>Initialises the exception.</summary>
    public ModelBudgetExhaustedException()
    {
        Model = string.Empty;
    }

    /// <summary>Initialises the exception.</summary>
    /// <param name="message">The message.</param>
    public ModelBudgetExhaustedException(string message) : base(message) => Model = string.Empty;

    /// <summary>Initialises the exception.</summary>
    /// <param name="message">The message.</param>
    /// <param name="innerException">The cause.</param>
    public ModelBudgetExhaustedException(string message, Exception innerException)
        : base(message, innerException) => Model = string.Empty;

    /// <summary>The model that could not be admitted.</summary>
    public string Model { get; }

    /// <summary>How long admission would have taken.</summary>
    public TimeSpan WaitRequired { get; }
}

/// <summary>
/// Client-side request budget for the model provider's free tier.
/// </summary>
/// <remarks>
/// <para>
/// The budget is modelled locally and callers queue <em>before</em> dialling
/// out. Minute capacity is a token bucket, because it refills continuously — a
/// burst of three turns in five seconds is fine as long as the average holds.
/// Daily capacity is a hard counter on a UTC window, because that is how the
/// quota actually resets.
/// </para>
/// <para>
/// Deliberately per-process and not distributed. Coordinating buckets through
/// Redis would put a network round trip in front of every model call, which
/// costs more latency than the occasional 429 it would prevent.
/// <see cref="Penalize"/> is the backstop for the residual case.
/// </para>
/// </remarks>
public sealed class ModelRateLimiter
{
    private readonly ConcurrentDictionary<string, Bucket> _buckets = new(StringComparer.OrdinalIgnoreCase);
    private readonly IDateTimeProvider _clock;
    private readonly IReadOnlyDictionary<string, ModelBudget> _overrides;

    /// <summary>Initialises the limiter.</summary>
    /// <param name="clock">The clock.</param>
    /// <param name="overrides">
    /// Per-model overrides; anything absent falls back to the published
    /// free-tier numbers.
    /// </param>
    public ModelRateLimiter(
        IDateTimeProvider clock,
        IReadOnlyDictionary<string, ModelBudget>? overrides = null)
    {
        _clock = clock;
        _overrides = overrides ?? new Dictionary<string, ModelBudget>();
    }

    /// <summary>
    /// Waits until a request against a model may proceed.
    /// </summary>
    /// <exception cref="ModelBudgetExhaustedException">
    /// Admission would land past <paramref name="deadlineAt"/>. Thrown rather
    /// than waited out, so a caller with a turn budget never blocks past it.
    /// </exception>
    /// <param name="model">The model.</param>
    /// <param name="deadlineAt">The caller's deadline, if it has one.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>A task that completes once the request may proceed.</returns>
    public async Task AcquireAsync(
        string model,
        DateTimeOffset? deadlineAt = null,
        CancellationToken cancellationToken = default)
    {
        var wait = Reserve(model, deadlineAt);

        if (wait > TimeSpan.Zero)
        {
            await Task.Delay(wait, cancellationToken);
        }
    }

    /// <summary>
    /// Takes a slot and returns how long the caller must wait before using it.
    /// </summary>
    /// <remarks>
    /// Separated from the waiting so the admission arithmetic — queue depth,
    /// day rollover, a penalty interacting with either — can be asserted on
    /// without a test spending real time asleep. <see cref="AcquireAsync"/> is
    /// the supported entry point; this one hands back a reservation the caller
    /// is then obliged to honour.
    /// </remarks>
    /// <param name="model">The model.</param>
    /// <param name="deadlineAt">The caller's deadline, if it has one.</param>
    /// <returns>The required wait, which may be zero.</returns>
    /// <exception cref="ModelBudgetExhaustedException">
    /// Admission would land past the deadline. The reservation is handed back
    /// before this is thrown, so a refused caller does not consume capacity.
    /// </exception>
    internal TimeSpan Reserve(string model, DateTimeOffset? deadlineAt = null)
    {
        var bucket = BucketFor(model);
        var now = _clock.UtcNow;
        var wait = bucket.Reserve(now);

        if (wait <= TimeSpan.Zero)
        {
            return TimeSpan.Zero;
        }

        if (deadlineAt is not null && now + wait > deadlineAt.Value)
        {
            bucket.Release();

            throw new ModelBudgetExhaustedException(model, wait);
        }

        return wait;
    }

    /// <summary>
    /// Folds a provider 429 back into local state.
    /// </summary>
    /// <remarks>
    /// Without this the local model stays optimistic while the provider is
    /// already refusing, and every subsequent caller is admitted straight into
    /// another 429. Draining the bucket makes the next callers queue locally
    /// instead.
    /// </remarks>
    /// <param name="model">The model that refused.</param>
    /// <param name="retryAfter">How long the provider asked us to wait.</param>
    public void Penalize(string model, TimeSpan retryAfter) =>
        BucketFor(model).DrainUntil(_clock.UtcNow + retryAfter);

    /// <summary>Remaining capacity, for metrics and degradation decisions.</summary>
    /// <param name="model">The model.</param>
    /// <returns>What is left this minute and today.</returns>
    public (int MinuteRemaining, int DayRemaining) Snapshot(string model) =>
        BucketFor(model).Snapshot(_clock.UtcNow);

    private Bucket BucketFor(string model) =>
        _buckets.GetOrAdd(model, static (key, state) =>
        {
            var budget = state.Overrides.TryGetValue(key, out var over)
                ? over
                : ModelBudgets.For(key);

            return new Bucket(budget, state.Now);
        }, (Overrides: _overrides, Now: _clock.UtcNow));

    /// <summary>
    /// One model's capacity.
    /// </summary>
    /// <remarks>
    /// Locked rather than lock-free. Admission is at most a few hundred times a
    /// minute by construction — that is what the budget means — so contention
    /// is irrelevant and a correct counter matters more than a clever one.
    /// </remarks>
    private sealed class Bucket
    {
        private readonly ModelBudget _budget;
        private readonly Lock _gate = new();

        private double _tokens;
        private DateTimeOffset _lastRefill;
        private int _dayCount;
        private DateOnly _day;

        /// <summary>Set by a penalty: no admission before this instant.</summary>
        private DateTimeOffset _blockedUntil;

        public Bucket(ModelBudget budget, DateTimeOffset now)
        {
            _budget = budget;
            _tokens = budget.RequestsPerMinute;
            _lastRefill = now;
            _day = DateOnly.FromDateTime(now.UtcDateTime);
        }

        /// <summary>
        /// Takes one token, returning how long the caller must wait first.
        /// </summary>
        /// <remarks>
        /// The token is consumed either way: the caller is <em>queued</em>, not
        /// rejected, so concurrent callers stack behind each other rather than
        /// all computing the same short wait and then firing simultaneously.
        /// </remarks>
        public TimeSpan Reserve(DateTimeOffset now)
        {
            lock (_gate)
            {
                Refill(now);

                if (_dayCount >= _budget.RequestsPerDay)
                {
                    // The daily quota is a wall, not a queue. Report the full
                    // wait to the reset so the caller fails fast rather than
                    // sleeping for hours.
                    var tomorrow = _day.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);

                    return tomorrow - now;
                }

                _dayCount++;
                _tokens--;

                var perToken = TimeSpan.FromMinutes(1) / _budget.RequestsPerMinute;

                // A negative balance means callers are already queued ahead.
                var queueWait = _tokens < 0 ? perToken * -_tokens : TimeSpan.Zero;
                var penaltyWait = _blockedUntil > now ? _blockedUntil - now : TimeSpan.Zero;

                return queueWait > penaltyWait ? queueWait : penaltyWait;
            }
        }

        /// <summary>Hands back a reservation the caller decided not to use.</summary>
        public void Release()
        {
            lock (_gate)
            {
                _tokens++;
                _dayCount = Math.Max(0, _dayCount - 1);
            }
        }

        public void DrainUntil(DateTimeOffset until)
        {
            lock (_gate)
            {
                if (until > _blockedUntil)
                {
                    _blockedUntil = until;
                }

                _tokens = Math.Min(_tokens, 0);
            }
        }

        public (int MinuteRemaining, int DayRemaining) Snapshot(DateTimeOffset now)
        {
            lock (_gate)
            {
                Refill(now);

                return (
                    Math.Max(0, (int)Math.Floor(_tokens)),
                    Math.Max(0, _budget.RequestsPerDay - _dayCount));
            }
        }

        private void Refill(DateTimeOffset now)
        {
            var elapsed = now - _lastRefill;

            if (elapsed > TimeSpan.Zero)
            {
                var refilled = elapsed.TotalMinutes * _budget.RequestsPerMinute;

                _tokens = Math.Min(_budget.RequestsPerMinute, _tokens + refilled);
                _lastRefill = now;
            }

            var today = DateOnly.FromDateTime(now.UtcDateTime);

            if (today != _day)
            {
                _day = today;
                _dayCount = 0;
            }
        }
    }
}
