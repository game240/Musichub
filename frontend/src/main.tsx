import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { hasAuthSessionHint, useAuthStore } from './stores/authStore';
import { isAuthenticatedRoutePath, preloadRouteChunksForPath } from './utils/routePreload';

if (typeof window !== 'undefined') {
  const initialPathname = window.location.pathname;
  const isAuthRoute = isAuthenticatedRoutePath(initialPathname);
  if (hasAuthSessionHint() || isAuthRoute) {
    void useAuthStore.getState().checkAuthSession({ forceRefresh: isAuthRoute });
    preloadRouteChunksForPath(initialPathname);
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
