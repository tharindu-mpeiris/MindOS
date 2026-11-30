using MindOs.Service.Domain.Common;

namespace MindOs.Service.Domain.Features.Mcp;

/// <summary>Every failure the MCP feature can produce.</summary>
public static class McpErrors
{
    /// <summary>No server matches the given id for this user.</summary>
    public static readonly DomainError NotFound =
        DomainError.NotFound("mcp.server_not_found", "That MCP server is not configured.");

    /// <summary>The server was submitted without a name.</summary>
    public static readonly DomainError NameRequired =
        DomainError.Validation("mcp.name_required", "An MCP server needs a name.");

    /// <summary>A stdio server was submitted without a command to launch.</summary>
    public static readonly DomainError CommandRequired =
        DomainError.Validation("mcp.command_required", "A stdio server needs a command to run.");

    /// <summary>A remote server was submitted with an unusable endpoint.</summary>
    public static readonly DomainError UrlInvalid =
        DomainError.Validation("mcp.url_invalid", "That is not a valid http or https URL.");

    /// <summary>
    /// A remote server was requested with the stdio transport, or the reverse.
    /// </summary>
    public static readonly DomainError TransportMismatch =
        DomainError.Validation(
            "mcp.transport_mismatch",
            "A stdio server is created with a command, not a URL.");

    /// <summary>The probe could not reach the server.</summary>
    public static readonly DomainError ProbeFailed =
        DomainError.External("mcp.probe_failed", "That MCP server could not be reached.");
}
