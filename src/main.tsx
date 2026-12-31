import './lib/pwaInstall.ts';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { PreferencesProvider } from './contexts/PreferencesContext.tsx';
import { initPwaAutoUpdater } from './lib/swUpdate.ts';
import './index.css';

// Register the dedicated User PWA service worker strictly scoped to /app/
initPwaAutoUpdater('Vortex', {
  appMode: 'user',
  scope: '/app/',
  swUrl: '/app/sw.js',
});

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <App />
  </PreferencesProvider>
);
