import React, { useCallback, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './setup-wizard.css';
import { SetupWizardAuto } from './components/SetupWizardAuto';
import { LandingPage } from './components/LandingPage';
import { acceptTerms, getTermsAcceptance } from './termsAcceptance';

// Hash routing (no router dependency, works with the Firebase "**" rewrite):
//   '' | '#/'        -> welcome / landing page (app intro + terms acceptance)
//   '#/app'          -> main dashboard (requires terms acceptance)
// The Google OAuth callback redirects to the site root with
// ?auth_success / ?auth_error — those returns are treated as already-accepted
// (the visitor passed the gate before signing in) and routed to the dashboard.
const APP_HASH = '#/app';

function hasOAuthReturn(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.has('auth_success') || params.has('auth_error');
}

function getInitialRoute(): 'landing' | 'app' {
  if (hasOAuthReturn()) {
    acceptTerms();
    return 'app';
  }
  if (window.location.hash === APP_HASH && getTermsAcceptance()) return 'app';
  return 'landing';
}

const Root: React.FC = () => {
  const [route, setRoute] = useState<'landing' | 'app'>(getInitialRoute);
  const [acceptance, setAcceptance] = useState(() => getTermsAcceptance());

  const goToApp = useCallback(() => {
    if (window.location.hash !== APP_HASH) {
      window.location.hash = APP_HASH;
    } else {
      setRoute('app');
      window.scrollTo({ top: 0 });
    }
  }, []);

  const handleAccept = useCallback(() => {
    setAcceptance(acceptTerms());
    goToApp();
  }, [goToApp]);

  useEffect(() => {
    const syncRouteFromHash = () => {
      if (window.location.hash === APP_HASH) {
        // Dashboard is gated behind terms acceptance.
        if (!getTermsAcceptance()) {
          window.location.hash = '#/';
          setRoute('landing');
          return;
        }
        setRoute('app');
      } else {
        setRoute('landing');
      }
      window.scrollTo({ top: 0 });
    };

    // OAuth return lands on the root without a hash — normalize to #/app.
    if (hasOAuthReturn() && window.location.hash !== APP_HASH) {
      window.location.hash = APP_HASH;
      return;
    }

    syncRouteFromHash();
    window.addEventListener('hashchange', syncRouteFromHash);
    return () => window.removeEventListener('hashchange', syncRouteFromHash);
  }, []);

  if (route === 'app') {
    return (
      <>
        <App />
        <SetupWizardAuto />
      </>
    );
  }

  return (
    <LandingPage
      existingAcceptance={acceptance}
      onAccept={handleAccept}
      onEnterApp={goToApp}
    />
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
