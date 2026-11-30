namespace MindOs.Service.Domain.Enums;

/// <summary>Where a tool's implementation comes from.</summary>
public enum ToolSource
{
    /// <summary>Compiled into the service.</summary>
    Builtin = 0,

    /// <summary>Exposed by a configured MCP server.</summary>
    Mcp = 1,

    /// <summary>A plain HTTP endpoint.</summary>
    Http = 2,
}

/// <summary>
/// What a tool is capable of doing, which decides whether its execution needs
/// explicit confirmation.
/// </summary>
/// <remarks>
/// <see cref="Write"/> and <see cref="External"/> are gated behind a
/// confirmation prompt; <see cref="Read"/> is not. Approval is always carried
/// by an execution id — never inferred from the conversation — so a model
/// cannot talk its way past the gate.
/// </remarks>
public enum SideEffectClass
{
    /// <summary>Observes only. Safe to run unattended.</summary>
    Read = 0,

    /// <summary>Changes stored state.</summary>
    Write = 1,

    /// <summary>Reaches a third-party system.</summary>
    External = 2,
}

/// <summary>How the service connects to an MCP server.</summary>
public enum McpTransport
{
    /// <summary>Local child process over standard input/output.</summary>
    Stdio = 0,

    /// <summary>Server-sent events.</summary>
    Sse = 1,

    /// <summary>Streamable HTTP.</summary>
    Http = 2,
}

/// <summary>Last observed connectivity of a configured MCP server.</summary>
public enum McpConnectionStatus
{
    /// <summary>Never probed.</summary>
    Unknown = 0,

    /// <summary>A probe is in flight.</summary>
    Connecting = 1,

    /// <summary>Reachable, tools enumerated.</summary>
    Connected = 2,

    /// <summary>The last probe failed.</summary>
    Error = 3,

    /// <summary>Configured but switched off by the user.</summary>
    Disabled = 4,
}
