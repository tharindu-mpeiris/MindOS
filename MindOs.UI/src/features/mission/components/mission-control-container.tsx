import { MicroLabel } from '@/components/atoms/micro-label';
import { Spinner } from '@/components/atoms/spinner';
import { MissionControlPage } from '@/components/pages/mission-control-page';
import { NoMissionPage } from '@/components/pages/no-mission-page';
import { AuthShell } from '@/components/templates/auth-shell';
import { ApiError } from '@/lib/api-error';
import { useAuth } from '@/features/auth';
import {
  useActiveMission,
  useAdvanceMission,
  useCreateMission,
  useSetMissionStatus,
  useSetObjectiveStatus,
} from '@/features/mission/hooks/use-mission';
import { useMissionVoice } from '@/features/mission/hooks/use-mission-voice';
import { useMissionStream } from '@/features/mission/hooks/use-mission-stream';

/**
 * Supplies Mission Control with its data and keeps it live.
 *
 * Four states, each with its own surface: loading, no mission, a transport
 * failure, and the HUD itself. Separating them here is what keeps the page a
 * pure function of a snapshot.
 */
export function MissionControlContainer() {
  const { signOut } = useAuth();

  const { data: snapshot, isPending, error } = useActiveMission();

  // Subscribes once a mission is known. Passing undefined before then keeps the
  // hook from opening a connection it would have to close a moment later.
  const streamStatus = useMissionStream(snapshot?.mission.id);

  const createMission = useCreateMission();
  const advanceMission = useAdvanceMission(snapshot?.mission.id);
  const setObjectiveStatus = useSetObjectiveStatus(snapshot?.mission.id);
  const setMissionStatus = useSetMissionStatus(snapshot?.mission.id);

  // Registered before the early returns below, as hooks must be. Voice reaches
  // the same mutations the HUD's own controls use.
  useMissionVoice(snapshot, {
    create: createMission.mutateAsync,
    advance: advanceMission.mutateAsync,
    setObjective: (objectiveId, status) => setObjectiveStatus.mutateAsync({ objectiveId, status }),
    setStatus: setMissionStatus.mutateAsync,
    signOut,
  });

  if (isPending) {
    return (
      <AuthShell>
        <div className="flex flex-col items-center gap-4" role="status">
          <Spinner size={22} className="text-accent2" />
          <MicroLabel>Loading mission</MicroLabel>
        </div>
      </AuthShell>
    );
  }

  // A 404 means there is no mission, which is a normal state and not an error.
  const hasNoMission = error instanceof ApiError && error.status === 404;

  if (hasNoMission || snapshot === undefined) {
    return (
      <NoMissionPage
        isCreating={createMission.isPending}
        error={
          createMission.error instanceof ApiError
            ? createMission.error.message
            : error !== null && !hasNoMission
              ? 'The mission service is not responding.'
              : undefined
        }
        onCreate={(input) => {
          createMission.mutate(input);
        }}
        onSignOut={() => {
          void signOut();
        }}
      />
    );
  }

  return (
    <MissionControlPage
      snapshot={snapshot}
      streamStatus={streamStatus}
      isAdvancing={advanceMission.isPending}
      onAdvance={() => {
        advanceMission.mutate(true);
      }}
      onToggleObjective={(objectiveId, next) => {
        setObjectiveStatus.mutate({ objectiveId, status: next });
      }}
      onSignOut={() => {
        void signOut();
      }}
    />
  );
}
