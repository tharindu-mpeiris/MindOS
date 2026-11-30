using MindOs.Service.Domain.Common;
using MindOs.Service.Domain.Enums;

namespace MindOs.Service.Domain.Features.Mcp;

/// <summary>
/// A configured Model Context Protocol server, and the last thing a probe
/// learned about it.
/// </summary>
public sealed class McpServer : AggregateRoot<Guid>, IAuditableEntity
{
    private McpServer(
        Guid id,
        Guid userId,
        string name,
        McpTransport transport)
        : base(id)
    {
        UserId = userId;
        Name = name;
        Transport = transport;
        Args = [];
        Headers = "{}";
        Environment = "{}";
        Enabled = true;
        Status = McpConnectionStatus.Unknown;
    }

    /// <summary>For EF Core materialisation only.</summary>
    private McpServer()
    {
        Name = string.Empty;
        Args = [];
        Headers = "{}";
        Environment = "{}";
    }

    /// <summary>The owning user.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Display name.</summary>
    public string Name { get; private set; }

    /// <summary>What the server provides.</summary>
    public string? Description { get; private set; }

    /// <summary>How the service connects to it.</summary>
    public McpTransport Transport { get; private set; }

    /// <summary>Executable to launch, for a stdio server.</summary>
    public string? Command { get; private set; }

    /// <summary>Arguments for <see cref="Command"/>.</summary>
    public IReadOnlyList<string> Args { get; private set; }

    /// <summary>Endpoint, for an SSE or HTTP server.</summary>
    public string? Url { get; private set; }

    /// <summary>Headers sent with each request, as JSONB.</summary>
    public string Headers { get; private set; }

    /// <summary>
    /// Environment variables for a stdio server, as JSONB.
    /// </summary>
    /// <remarks>
    /// Often holds credentials, so this column is excluded from the server
    /// listing projection and never reaches the client.
    /// </remarks>
    public string Environment { get; private set; }

    /// <summary>Whether the user has the server switched on.</summary>
    public bool Enabled { get; private set; }

    /// <summary>
    /// Whether this is the server new tool calls prefer.
    /// </summary>
    /// <remarks>
    /// At most one per user. Enforced by the handler clearing the flag on the
    /// others in the same transaction, because a partial unique index cannot
    /// express "at most one true per user" without also forbidding a second
    /// false.
    /// </remarks>
    public bool IsDefault { get; private set; }

    /// <summary>Last observed connectivity.</summary>
    public McpConnectionStatus Status { get; private set; }

    /// <summary>Why the last probe failed.</summary>
    public string? LastError { get; private set; }

    /// <summary>When the server was last probed.</summary>
    public DateTimeOffset? LastCheckedAt { get; private set; }

    /// <summary>How many tools the last successful probe enumerated.</summary>
    public int ToolCount { get; private set; }

    /// <inheritdoc />
    public DateTimeOffset CreatedAt { get; set; }

    /// <inheritdoc />
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Whether the server should be consulted for tools.</summary>
    public bool IsUsable => Enabled && Status == McpConnectionStatus.Connected;

    /// <summary>
    /// Registers a stdio server, launched as a child process.
    /// </summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="name">Display name.</param>
    /// <param name="command">Executable to launch.</param>
    /// <param name="args">Arguments.</param>
    /// <returns>The server, or a validation failure.</returns>
    public static Result<McpServer> CreateStdio(
        Guid userId,
        string name,
        string command,
        IReadOnlyList<string>? args)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            return Result.Failure<McpServer>(McpErrors.NameRequired);
        }

        if (string.IsNullOrWhiteSpace(command))
        {
            return Result.Failure<McpServer>(McpErrors.CommandRequired);
        }

        return Result.Success(new McpServer(Guid.CreateVersion7(), userId, name.Trim(), McpTransport.Stdio)
        {
            Command = command.Trim(),
            Args = args ?? [],
        });
    }

    /// <summary>
    /// Registers a remote server reached over SSE or HTTP.
    /// </summary>
    /// <param name="userId">The owning user.</param>
    /// <param name="name">Display name.</param>
    /// <param name="transport">Which remote transport.</param>
    /// <param name="url">The endpoint.</param>
    /// <returns>The server, or a validation failure.</returns>
    public static Result<McpServer> CreateRemote(
        Guid userId,
        string name,
        McpTransport transport,
        string url)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            return Result.Failure<McpServer>(McpErrors.NameRequired);
        }

        if (transport is McpTransport.Stdio)
        {
            return Result.Failure<McpServer>(McpErrors.TransportMismatch);
        }

        if (!Uri.TryCreate(url, UriKind.Absolute, out var parsed)
            || (parsed.Scheme != Uri.UriSchemeHttp && parsed.Scheme != Uri.UriSchemeHttps))
        {
            return Result.Failure<McpServer>(McpErrors.UrlInvalid);
        }

        return Result.Success(new McpServer(Guid.CreateVersion7(), userId, name.Trim(), transport)
        {
            Url = parsed.ToString(),
        });
    }

    /// <summary>Records a successful probe.</summary>
    /// <param name="toolCount">How many tools were enumerated.</param>
    /// <param name="now">Current instant.</param>
    public void MarkConnected(int toolCount, DateTimeOffset now)
    {
        Status = McpConnectionStatus.Connected;
        ToolCount = toolCount;
        LastError = null;
        LastCheckedAt = now;
    }

    /// <summary>Records a failed probe.</summary>
    /// <param name="error">Why it failed.</param>
    /// <param name="now">Current instant.</param>
    public void MarkError(string error, DateTimeOffset now)
    {
        Status = McpConnectionStatus.Error;
        LastError = error;
        LastCheckedAt = now;
    }

    /// <summary>Records that a probe is in flight.</summary>
    public void MarkProbing() => Status = McpConnectionStatus.Connecting;

    /// <summary>Switches the server on or off.</summary>
    /// <param name="enabled">Whether it should be consulted.</param>
    public void SetEnabled(bool enabled)
    {
        Enabled = enabled;

        if (!enabled)
        {
            // Disabling supersedes whatever the last probe found, so the UI
            // does not show a disabled server as connected.
            Status = McpConnectionStatus.Disabled;
            IsDefault = false;
        }
        else if (Status == McpConnectionStatus.Disabled)
        {
            Status = McpConnectionStatus.Unknown;
        }
    }

    /// <summary>Makes this the preferred server, or clears the flag.</summary>
    /// <param name="isDefault">Whether it should be preferred.</param>
    public void SetDefault(bool isDefault) => IsDefault = isDefault && Enabled;

    /// <summary>Edits the server's descriptive and connection fields.</summary>
    /// <param name="name">New name, or null to leave unchanged.</param>
    /// <param name="description">New description, or null to leave unchanged.</param>
    /// <param name="headers">New headers document, or null to leave unchanged.</param>
    /// <param name="environment">New environment document, or null to leave unchanged.</param>
    public void Update(string? name, string? description, string? headers, string? environment)
    {
        if (!string.IsNullOrWhiteSpace(name))
        {
            Name = name.Trim();
        }

        if (description is not null)
        {
            Description = description;
        }

        if (!string.IsNullOrWhiteSpace(headers))
        {
            Headers = headers;
        }

        if (!string.IsNullOrWhiteSpace(environment))
        {
            Environment = environment;
        }
    }
}
