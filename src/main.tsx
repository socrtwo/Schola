import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './app/App';
import { BootProvider } from './app/BootContext';
import { applyDisplayPrefs, loadDisplayPrefs } from './app/display';
import { Startup } from './app/Startup';
import { SchoolProvider } from './core/react';
import { captureAuthLink } from './storage/supabase/authLink';
import { ToastProvider } from './ui';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces';
import './index.css';

// Links from Supabase emails (invitations, password resets) are read before the router sees the address.
captureAuthLink();

// Larger text and high contrast apply before anything is drawn.
applyDisplayPrefs(loadDisplayPrefs());

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Startup>
      {boot => (
        <BootProvider info={boot.info}>
          <SchoolProvider store={boot.store} auth={boot.auth} publicApi={boot.publicApi} mail={boot.mail}>
            <ToastProvider>
              <HashRouter>
                <App />
              </HashRouter>
            </ToastProvider>
          </SchoolProvider>
        </BootProvider>
      )}
    </Startup>
  </React.StrictMode>,
);
