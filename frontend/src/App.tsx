import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { hasAuthSessionHint, useAuthStore } from './stores/authStore';
import { isAuthenticatedRoutePath, preloadRouteChunksForPath } from './utils/routePreload';
import { AppLayout } from './components/templates/AppLayout';
import { QuotaIndicator } from './components/organisms/QuotaIndicator';
import { FloatingTagSyncWidget } from './components/organisms/FloatingTagSyncWidget';
import { LyricsJobProgressModal } from './components/organisms/LyricsJobProgressModal';
import { AccountDropdown } from './components/organisms/AccountDropdown';
import { AppSidebar } from './components/organisms/AppSidebar';
import { Skeleton } from './components/atoms/Skeleton';
import { TooltipProvider } from './components/atoms/Tooltip';
import { ToastContainer } from './components/organisms/ToastContainer';
import { InstallAppButton } from './components/atoms/InstallAppButton';
import { HomePageSkeleton } from './components/pages/home/HomePageSkeleton';
import { LibraryPageSkeleton } from './components/pages/library/LibraryPageSkeleton';
import { PlaylistDetailSkeleton } from './components/pages/playlists/detail/PlaylistDetailSkeleton';

const FOREGROUND_REFRESH_THROTTLE_MS = 60_000;

const LoginPage = lazy(() =>
  import('./components/pages/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const HomePage = lazy(() =>
  import('./components/pages/home/HomePage').then((m) => ({ default: m.HomePage })),
);
const LibraryPage = lazy(() =>
  import('./components/pages/library/LibraryPage').then((m) => ({ default: m.LibraryPage })),
);
const GlobalPlayer = lazy(() =>
  import('./components/pages/player/GlobalPlayer').then((m) => ({ default: m.GlobalPlayer })),
);
const AccountSecurityModal = lazy(() =>
  import('./components/organisms/AccountSecurityModal').then((m) => ({
    default: m.AccountSecurityModal,
  })),
);
const PrivacyPolicyPage = lazy(() =>
  import('./components/pages/legal/PrivacyPolicyPage').then((m) => ({
    default: m.PrivacyPolicyPage,
  })),
);
const TermsOfServicePage = lazy(() =>
  import('./components/pages/legal/TermsOfServicePage').then((m) => ({
    default: m.TermsOfServicePage,
  })),
);
const AdminUsersPage = lazy(() =>
  import('./components/pages/admin/users/AdminUsersPage').then((m) => ({
    default: m.AdminUsersPage,
  })),
);
const LandingPage = lazy(() =>
  import('./components/pages/landing/LandingPage').then((m) => ({ default: m.LandingPage })),
);
const PlaylistDetailPage = lazy(() =>
  import('./components/pages/playlists/detail/PlaylistDetailPage').then((m) => ({
    default: m.PlaylistDetailPage,
  })),
);

type AppRoute =
  | 'home'
  | 'library'
  | 'playlist-detail'
  | 'privacy'
  | 'terms'
  | 'admin-users'
  | 'about'
  | 'login'
  | null;

const getPlaylistIdFromPath = (): number | null => {
  const match = window.location.pathname.toLowerCase().match(/^\/playlists\/(\d+)\/?$/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const getRouteFromPath = (): AppRoute => {
  const path = window.location.pathname.toLowerCase();
  if (path === '/privacy' || path === '/privacy-policy') return 'privacy';
  if (path === '/terms' || path === '/terms-of-service') return 'terms';
  if (path === '/admin' || path === '/admin/users') return 'admin-users';
  if (path === '/about') return 'about';
  if (path === '/login') return 'login';
  if (path === '/library' || path === '/tracks') return 'library';
  if (/^\/playlists\/\d+\/?$/.test(path)) return 'playlist-detail';
  if (path === '/' || path === '') return 'home';
  return null;
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2, // 2 minutes
      retry: 1,
    },
  },
});

const FullScreenFallback: React.FC = () => (
  <div className="min-h-screen bg-[#08090a] flex flex-col items-center justify-center gap-3">
    <div className="w-7 h-7 border-2 border-[#5e6ad2] border-t-transparent rounded-full animate-spin" />
    <p className="text-xs text-neutral-400">담음 불러오는 중...</p>
  </div>
);

