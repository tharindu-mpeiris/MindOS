/**
 * The mission feature's public surface.
 *
 * Everything outside this feature imports from here, so the internal layout can
 * change without a search-and-replace across the app.
 */
export { MissionControlContainer } from '@/features/mission/components/mission-control-container';
export { useActiveMission } from '@/features/mission/hooks/use-mission';
export { useMissionStream, type StreamStatus } from '@/features/mission/hooks/use-mission-stream';
export type { Mission, MissionSnapshot, MissionPhase } from '@/features/mission/types';
