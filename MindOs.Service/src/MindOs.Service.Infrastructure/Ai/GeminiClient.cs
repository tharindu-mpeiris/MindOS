using System.Collections.Concurrent;
using System.Net.Http.Headers;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MindOs.Service.Application.Abstractions.Ai;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Domain.Constants;
using MindOs.Service.Infrastructure.Configuration;

namespace MindOs.Service.Infrastructure.Ai;

/// <summary>
/// The single egress point to the model provider.
/// </summary>
/// <remarks>
/// <para>
/// Everything provider-specific is concentrated here — request budgeting, retry
/// classification, stream normalisation, the thinking-budget default — so
/// feature code depends on <see cref="ILanguageModel"/>, which it can fake, and
/// there is exactly one place to change when a model or a quota does.
/// </para>
/// <para>
/// Streaming is the primary path and <see cref="GenerateAsync"/> is implemented
/// on top of it. A voice assistant must start speaking before generation
/// finishes, and a separate non-streaming code path is how the two silently
/// diverge.
/// </para>
/// <para>
/// Spoken to over HTTP directly rather than through a provider SDK. The surface
/// needed is two endpoints, and the one defect this port exists to avoid
/// repeating was an SDK accessor quietly dropping a field the next request
/// requires. Owning the wire shape removes that whole class of failure, at the
/// cost of two small readers.
/// </para>
/// </remarks>
internal sealed partial class GeminiClient : ILanguageModel, IEmbeddingModel
{
    /// <summary>
    /// Models observed to reject a thinking budget.
    /// </summary>
    /// <remarks>
    /// Static because the discovery is a property of the model, not of who is
    /// asking: one wasted request per model per process, then correct for the
    /// life of it.
    /// </remarks>
    private static readonly ConcurrentDictionary<string, byte> ThinkingUnsupported =
        new(StringComparer.OrdinalIgnoreCase);

    private readonly HttpClient _http;
    private readonly ModelRateLimiter _limiter;
    private readonly GeminiOptions _options;
    private readonly ModelOptions _models;
    private readonly IDateTimeProvider _clock;
    private readonly ILogger<GeminiClient> _logger;

    /// <summary>Initialises the client.</summary>
    /// <param name="http">The configured HTTP client.</param>
    /// <param name="limiter">The shared request budget.</param>
    /// <param name="options">Provider configuration.</param>
    /// <param name="models">Which models to use by default.</param>
    /// <param name="clock">The clock.</param>
    /// <param name="logger">Log sink.</param>
    public GeminiClient(
        HttpClient http,
        ModelRateLimiter limiter,
        IOptions<GeminiOptions> options,
        IOptions<ModelOptions> models,
        IDateTimeProvider clock,
        ILogger<GeminiClient> logger)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(models);

