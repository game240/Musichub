import React, { useEffect, useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { hasAuthSessionHint, useAuthStore } from './stores/authStore';
import { AppLayout } from './components/templates/AppLayout';
import { LoginPage } from './components/pages/auth/LoginPage';
import { HomePage } from './components/pages/home/HomePage';
import { LibraryPage } from './components/pages/library/LibraryPage';
import { GlobalPlayer } from './components/pages/player/GlobalPlayer';
import { QuotaIndicator } from './components/organisms/QuotaIndicator';
import { FloatingTagSyncWidget } from './components/organisms/FloatingTagSyncWidget';
import { AccountDropdown } from './components/organisms/AccountDropdown';
import { AccountSecurityModal } from './components/organisms/AccountSecurityModal';
import { AppSidebar } from './components/organisms/AppSidebar';
import { Skeleton } from './components/atoms/Skeleton';
import { TooltipProvider } from './components/atoms/Tooltip';
import { PrivacyPolicyPage } from './components/pages/legal/PrivacyPolicyPage';
import { TermsOfServicePage } from './components/pages/legal/TermsOfServicePage';
import { AdminUsersPage } from './components/pages/admin/users/AdminUsersPage';
import { ExtractionPage } from './components/pages/extraction/ExtractionPage';
import { LandingPage } from './components/pages/landing/LandingPage';
import { PlaylistDetailPage } from './components/pages/playlists/detail/PlaylistDetailPage';
import { HomePageSkeleton } from './components/pages/home/HomePageSkeleton';
import { LibraryPageSkeleton } from './components/pages/library/LibraryPageSkeleton';
import { PlaylistDetailSkeleton } from './components/pages/playlists/detail/PlaylistDetailSkeleton';

type AppRoute =
  | 'home'
  | 'library'
  | 'playlist-detail'
  | 'privacy'
  | 'terms'
  | 'admin-users'
  | 'extractions'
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
  if (path === '/extractions' || path === '/extraction') return 'extractions';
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

const GOOGLE_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string) ||
  'your-google-client-id.apps.googleusercontent.com';

const HeaderStatusSkeleton: React.FC = () => (
  <>
    <div className="hidden md:flex flex-col gap-1.5 w-45">
      <div className="flex items-center justify-between">
        <Skeleton className="h-3 w-14 rounded" />
        <Skeleton className="h-3 w-20 rounded" />
      </div>
      <Skeleton className="w-full h-1.5 rounded-full" />
    </div>
    <div className="md:pl-3 md:border-l border-white/[0.08] flex items-center gap-2 pl-2 pr-1.5 py-1">
      <Skeleton className="w-7 h-7 rounded-full" />
      <Skeleton className="hidden sm:block h-3.5 w-16 rounded" />
    </div>
  </>
);

const AppContent: React.FC = () => {
  const { user, isAuthenticated, isLoading, checkAuthSession, logout } = useAuthStore();
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [currentRoute, setCurrentRoute] = useState<AppRoute>(getRouteFromPath);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<number | null>(
    getPlaylistIdFromPath,
  );
  const [legalOrigin, setLegalOrigin] = useState<'login' | 'about' | 'home' | null>(null);
  const hasSessionHint = useMemo(() => hasAuthSessionHint(), []);

  useEffect(() => {
    checkAuthSession();
  }, [checkAuthSession]);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentRoute(getRouteFromPath());
      setSelectedPlaylistId(getPlaylistIdFromPath());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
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

  const navigateToExtraction = () => {
    if (window.location.pathname !== '/extractions') {
      window.history.pushState({}, '', '/extractions');
    }
    setCurrentRoute('extractions');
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
      <PrivacyPolicyPage
        onBack={navigateBackFromLegal}
        onNavigateLegal={navigateToLegal}
        backButtonLabel={legalBackLabel}
      />
    );
  }

  if (currentRoute === 'terms') {
    return (
      <TermsOfServicePage
        onBack={navigateBackFromLegal}
        onNavigateLegal={navigateToLegal}
        backButtonLabel={legalBackLabel}
      />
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

  if (isLoading) {
    const isAuthenticatedRoute =
      currentRoute === 'library' ||
      currentRoute === 'playlist-detail' ||
      currentRoute === 'admin-users' ||
      currentRoute === 'extractions';

    if (hasSessionHint || isAuthenticatedRoute) {
      const loadingSidebar = (
        <AppSidebar
          currentRoute={currentRoute}
          onNavigateHome={navigateToHome}
          onNavigateLibrary={navigateToLibrary}
          onNavigateAbout={navigateToAbout}
          user={null}
        />
      );

      return (
        <AppLayout sidebar={loadingSidebar} headerRight={<HeaderStatusSkeleton />}>
          {activeRouteSkeleton}
        </AppLayout>
      );
    }

    return (
      <div className="min-h-screen bg-[#08090a] flex flex-col items-center justify-center gap-3">
        <div className="w-7 h-7 border-2 border-[#5e6ad2] border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-neutral-400">뮤직허브 불러오는 중...</p>
      </div>
    );
  }

  // Top-level /login route: Accessible even when authenticated
  if (currentRoute === 'login') {
    return (
      <LoginPage
        currentUser={user}
        onLoginSuccess={handleLoginSuccess}
        onNavigateLegal={navigateToLegal}
        onBackToLanding={navigateBack}
        onBackToLibrary={handleLoginSuccess}
      />
    );
  }

  if (currentRoute === 'about') {
    return (
      <LandingPage
        isAuthenticated={isAuthenticated}
        onLogin={isAuthenticated ? navigateBack : navigateToLogin}
        onNavigateLegal={navigateToLegal}
      />
    );
  }

  if (!isAuthenticated) {
    // Default entry point for unauthenticated visitors is the landing intro page
    return (
      <LandingPage
        isAuthenticated={false}
        onLogin={navigateToLogin}
        onNavigateLegal={navigateToLegal}
      />
    );
  }

  if (currentRoute === 'admin-users' && user?.role === 'ADMIN') {
    return <AdminUsersPage onBack={navigateBack} />;
  }

  if (currentRoute === 'extractions') {
    if (user?.role === 'ADMIN' || user?.role === 'DOWNLOADER') {
      return <ExtractionPage onBack={navigateBack} />;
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
        <div className="md:pl-3 md:border-l border-white/[0.08]">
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
      onNavigateExtraction={navigateToExtraction}
      onNavigateAdmin={navigateToAdmin}
      onNavigateAbout={navigateToAbout}
      user={user}
    />
  ) : undefined;

  return (
    <>
      <AppLayout sidebar={sidebar} headerRight={headerRight} bottomBar={<GlobalPlayer />}>
        {currentRoute === 'library' ? (
          <LibraryPage onNavigateExtraction={navigateToExtraction} />
        ) : currentRoute === 'playlist-detail' && selectedPlaylistId !== null ? (
          <PlaylistDetailPage playlistId={selectedPlaylistId} onBack={navigateToHome} />
        ) : (
          <HomePage
            onNavigateLibrary={navigateToLibrary}
            onNavigatePlaylist={navigateToPlaylist}
            onNavigateExtraction={navigateToExtraction}
          />
        )}
      </AppLayout>
      {user ? (
        <AccountSecurityModal
          isOpen={isSecurityModalOpen}
          onClose={() => setIsSecurityModalOpen(false)}
          userEmail={user.email}
        />
      ) : null}
    </>
  );
};

export const App: React.FC = () => {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={150}>
          <AppContent />
          <FloatingTagSyncWidget />
        </TooltipProvider>
      </QueryClientProvider>
    </GoogleOAuthProvider>
  );
};

export default App;
