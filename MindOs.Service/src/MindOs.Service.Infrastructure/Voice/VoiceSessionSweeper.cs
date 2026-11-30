using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Abstractions.Time;
using MindOs.Service.Application.Features.Voice.Commands;
using MindOs.Service.Infrastructure.Configuration;

namespace MindOs.Service.Infrastructure.Voice;

/// <summary>
/// Periodically closes voice sessions whose end was never reported.
/// </summary>
/// <remarks>
/// <para>
/// A session normally ends three ways — the browser, the worker, or the user's
/// next start — but a crashed browser on a worker that also died reports
/// nothing, and that user may never start another. Without this, such rows sit
/// "active" forever and every live-session count and duration figure is wrong.
/// </para>
/// <para>
/// The work goes through the dispatcher like any request, so it is logged and
/// validated by the same pipeline. Running on several instances at once is
/// harmless: closing is idempotent and the first reason recorded stands.
/// </para>
/// </remarks>
internal sealed partial class VoiceSessionSweeper : BackgroundService
{
    private readonly IServiceScopeFactory _scopes;
    private readonly IDateTimeProvider _clock;
    private readonly VoiceOptions _options;
    private readonly ILogger<VoiceSessionSweeper> _logger;

    public VoiceSessionSweeper(
        IServiceScopeFactory scopes,
        IDateTimeProvider clock,
        IOptions<VoiceOptions> options,
        ILogger<VoiceSessionSweeper> logger)
    {
        _scopes = scopes;
        _clock = clock;
        _options = options.Value;
        _logger = logger;
    }

    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(_options.SweepInterval);

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await SweepOnceAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception exception)
            {
                // One failed sweep (a database blip) must not stop the next.
                LogFailed(exception);
            }
        }
    }

    private async Task SweepOnceAsync(CancellationToken cancellationToken)
    {
        await using var scope = _scopes.CreateAsyncScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<IDispatcher>();
        var now = _clock.UtcNow;

        await dispatcher.SendAsync(
            new CloseAbandonedVoiceSessionsCommand(
                ConnectingStartedBefore: now - _options.ConnectTimeout,
                OpenStartedBefore: now - _options.MaxSessionDuration),
            cancellationToken);
    }

    [LoggerMessage(EventId = 5100, Level = LogLevel.Warning, Message = "Voice session sweep failed; retrying next interval.")]
    private partial void LogFailed(Exception exception);
}
