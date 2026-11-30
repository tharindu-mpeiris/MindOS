import { Navigate, Route, Routes } from 'react-router-dom';
import { IdleWarningDialog } from '@/components/organisms/idle-warning-dialog';
import { RequireAuth, SignInContainer } from '@/features/auth';
import { MissionControlContainer } from '@/features/mission';
import { VoiceDockContainer } from '@/features/voice';

/**
 * The route table.
 *
 * Two routes today: the sign-in screen and Mission Control behind a guard. The
 * previous client had no router at all — it rendered one surface and opened
 * everything else as a modal over it — so this is the first place routing
 * exists, and it exists because sign-in genuinely is a separate screen.
 *
 * The idle warning is mounted outside the routes so it reaches the user
 * whatever they are looking at, and survives navigation between them.
 */
export function App() {
  return (
    <>
      <Routes>
        <Route path="/signin" element={<SignInContainer />} />

        <Route
          path="/"
          element={
            <RequireAuth>
              <MissionControlContainer />
              {/* Beside the page rather than inside it, so a conversation
                  survives the page switching between its states. */}
              <VoiceDockContainer />
            </RequireAuth>
          }
        />

        {/* An unknown path goes to the root, which the guard then resolves to
            either Mission Control or sign-in. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      <IdleWarningDialog />
    </>
  );
}
