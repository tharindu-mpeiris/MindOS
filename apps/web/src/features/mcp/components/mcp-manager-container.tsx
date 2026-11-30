'use client';

import { McpManager } from '@/components/organisms/mcp-manager';
import { useMcpServers } from '../hooks/use-mcp-servers';

/**
 * Connects the MCP organism to its data.
 *
 * This is the seam that keeps `components/` free of I/O: the container owns
 * fetching and mutation, the organism owns presentation. Fetching stays lazy —
 * `enabled: open` means the list costs nothing until the panel is opened.
 */
export function McpManagerContainer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const mcp = useMcpServers({ enabled: open });
  return <McpManager open={open} onClose={onClose} mcp={mcp} />;
}
