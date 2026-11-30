using Microsoft.AspNetCore.Diagnostics;
using MindOs.Service.Api.Authentication;
using MindOs.Service.Api.Configuration;
using MindOs.Service.Api.Endpoints;
using MindOs.Service.Api.Endpoints.Authentication;
using MindOs.Service.Api.Endpoints.Missions;
using MindOs.Service.Api.Endpoints.Voice;
using MindOs.Service.Api.Hubs;
using MindOs.Service.Api.Serialization;
using MindOs.Service.Application.Features.Missions.Ports;
using MindOs.Service.Application;
using MindOs.Service.Application.Abstractions.Identity;
using MindOs.Service.Domain.Common;
using MindOs.Service.Infrastructure;
using Scalar.AspNetCore;
using Serilog;

// A bootstrap logger, so a failure while the host is still being built is
// recorded rather than lost to the console.
Log.Logger = new LoggerConfiguration()
    .WriteTo.Console()
    .CreateBootstrapLogger();

try
{
    var builder = WebApplication.CreateBuilder(args);

    builder.Host.UseSerilog((context, services, configuration) => configuration
        .ReadFrom.Configuration(context.Configuration)
        .ReadFrom.Services(services)
        .Enrich.FromLogContext());

    builder.Services.AddOptions<ClientAppOptions>()
        .Bind(builder.Configuration.GetSection(ClientAppOptions.SectionName))
        .ValidateDataAnnotations()
        .ValidateOnStart();

    builder.Services.AddApplication();
    builder.Services.AddInfrastructure(builder.Configuration);
    builder.Services.AddMindOsAuthentication(builder.Configuration);

    builder.Services.AddHttpContextAccessor();

    // Registered twice on purpose: handlers depend on the port, while the
    // auth endpoints need the session id, which only the concrete type
    // exposes. Scoped to the request either way, and the same instance.
    builder.Services.AddScoped<HttpContextCurrentUser>();
    builder.Services.AddScoped<ICurrentUser>(provider =>
        provider.GetRequiredService<HttpContextCurrentUser>());

    builder.Services.AddCors(cors => cors.AddDefaultPolicy(policy => policy
        .WithOrigins(builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [])
        .AllowAnyHeader()
        .AllowAnyMethod()
        // The refresh token travels as a cookie, so the browser must be
        // allowed to send credentials cross-origin.
        .AllowCredentials()));

    // Applies to minimal-API responses and to SignalR payloads alike, so a
    // mission status is the same string whether it arrives over HTTP or the
    // hub.
    builder.Services.ConfigureHttpJsonOptions(json =>
        json.SerializerOptions.Converters.Add(new EnumWireJsonConverter()));

    builder.Services
        .AddSignalR()
        .AddJsonProtocol(protocol =>
            protocol.PayloadSerializerOptions.Converters.Add(new EnumWireJsonConverter()));

    builder.Services.AddScoped<IMissionNotifier, MissionNotifier>();
    builder.Services.AddVoiceRateLimiting(builder.Configuration);

    builder.Services.AddProblemDetails();
    builder.Services.AddOpenApi();
    builder.Services.AddHealthChecks();

    var app = builder.Build();

    // Turns an unhandled exception into problem details without leaking the
    // stack trace. Anything reaching here is a fault, not a domain failure —
    // those come back as a Result and never throw.
    app.UseExceptionHandler(handler => handler.Run(async context =>
    {
        var feature = context.Features.Get<IExceptionHandlerFeature>();

        Log.Error(feature?.Error, "Unhandled exception on {Method} {Path}.",
            context.Request.Method, context.Request.Path);

        context.Response.StatusCode = StatusCodes.Status500InternalServerError;

        await context.Response.WriteAsJsonAsync(new
        {
            status = StatusCodes.Status500InternalServerError,
            title = "The request could not be completed.",
            code = "server.unhandled",
        });
    }));

    app.UseSerilogRequestLogging();

    if (app.Environment.IsDevelopment())
    {
        app.MapOpenApi();
        app.MapScalarApiReference();
    }

    app.UseCors();
    app.UseAuthentication();
    app.UseAuthorization();

    // After authentication, because the voice limit is partitioned by user.
    app.UseRateLimiter();

    app.MapHealthChecks("/health").AllowAnonymous();
    app.MapAuthEndpoints();
    app.MapMissionEndpoints();
    app.MapVoiceEndpoints();
    app.MapInternalVoiceEndpoints();
    app.MapHub<MissionHub>(MissionHub.Route);

    Log.Information("MindOS service starting in {Environment}.", app.Environment.EnvironmentName);

    await app.RunAsync();

    return 0;
}
catch (Exception exception)
{
    Log.Fatal(exception, "MindOS service failed to start.");
    return 1;
}
finally
{
    await Log.CloseAndFlushAsync();
}
