import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './setup-wizard.css';
import { SetupWizardAuto } from './components/SetupWizardAuto';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <SetupWizardAuto />
  </React.StrictMode>
);
