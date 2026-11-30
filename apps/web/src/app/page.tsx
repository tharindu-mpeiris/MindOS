import { MissionControlContainer } from '@/features/mission';

/**
 * MINDOS Mission Control — the product's only surface.
 *
 * There is no routing: the mission, the agent, and every configuration panel
 * are state on this page. Settings are reached by voice or by the agent's tool
 * call, and open as modals over the HUD.
 */
export default function RootPage() {
  return <MissionControlContainer />;
}
