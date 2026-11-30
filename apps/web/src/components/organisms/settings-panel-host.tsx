'use client';

import dynamic from 'next/dynamic';
import type { SettingsPanelId } from '@mindos/shared';
import type { WorkspaceState } from '@/hooks/use-workspace';

/**
 * Renders whichever configuration surface is open.
 *
 * Extracted because there are now two places a panel can be opened from — the
 * workspace rail, and a voice command on Mission Control — and mounting the
 * same five panels in both pages would be two lists to keep in step. This is
 * the one place that knows how a panel id becomes a rendered dialog.
 *
 * Every panel is code-split: a session that never opens one downloads none of
 * their form logic or validation schemas.
 */
const McpManager = dynamic(
  () => import('@/features/mcp').then((m) => m.McpManagerContainer),
  { ssr: false },
);
const AgentSettingsPanel = dynamic(
  () =>
    import('@/components/organisms/config-panels').then(
      (m) => m.AgentSettingsPanel,
    ),
  { ssr: false },
);
const GraphSettingsPanel = dynamic(
  () =>
    import('@/components/organisms/config-panels').then(
      (m) => m.GraphSettingsPanel,
    ),
  { ssr: false },
);
const AppearancePanel = dynamic(
  () =>
    import('@/components/organisms/config-panels').then((m) => m.AppearancePanel),
  { ssr: false },
);
const ShortcutsPanel = dynamic(
  () =>
    import('@/components/organisms/config-panels').then((m) => m.ShortcutsPanel),
  { ssr: false },
);

export function SettingsPanelHost({
  activePanel,
  onClose,
  workspace,
}: {
  activePanel: SettingsPanelId | null;
  onClose: () => void;
  workspace: WorkspaceState;
}) {
  if (!activePanel) return null;

  switch (activePanel) {
    case 'mcp':
      return <McpManager open onClose={onClose} />;
    case 'agent':
      return (
        <AgentSettingsPanel
          open
          onClose={onClose}
          settings={workspace.agentSettings}
          onChange={workspace.setAgentSettings}
        />
      );
    case 'graph':
      return (
        <GraphSettingsPanel
          open
          onClose={onClose}
          settings={workspace.graphSettings}
          onChange={workspace.setGraphSettings}
        />
      );
    case 'appearance':
      return (
        <AppearancePanel
          open
          onClose={onClose}
          settings={workspace.appearance}
          onChange={workspace.setAppearance}
        />
      );
    case 'shortcuts':
      return <ShortcutsPanel open onClose={onClose} />;
  }
}
