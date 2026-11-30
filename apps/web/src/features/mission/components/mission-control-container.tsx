'use client';

import { useEffect } from 'react';
import {
  MissionControlEmpty,
  MissionControlPage,
} from '@/components/pages/mission-control-page';
import { SettingsPanelHost } from '@/components/organisms/settings-panel-host';
import { useVoiceAgent } from '@/hooks/use-voice-agent';
import { WorkspaceContext, useWorkspaceState } from '@/hooks/use-workspace';
import { MissionControlSkeleton } from './mission-control-skeleton';
import { useMission } from '../hooks/use-mission';

/**
 * Connects the data layer to the presentation.
 *
 * The page component takes a snapshot and a set of callbacks — it has no idea
 * whether those came from a fetch, a socket, or a test fixture. This container
 * is the only place the two meet, which is what keeps the whole HUD renderable
 * from a plain object.
 *
 * `useVoiceAgent` is mounted here, once. It owns a socket to the agent
 * namespace, and mounting it a second time anywhere on this page would open a
 * second conversation and split the user's turns across the two.
 *
 * Mission Control also hosts the settings panels, because this is where the
 * agent lives: "open MCP configuration" has to open something on the screen the
 * user is actually looking at, not on a page they would have to navigate to.
 */
export function MissionControlContainer() {
  const { snapshot, loading, error } = useMission();
  const agent = useVoiceAgent();
  const workspace = useWorkspaceState();

  const { uiAction, consumeUiAction } = agent;
  const { openPanel, closePanel } = workspace;

  // Apply whatever the agent asked for, then clear it — otherwise closing a
  // panel by hand would leave the request standing and immediately reopen it.
  useEffect(() => {
    if (!uiAction) return;
    if (uiAction.type === 'open_panel') openPanel(uiAction.panel);
    else closePanel();
    consumeUiAction();
  }, [uiAction, openPanel, closePanel, consumeUiAction]);

  if (loading) return <MissionControlSkeleton />;

  const body =
    error && !snapshot ? (
      <MissionControlEmpty message={error} />
    ) : !snapshot ? (
      <MissionControlEmpty />
    ) : (
      <MissionControlPage
        snapshot={snapshot}
        onAsk={agent.ask}
        voice={{
          state: agent.state,
          listening: agent.listening,
          awake: agent.awake,
          supported: agent.supported,
          connected: agent.connected,
          micPermission: agent.micPermission,
          level: agent.level,
          transcript: agent.transcript,
          reply: agent.reply,
          error: agent.error,
          onEnableVoice: agent.enableVoice,
        }}
      />
    );

  return (
    <WorkspaceContext.Provider value={workspace}>
      {body}
      <SettingsPanelHost
        activePanel={workspace.activePanel}
        onClose={closePanel}
        workspace={workspace}
      />
    </WorkspaceContext.Provider>
  );
}
