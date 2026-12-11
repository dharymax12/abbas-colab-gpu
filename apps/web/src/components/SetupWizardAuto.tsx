import React, { useEffect, useState } from 'react';
import { fetchAuthStatus, fetchColabStatus } from '../api';
import { SetupWizard } from './SetupWizard';

export const SetupWizardAuto: React.FC = () => {
  const [authenticated, setAuthenticated] = useState(false);
  const [hasColabScope, setHasColabScope] = useState(false);
  const [activeRuntime, setActiveRuntime] = useState<any>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const auth = await fetchAuthStatus();
        if (cancelled) return;
        setAuthenticated(auth.authenticated);
        setHasColabScope(auth.hasColabScope);
        if (auth.authenticated) {
          const status = await fetchColabStatus();
          if (!cancelled) setActiveRuntime(status.activeRuntime);
        }
      } catch {
        if (!cancelled) {
          setAuthenticated(false);
          setHasColabScope(false);
        }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <SetupWizard
      authenticated={authenticated}
      hasColabScope={hasColabScope}
      activeRuntime={activeRuntime}
      onRuntimeReady={() => undefined}
      onGpuVerified={() => undefined}
      onLog={() => undefined}
    />
  );
};