        _http = http;
        _limiter = limiter;
        _options = options.Value;
        _models = models.Value;
        _clock = clock;
        _logger = logger;
    }

    /// <inheritdoc />
    public async Task<ModelResponse> GenerateAsync(
        ModelRequest request,
        CancellationToken cancellationToken = default)
    {
        var text = new StringBuilder();
        var calls = new List<ModelFunctionCall>();
        var usage = ModelUsage.None;

        await foreach (var change in StreamAsync(request, cancellationToken))
        {
            switch (change)
            {
                case ModelTextEvent chunk:
                    text.Append(chunk.Text);
                    break;

                case ModelFunctionCallEvent call:
                    calls.Add(call.Call);
                    break;

                case ModelUsageEvent accounting:
                    usage = accounting.Usage;
                    break;

                default:
                    break;
            }
        }

        return new ModelResponse(text.ToString(), calls, usage);
    }

    /// <inheritdoc />
    public async IAsyncEnumerable<ModelStreamEvent> StreamAsync(
        ModelRequest request,
        [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        var model = request.Model ?? _models.DefaultChatModel;

        // Retries wrap the establishment of the stream, not its consumption:
        // once tokens have been handed downstream, replaying from scratch would
        // duplicate speech the user already heard. A mid-stream failure is
        // therefore surfaced, not retried.
        var response = await SendWithRetryAsync(
            model,
            request.DeadlineAt,
            () => BuildGenerateRequest(model, request),
            thinkingFallback: true,
            cancellationToken);

        var usage = ModelUsage.None;

        await using var payloads = ReadEventStreamAsync(response, cancellationToken)
            .GetAsyncEnumerator(cancellationToken);

        while (true)
        {
            JsonDocument payload;

            try
            {
                if (!await payloads.MoveNextAsync())
                {
                    break;
                }

                payload = payloads.Current;
            }
            catch (Exception exception) when (IsTransportFault(exception))
            {
                throw new GeminiException(
                    "The model stream ended early.",
                    ModelErrorClass.Upstream,
                    innerException: exception);
            }

            GeminiChunk chunk;

            using (payload)
            {
                chunk = GeminiResponseReader.ReadChunk(payload.RootElement);
            }

            if (chunk.Usage is { } reading)
            {
                usage = reading;
            }

            if (chunk.Text.Length > 0)
            {
                yield return new ModelTextEvent(chunk.Text);
            }

            foreach (var call in chunk.FunctionCalls)
            {
                yield return new ModelFunctionCallEvent(call);
            }
        }

        yield return new ModelUsageEvent(usage);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<float[]>> EmbedAsync(
        IReadOnlyList<string> inputs,
        EmbeddingTask task,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(inputs);

        if (inputs.Count == 0)
        {
            return [];
        }

        var model = _models.EmbeddingModel;
        var vectors = new List<float[]>(inputs.Count);

        for (var offset = 0; offset < inputs.Count; offset += _options.MaxEmbedBatchSize)
        {
            var batch = inputs
                .Skip(offset)
                .Take(_options.MaxEmbedBatchSize)
                .ToArray();

            var response = await SendWithRetryAsync(
                model,
                deadlineAt: null,
                () => BuildEmbedRequest(model, batch, task),
                thinkingFallback: false,
                cancellationToken);

            using var payload = await ReadJsonAsync(response, cancellationToken);
            var batchVectors = GeminiResponseReader.ReadEmbeddings(payload.RootElement);

            if (batchVectors.Count != batch.Length)
            {
                // A short response would misalign vectors with their source
                // text and poison retrieval in a way nothing downstream can
                // detect. Failing loudly is the only safe answer.
                throw new GeminiException(
                    $"Embedding count mismatch: sent {batch.Length}, received {batchVectors.Count}.",
                    ModelErrorClass.Upstream);
            }

            vectors.AddRange(batchVectors);
        }

        return vectors;
    }

    /// <summary>Remaining budget, for metrics and degradation decisions.</summary>
    /// <param name="model">The model, or null for the default chat model.</param>
    /// <returns>What is left this minute and today.</returns>
    public (int MinuteRemaining, int DayRemaining) Budget(string? model = null) =>
        _limiter.Snapshot(model ?? _models.DefaultChatModel);

    private HttpRequestMessage BuildGenerateRequest(string model, ModelRequest request)
    {
        // Omitted entirely rather than sent as zero when the model has already
        // refused it: an explicit null is still a present key to the API, which
        // is what trips the 400.
        int? thinkingBudget = ThinkingUnsupported.ContainsKey(model)
            ? null
            : request.ThinkingBudget ?? _options.DefaultThinkingBudget;

        return new HttpRequestMessage(
            HttpMethod.Post,
            $"{_options.ApiVersion}/models/{model}:streamGenerateContent?alt=sse")
        {
            Content = JsonBody(GeminiRequestWriter.WriteGenerateRequest(request, thinkingBudget)),
        };
    }

    private HttpRequestMessage BuildEmbedRequest(
        string model,
        IReadOnlyList<string> batch,
        EmbeddingTask task) =>
        new(HttpMethod.Post, $"{_options.ApiVersion}/models/{model}:batchEmbedContents")
        {
            Content = JsonBody(GeminiRequestWriter.WriteEmbedRequest(
                model,
                batch,
                task,
                RetrievalDefaults.EmbeddingDimensions)),
        };

    private static ByteArrayContent JsonBody(byte[] payload)
    {
        var content = new ByteArrayContent(payload);

        content.Headers.ContentType = new MediaTypeHeaderValue("application/json")
        {
            CharSet = "utf-8",
        };

        return content;
    }

    /// <summary>
    /// Sends a request, waiting on the local budget and retrying what is worth
    /// retrying.
    /// </summary>
    /// <remarks>
    /// Two things distinguish this from a generic backoff. It waits on the
    /// local token bucket <em>before</em> dialling, so a predictable 429 never
    /// happens; and when one happens anyway it feeds the provider's own retry
    /// guidance back into the bucket, so every other in-flight caller queues
    /// instead of piling on.
    /// </remarks>
    /// <param name="model">The model being called.</param>
    /// <param name="deadlineAt">The caller's deadline, if it has one.</param>
    /// <param name="factory">Builds the request; called once per attempt.</param>
    /// <param name="thinkingFallback">
    /// Whether a rejected request should be retried once without a thinking
    /// budget. Only generation carries one, so the embedding path passes false
    /// and a genuinely malformed embedding request is not sent twice.
    /// </param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The successful response, which the caller disposes.</returns>
    private async Task<HttpResponseMessage> SendWithRetryAsync(
        string model,
        DateTimeOffset? deadlineAt,
        Func<HttpRequestMessage> factory,
        bool thinkingFallback,
        CancellationToken cancellationToken)
    {
        GeminiException? lastError = null;

        for (var attempt = 1; attempt <= _options.MaxAttempts; attempt++)
        {
            await _limiter.AcquireAsync(model, deadlineAt, cancellationToken);

            GeminiException error;

            try
            {
                return thinkingFallback
                    ? await SendWithThinkingFallbackAsync(model, factory, cancellationToken)
                    : await SendOnceAsync(factory(), cancellationToken);
            }
            catch (GeminiException exception)
            {
                error = exception;
            }
            catch (Exception exception) when (IsTransportFault(exception))
            {
                error = new GeminiException(
                    "The model provider could not be reached.",
                    ModelErrorClass.Upstream,
                    innerException: exception);
            }

            lastError = error;

            if (!error.IsRetryable || attempt == _options.MaxAttempts)
            {
                throw error;
            }

            if (error.RetryAfter is { } advised)
            {
                _limiter.Penalize(model, advised);
            }

            var delay = BackoffFor(error, attempt);

            if (deadlineAt is not null && _clock.UtcNow + delay > deadlineAt.Value)
            {
                throw error;
            }

            LogRetrying(attempt, _options.MaxAttempts, error.ErrorClass, delay, model);
            await Task.Delay(delay, cancellationToken);
        }

        throw lastError ?? new GeminiException("The model call failed.", ModelErrorClass.Unknown);
    }

    /// <summary>
    /// Sends one attempt, degrading when the model rejects a thinking budget.
    /// </summary>
    /// <remarks>
    /// A zero thinking budget is the single largest token saving available — it
    /// stops the model billing reasoning tokens as output on a one-line
    /// conversational reply. Support is inconsistent across model families
    /// though: some accept the field, others reject it outright with a bare 400
    /// naming no offending parameter. Hardcoding either behaviour is wrong, so
    /// the first rejection is remembered and the field is not sent to that
    /// model again.
    /// </remarks>
    private async Task<HttpResponseMessage> SendWithThinkingFallbackAsync(
        string model,
        Func<HttpRequestMessage> factory,
        CancellationToken cancellationToken)
    {
        var sentThinkingConfig = !ThinkingUnsupported.ContainsKey(model);

        try
        {
            return await SendOnceAsync(factory(), cancellationToken);
        }
        catch (GeminiException exception)
            when (sentThinkingConfig && exception.ErrorClass is ModelErrorClass.InvalidRequest)
        {
            ThinkingUnsupported.TryAdd(model, 0);
            LogThinkingBudgetUnsupported(model);
        }

        return await SendOnceAsync(factory(), cancellationToken);
    }

    private async Task<HttpResponseMessage> SendOnceAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken)
    {
        if (!_options.IsConfigured)
        {
            // Checked here rather than at boot so the rest of the service runs
            // without a key. Classified as Authentication, which is not
            // retryable, so this fails on the first attempt instead of after
            // three.
            request.Dispose();

            throw new GeminiException(
                "No model provider API key is configured; set Gemini:ApiKey.",
                ModelErrorClass.Authentication);
        }

        // ResponseHeadersRead so a streamed reply is available as it arrives
        // rather than after the provider has finished writing it.
        var response = await _http.SendAsync(
            request,
            HttpCompletionOption.ResponseHeadersRead,
            cancellationToken);

        if (response.IsSuccessStatusCode)
        {
            return response;
        }

        using (response)
        {
            var body = await response.Content.ReadAsStringAsync(cancellationToken);

            throw GeminiErrorReader.Classify(
                response.StatusCode,
                response.Headers.RetryAfter?.Delta,
                body);
        }
    }

    /// <summary>
    /// Reads a server-sent event stream as a sequence of JSON payloads.
    /// </summary>
    /// <remarks>
    /// The provider sends one <c>data:</c> field per event, but the format
    /// permits several that concatenate, so they are accumulated until the blank
    /// line that terminates the event.
    /// </remarks>
    private static async IAsyncEnumerable<JsonDocument> ReadEventStreamAsync(
        HttpResponseMessage response,
        [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        using (response)
        {
            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var reader = new StreamReader(stream);
            var data = new StringBuilder();

            while (await reader.ReadLineAsync(cancellationToken) is { } line)
            {
                if (line.Length == 0)
                {
                    if (TryParse(data.ToString()) is { } complete)
                    {
                        yield return complete;
                    }

                    data.Clear();
                    continue;
                }

                if (line.StartsWith("data:", StringComparison.Ordinal))
                {
                    data.Append(line.AsSpan(5).TrimStart());
                }

                // Comments and other fields — id, event, retry — carry nothing
                // this stream uses.
            }

            if (TryParse(data.ToString()) is { } trailing)
            {
                yield return trailing;
            }
        }
    }

    private static async Task<JsonDocument> ReadJsonAsync(
        HttpResponseMessage response,
        CancellationToken cancellationToken)
    {
        using (response)
        {
            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);

            return await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
        }
    }

    /// <summary>
    /// Parses one event's accumulated data, skipping what is not a payload.
    /// </summary>
    /// <remarks>
    /// The stream ends with a sentinel on some transports, and a keep-alive
    /// comment produces an empty event. Neither is an error.
    /// </remarks>
    private static JsonDocument? TryParse(string data)
    {
        if (data.Length == 0 || string.Equals(data, "[DONE]", StringComparison.Ordinal))
        {
            return null;
        }

        try
        {
            return JsonDocument.Parse(data);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>
    /// The wait before the next attempt.
    /// </summary>
    /// <remarks>
    /// The provider's own guidance wins over a guess. Jitter is added either
    /// way, so several turns that hit the same window do not all come back at
    /// the same instant.
    /// </remarks>
    private static TimeSpan BackoffFor(GeminiException error, int attempt)
    {
        var advised = error.RetryAfter
            ?? TimeSpan.FromMilliseconds(Math.Pow(2, attempt) * 250);

        return advised + TimeSpan.FromMilliseconds(Random.Shared.Next(250));
    }

    /// <summary>
    /// Whether a failure is the network rather than the provider's answer.
    /// </summary>
    /// <remarks>
    /// Cancellation is deliberately excluded: a cancelled turn must propagate
    /// as cancellation rather than be retried as a fault.
    /// </remarks>
    private static bool IsTransportFault(Exception exception) =>
        exception is HttpRequestException or IOException or JsonException
        || (exception is TaskCanceledException canceled && canceled.InnerException is TimeoutException);

    [LoggerMessage(
        EventId = 2100,
        Level = LogLevel.Warning,
        Message = "Retrying {Model} after {ErrorClass} (attempt {Attempt} of {MaxAttempts}), waiting {Delay}.")]
    private partial void LogRetrying(
        int attempt,
        int maxAttempts,
        ModelErrorClass errorClass,
        TimeSpan delay,
        string model);

    [LoggerMessage(
        EventId = 2101,
        Level = LogLevel.Information,
        Message = "Model {Model} rejected a thinking budget; the field will be omitted for it from now on.")]
    private partial void LogThinkingBudgetUnsupported(string model);
}
