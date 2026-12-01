import React from 'react';
import { Home, Music, Disc3, X, Users, Sparkles } from 'lucide-react';
import { YoutubeIcon } from '../atoms/YoutubeIcon';
import { cn } from '../../utils/cn';
import type { UserRole } from '../../types/auth';

export interface AppSidebarProps {
  currentRoute: 'home' | 'library' | 'extractions' | 'admin-users' | string | null;
  onNavigateHome: () => void;
  onNavigateLibrary: () => void;
  onNavigateExtraction?: () => void;
  onNavigateAdmin?: () => void;
  onNavigateAbout?: () => void;
  user?: {
    role?: UserRole;
  } | null;
  onCloseMobileDrawer?: () => void;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  currentRoute,
  onNavigateHome,
  onNavigateLibrary,
  onNavigateExtraction,
  onNavigateAdmin,
  onNavigateAbout,
  user,
  onCloseMobileDrawer,
}) => {
  const isHomeActive = currentRoute === 'home' || currentRoute === null;
  const isLibraryActive = currentRoute === 'library';
  const isExtractionActive = currentRoute === 'extractions';
  const isAdminActive = currentRoute === 'admin-users';

  const handleLinkClick = (action: () => void) => {
    action();
    if (onCloseMobileDrawer) {
      onCloseMobileDrawer();
    }
  };

  return (
    <div className="flex flex-col h-full select-none">
      {/* Brand & Mobile Close Header */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-white/[0.06] shrink-0">
        <button
          type="button"
          onClick={() => handleLinkClick(onNavigateHome)}
          className="flex items-center gap-2.5 group cursor-pointer text-left"
        >
          <div className="p-1.5 bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 rounded-lg text-[#5e6ad2] transition-transform group-hover:scale-105 shrink-0">
            <Disc3 className="w-5 h-5 animate-spin-slow" />
          </div>
          <span className="text-sm font-semibold text-neutral-100 group-hover:text-white transition-colors">
            Music Hub
          </span>
        </button>

        {onCloseMobileDrawer && (
          <button
            type="button"
            onClick={onCloseMobileDrawer}
            className="lg:hidden p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
            aria-label="사이드바 닫기"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation Sections */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {/* Main Nav */}
        <div className="space-y-1">
          <div className="px-3 pb-1.5 text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
            메뉴
          </div>

          <button
            type="button"
            onClick={() => handleLinkClick(onNavigateHome)}
            className={cn(
              'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer group',
              isHomeActive
                ? 'bg-[#5e6ad2] text-white shadow-lg shadow-[#5e6ad2]/20 font-semibold'
                : 'text-neutral-400 hover:text-neutral-200 hover:bg-white/[0.05]',
            )}
          >
            <Home
              className={cn(
                'w-4 h-4 transition-transform group-hover:scale-110',
                isHomeActive ? 'text-white' : 'text-neutral-400 group-hover:text-neutral-200',
              )}
            />
            <span className="flex-1 text-left">홈</span>
            {isHomeActive && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
          </button>

          <button
            type="button"
            onClick={() => handleLinkClick(onNavigateLibrary)}
            className={cn(
              'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer group',
              isLibraryActive
                ? 'bg-[#5e6ad2] text-white shadow-lg shadow-[#5e6ad2]/20 font-semibold'
                : 'text-neutral-400 hover:text-neutral-200 hover:bg-white/[0.05]',
            )}
          >
            <Music
              className={cn(
                'w-4 h-4 transition-transform group-hover:scale-110',
                isLibraryActive ? 'text-white' : 'text-neutral-400 group-hover:text-neutral-200',
              )}
            />
            <span className="flex-1 text-left">전체 음원 보관함</span>
            {isLibraryActive && (
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
            )}
          </button>
        </div>

        {/* Tools & Utilities */}
        {(user?.role === 'ADMIN' || user?.role === 'DOWNLOADER') && (
          <div className="space-y-1">
            <div className="px-3 pb-1.5 text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
              도구
            </div>

            {onNavigateExtraction && (
              <button
                type="button"
                onClick={() => handleLinkClick(onNavigateExtraction)}
                className={cn(
                  'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer group',
                  isExtractionActive
                    ? 'bg-red-500/20 text-white border border-red-500/30 font-semibold'
                    : 'text-neutral-400 hover:text-neutral-200 hover:bg-white/[0.05]',
                )}
              >
                <YoutubeIcon
                  className={cn(
                    'w-4 h-4 transition-transform group-hover:scale-110',
                    isExtractionActive ? 'text-red-400' : 'text-red-500',
                  )}
                />
                <span className="flex-1 text-left">YouTube 추출</span>
              </button>
            )}

            {user?.role === 'ADMIN' && onNavigateAdmin && (
              <button
                type="button"
                onClick={() => handleLinkClick(onNavigateAdmin)}
                className={cn(
                  'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer group',
                  isAdminActive
                    ? 'bg-amber-500/20 text-white border border-amber-500/30 font-semibold'
                    : 'text-neutral-400 hover:text-neutral-200 hover:bg-white/[0.05]',
                )}
              >
                <Users
                  className={cn(
                    'w-4 h-4 transition-transform group-hover:scale-110',
                    isAdminActive
                      ? 'text-amber-400'
                      : 'text-neutral-400 group-hover:text-neutral-200',
                  )}
                />
                <span className="flex-1 text-left">사용자 관리</span>
              </button>
            )}
          </div>
        )}

        {/* Service Info link */}
        {onNavigateAbout && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => handleLinkClick(onNavigateAbout)}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-neutral-400 hover:text-neutral-200 hover:bg-white/[0.04] transition-all cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-neutral-400" />
              <span>서비스 소개 (About)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