const HeaderStatusSkeleton: React.FC = () => (
  <>
    <div className="hidden md:flex flex-col gap-1.5 w-45">
      <div className="flex items-center justify-between">
        <Skeleton className="h-3 w-14 rounded" />
        <Skeleton className="h-3 w-20 rounded" />
      </div>
      <Skeleton className="w-full h-1.5 rounded-full" />
    </div>
    <div className="md:pl-3 md:border-l border-white/8 flex items-center gap-2 pl-2 pr-1.5 py-1">
      <Skeleton className="w-7 h-7 rounded-full" />
      <Skeleton className="hidden sm:block h-3.5 w-16 rounded" />
    </div>
  </>
);

const AppContent: React.FC = () => {
  const { user, isAuthenticated, isLoading, checkAuthSession, logout } = useAuthStore();
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [currentRoute, setCurrentRoute] = useState<AppRoute>(getRouteFromPath);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<number | null>(
    getPlaylistIdFromPath,
  );
  const [legalOrigin, setLegalOrigin] = useState<'login' | 'about' | 'home' | null>(null);
  const hasSessionHint = useMemo(() => hasAuthSessionHint(), []);
  const lastForegroundRefreshAtRef = useRef(0);
  const previousScreenRef = useRef({ route: currentRoute, playlistId: selectedPlaylistId });
  const [isInitializingAuth, setIsInitializingAuth] = useState(() => {
    return isAuthenticatedRoutePath(window.location.pathname);
  });

  useEffect(() => {
    const isAuthenticatedRoute = isAuthenticatedRoutePath(window.location.pathname);
    if (hasAuthSessionHint() || isAuthenticatedRoute) {
      lastForegroundRefreshAtRef.current = Date.now();
    }
    checkAuthSession({ forceRefresh: isAuthenticatedRoute }).finally(() => {
      setIsInitializingAuth(false);
    });
  }, [checkAuthSession]);

  const refreshSessionOnForeground = useCallback(() => {
    if (document.visibilityState === 'hidden' || !hasAuthSessionHint()) {
      return;
    }

    const now = Date.now();
    if (now - lastForegroundRefreshAtRef.current < FOREGROUND_REFRESH_THROTTLE_MS) {
      return;
    }

    lastForegroundRefreshAtRef.current = now;
    void checkAuthSession({ forceRefresh: true });
  }, [checkAuthSession]);

  useEffect(() => {
    document.addEventListener('visibilitychange', refreshSessionOnForeground);
    window.addEventListener('focus', refreshSessionOnForeground);
    return () => {
      document.removeEventListener('visibilitychange', refreshSessionOnForeground);
      window.removeEventListener('focus', refreshSessionOnForeground);
    };
  }, [refreshSessionOnForeground]);

  useEffect(() => {
    const previousScreen = previousScreenRef.current;
    previousScreenRef.current = { route: currentRoute, playlistId: selectedPlaylistId };

    const enteredNewScreen =
      previousScreen.route !== currentRoute || previousScreen.playlistId !== selectedPlaylistId;
    const isPublicScreen = currentRoute === 'login' || currentRoute === 'about';
    if (
      !enteredNewScreen ||
      !isAuthenticated ||
      isPublicScreen ||
      previousScreen.route === 'login'
    ) {
      return;
    }

    lastForegroundRefreshAtRef.current = Date.now();
    void checkAuthSession({ forceRefresh: true });
  }, [checkAuthSession, currentRoute, isAuthenticated, selectedPlaylistId]);

  // Preload the active route chunk in parallel with auth session refresh for returning users
  useEffect(() => {
    if (!hasSessionHint) {
      return;
    }
    preloadRouteChunksForPath(window.location.pathname);
  }, [hasSessionHint, currentRoute]);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentRoute(getRouteFromPath());
      setSelectedPlaylistId(getPlaylistIdFromPath());
      setIsMobileDrawerOpen(false);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const toggleMobileDrawer = useCallback(() => {
    setIsMobileDrawerOpen((prev) => !prev);
  }, []);

  const closeMobileDrawer = useCallback(() => {
    setIsMobileDrawerOpen(false);
  }, []);

  // Automatic scroll restoration to top on route change
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [currentRoute]);

  const navigateToLegal = (route: 'privacy' | 'terms') => {
    if (currentRoute !== 'privacy' && currentRoute !== 'terms') {
      if (currentRoute === 'login') {
        setLegalOrigin('login');
      } else if (currentRoute === 'about') {
        setLegalOrigin('about');
      } else {
        setLegalOrigin('home');
      }
    }
    const targetUrl = route === 'privacy' ? '/privacy' : '/terms';
    if (window.location.pathname !== targetUrl) {
      window.history.pushState({}, '', targetUrl);
    }
    setCurrentRoute(route);
  };

  const navigateBackFromLegal = () => {
    if (legalOrigin === 'login') {
      if (window.location.pathname !== '/login') {
        window.history.pushState({}, '', '/login');
      }
      setCurrentRoute('login');
    } else if (legalOrigin === 'about') {
      if (window.location.pathname !== '/about') {
        window.history.pushState({}, '', '/about');
      }
      setCurrentRoute('about');
    } else {
      navigateBack();
    }
  };

  const legalBackLabel =
    legalOrigin === 'login'
      ? '로그인 화면으로 돌아가기'
      : legalOrigin === 'about'
        ? '서비스 소개로 돌아가기'
        : isAuthenticated
          ? currentRoute === 'library'
            ? '내 보관함으로 돌아가기'
            : '홈으로 돌아가기'
          : '서비스 소개로 돌아가기';

  const navigateToHome = () => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setCurrentRoute('home');
  };

  const navigateToLibrary = () => {
    if (window.location.pathname !== '/library') {
      window.history.pushState({}, '', '/library');
    }
    setCurrentRoute('library');
  };

  const navigateToPlaylist = (playlistId: number) => {
    const targetUrl = `/playlists/${playlistId}`;
    if (window.location.pathname !== targetUrl) {
      window.history.pushState({}, '', targetUrl);
    }
    setSelectedPlaylistId(playlistId);
    setCurrentRoute('playlist-detail');
  };

  const navigateToAdmin = () => {
    if (window.location.pathname !== '/admin/users') {
      window.history.pushState({}, '', '/admin/users');
    }
    setCurrentRoute('admin-users');
  };

  const navigateToLogin = () => {
    if (window.location.pathname !== '/login') {
      window.history.pushState({}, '', '/login');
    }
    setCurrentRoute('login');
  };

  const navigateToAbout = () => {
    if (window.location.pathname !== '/about') {
      window.history.pushState({}, '', '/about');
    }
    setCurrentRoute('about');
  };

  const navigateBack = () => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setCurrentRoute('home');
  };

  const handleLoginSuccess = () => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setCurrentRoute('home');
  };

  if (currentRoute === 'privacy') {
    return (
      <Suspense fallback={<FullScreenFallback />}>
        <PrivacyPolicyPage
          onBack={navigateBackFromLegal}
          onNavigateLegal={navigateToLegal}
          backButtonLabel={legalBackLabel}
        />
      </Suspense>
    );
  }

  if (currentRoute === 'terms') {
    return (
      <Suspense fallback={<FullScreenFallback />}>
        <TermsOfServicePage
          onBack={navigateBackFromLegal}
          onNavigateLegal={navigateToLegal}
          backButtonLabel={legalBackLabel}
        />
      </Suspense>
    );
  }

  // Top-level /login route: Render immediately without blocking on background session refresh
  if (currentRoute === 'login') {
    return (
      <Suspense fallback={<FullScreenFallback />}>
        <LoginPage
          currentUser={user}
          onLoginSuccess={handleLoginSuccess}
          onNavigateLegal={navigateToLegal}
          onBackToLanding={navigateBack}
          onBackToLibrary={handleLoginSuccess}
        />
      </Suspense>
    );
  }

  const activeRouteSkeleton =
    currentRoute === 'library' ? (
      <LibraryPageSkeleton />
    ) : currentRoute === 'playlist-detail' ? (
      <PlaylistDetailSkeleton />
    ) : (
      <HomePageSkeleton />
    );

  if (isLoading || isInitializingAuth) {
    const isAuthenticatedRoute =
      currentRoute === 'library' ||
      currentRoute === 'playlist-detail' ||
      currentRoute === 'admin-users';

    if (hasSessionHint || isAuthenticatedRoute) {
      const loadingSidebar = (
        <AppSidebar
          currentRoute={currentRoute}
          onNavigateHome={navigateToHome}
          onNavigateLibrary={navigateToLibrary}
          onNavigateAbout={navigateToAbout}
          user={null}
          onCloseMobileDrawer={closeMobileDrawer}
        />
      );

      return (
        <AppLayout
          sidebar={loadingSidebar}
          headerRight={<HeaderStatusSkeleton />}
          isMobileDrawerOpen={isMobileDrawerOpen}
          onToggleMobileDrawer={toggleMobileDrawer}
          onCloseMobileDrawer={closeMobileDrawer}
        >
          {activeRouteSkeleton}
        </AppLayout>
      );
    }

    return <FullScreenFallback />;
  }

  if (currentRoute === 'about') {
    return (
      <Suspense fallback={<FullScreenFallback />}>
        <LandingPage
          isAuthenticated={isAuthenticated}
          onLogin={isAuthenticated ? navigateBack : navigateToLogin}
          onNavigateLegal={navigateToLegal}
        />
      </Suspense>
    );
  }

  if (!isAuthenticated) {
    // Default entry point for unauthenticated visitors is the landing intro page
    return (
      <Suspense fallback={<FullScreenFallback />}>
        <LandingPage
          isAuthenticated={false}
          onLogin={navigateToLogin}
          onNavigateLegal={navigateToLegal}
        />
      </Suspense>
    );
  }

  if (currentRoute === 'admin-users') {
    if (user?.role === 'ADMIN') {
      return (
        <Suspense fallback={<FullScreenFallback />}>
          <AdminUsersPage onBack={navigateBack} />
        </Suspense>
      );
    }
    // Stealth 404 behavior: unauthorized users are redirected to /
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
    setCurrentRoute(null);
  }

  const headerRight = (
    <>
      {user ? (
        <div className="hidden md:flex">
          <QuotaIndicator usedBytes={user.storageUsedBytes} />
        </div>
      ) : null}

      {user ? (
        <div className="md:pl-3 md:border-l border-white/8">
          <AccountDropdown
            user={user}
            onOpenSecurityModal={() => setIsSecurityModalOpen(true)}
            onNavigateAdmin={navigateToAdmin}
            onNavigateAbout={navigateToAbout}
            onLogout={logout}
          />
        </div>
      ) : null}
    </>
  );

  const sidebar = user ? (
    <AppSidebar
      currentRoute={currentRoute}
      onNavigateHome={navigateToHome}
      onNavigateLibrary={navigateToLibrary}
      onNavigateAdmin={navigateToAdmin}
      onNavigateAbout={navigateToAbout}
      user={user}
      onCloseMobileDrawer={closeMobileDrawer}
    />
  ) : undefined;

  return (
    <>
      <AppLayout
        sidebar={sidebar}
        headerRight={headerRight}
        isMobileDrawerOpen={isMobileDrawerOpen}
        onToggleMobileDrawer={toggleMobileDrawer}
        onCloseMobileDrawer={closeMobileDrawer}
        bottomBar={
          <Suspense fallback={null}>
            <GlobalPlayer />
          </Suspense>
        }
      >
        <Suspense fallback={activeRouteSkeleton}>
          {currentRoute === 'library' ? (
            <LibraryPage />
          ) : currentRoute === 'playlist-detail' && selectedPlaylistId !== null ? (
            <PlaylistDetailPage playlistId={selectedPlaylistId} onBack={navigateToHome} />
          ) : (
            <HomePage
              onNavigateLibrary={navigateToLibrary}
              onNavigatePlaylist={navigateToPlaylist}
            />
          )}
        </Suspense>
      </AppLayout>
      {user && isSecurityModalOpen ? (
        <Suspense fallback={null}>
          <AccountSecurityModal
            isOpen={isSecurityModalOpen}
            onClose={() => setIsSecurityModalOpen(false)}
            userEmail={user.email}
          />
        </Suspense>
      ) : null}
    </>
  );
};

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={150}>
        <ToastContainer />
        <AppContent />
        <InstallAppButton />
        <FloatingTagSyncWidget />
        <LyricsJobProgressModal />
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;
