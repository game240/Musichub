import React, { useState, useEffect, useCallback } from 'react';
import { Disc3, Menu } from 'lucide-react';

export interface AppLayoutProps {
  children: React.ReactNode;
  sidebar?: React.ReactNode;
  headerRight?: React.ReactNode;
  bottomBar?: React.ReactNode;
  isMobileDrawerOpen?: boolean;
  onToggleMobileDrawer?: () => void;
  onCloseMobileDrawer?: () => void;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  children,
  sidebar,
  headerRight,
  bottomBar,
  isMobileDrawerOpen: controlledOpen,
  onToggleMobileDrawer: controlledToggle,
  onCloseMobileDrawer: controlledClose,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isDrawerOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const handleOpenDrawer = () => {
    if (controlledToggle) {
      controlledToggle();
    } else {
      setInternalOpen(true);
    }
  };

  const handleCloseDrawer = useCallback(() => {
    if (controlledClose) {
      controlledClose();
    } else {
      setInternalOpen(false);
    }
  }, [controlledClose]);

  // Close drawer on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isDrawerOpen) {
        handleCloseDrawer();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDrawerOpen, handleCloseDrawer]);

  // Close drawer when viewport crosses into desktop layout
  useEffect(() => {
    const mediaQuery = window.matchMedia('(min-width: 1024px)');
    const handleMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches && isDrawerOpen) {
        handleCloseDrawer();
      }
    };
    mediaQuery.addEventListener('change', handleMediaChange);
    return () => mediaQuery.removeEventListener('change', handleMediaChange);
  }, [isDrawerOpen, handleCloseDrawer]);

  // Lock body scroll when mobile drawer is open
  useEffect(() => {
    if (isDrawerOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isDrawerOpen]);

  return (
    <div className="flex min-h-screen bg-[#08090a] text-neutral-100 antialiased selection:bg-[#5e6ad2]/30">
      {/* Desktop Persistent Sidebar */}
      {sidebar && (
        <aside
          aria-label="사이드바 탐색"
          className="hidden lg:flex flex-col w-64 shrink-0 border-r border-white/[0.08] bg-[#0a0b0c] fixed left-0 top-0 bottom-0 z-30 pb-24 safe-area-top"
        >
          {sidebar}
        </aside>
      )}

      {/* Main Content & Header Column */}
      <div className={`flex-1 flex flex-col min-w-0 ${sidebar ? 'lg:pl-64' : ''}`}>
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-20 w-full h-14 safe-area-top-14 bg-[#08090a]/80 backdrop-blur-xl border-b border-white/[0.08] px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {sidebar && (
              <button
                type="button"
                onClick={handleOpenDrawer}
                className="lg:hidden p-1.5 -ml-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
                aria-label="메뉴 열기"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}

            {/* Brand Logo in TopBar: hidden on lg desktop when persistent sidebar is already showing it */}
            <div
              className={`flex items-center gap-2.5 sm:gap-3 min-w-0 ${sidebar ? 'lg:hidden' : ''}`}
            >
              <div className="p-1.5 bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 rounded-lg text-[#5e6ad2] shrink-0">
                <Disc3 className="w-5 h-5 animate-spin-slow" />
              </div>
              <h1 className="text-sm font-semibold text-neutral-100 truncate">담음</h1>
            </div>
          </div>

          {headerRight ? (
            <div className="flex items-center gap-2.5 sm:gap-4 shrink-0">{headerRight}</div>
          ) : null}
        </header>

        {/* Main Content Area (padding-bottom reserved for bottom player) */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 pb-24 sm:pb-32">
          {children}
        </main>
      </div>

      {/* Mobile Slide-Over Drawer */}
      {sidebar && (
        <div
          className={`lg:hidden fixed inset-0 z-50 transition-opacity duration-300 ${
            isDrawerOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
          aria-hidden={!isDrawerOpen}
        >
          {/* Backdrop overlay */}
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
            onClick={handleCloseDrawer}
          />

          {/* Drawer content panel */}
          <div
            className={`fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-[#0c0d0e] border-r border-white/[0.08] shadow-2xl flex flex-col z-10 pb-20 safe-area-top transform transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              isDrawerOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            {sidebar}
          </div>
        </div>
      )}

      {/* Sticky Bottom Dock (Player Slot) */}
      {bottomBar ? (
        <aside className="fixed bottom-0 left-0 right-0 z-50 safe-area-bottom">{bottomBar}</aside>
      ) : null}
    </div>
  );
};
