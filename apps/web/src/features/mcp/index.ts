/**
 * Public surface of the MCP feature.
 *
 * The only legal import path from outside the feature. Internals
 * (`api/`, `hooks/`) stay free to change without breaking consumers, and the
 * ESLint boundary rule enforces it.
 */
export { useMcpServers, type UseMcpServers } from './hooks/use-mcp-servers';
export { McpManagerContainer } from './components/mcp-manager-container';
export { mcpKeys } from './api/keys';
export { mcpApi } from './api/mcp.api';
