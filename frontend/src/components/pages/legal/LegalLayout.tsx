import React from 'react';
import { ArrowLeft, Disc3 } from 'lucide-react';
import { Button } from '../../atoms/Button';

interface LegalLayoutProps {
  currentTab: 'privacy' | 'terms';
  title: string;
  subtitle: string;
  lastUpdated: string;
  onBack: () => void;
  onNavigateLegal?: (route: 'privacy' | 'terms') => void;
  backButtonLabel?: string;
  children: React.ReactNode;
}

export const LegalLayout: React.FC<LegalLayoutProps> = ({
  currentTab,
  title,
  subtitle,
  lastUpdated,
  onBack,
  onNavigateLegal,
  backButtonLabel = '이전 화면으로 돌아가기',
  children,
}) => {
  return (
    <div className="min-h-screen bg-[#08090a] text-neutral-200 antialiased selection:bg-[#5e6ad2]/30 selection:text-white">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 w-full border-b border-white/[0.08] bg-[#08090a]/90 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Left: Back & Brand */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={onBack}
              className="gap-1.5 text-neutral-400 hover:text-white !px-2 sm:!px-3"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>돌아가기</span>
            </Button>
            <div className="h-4 w-px bg-white/[0.08]" />
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-2 group cursor-pointer text-left"
              title="이전 화면으로 이동"
            >
              <div className="w-6 h-6 rounded-md bg-[#5e6ad2]/20 flex items-center justify-center border border-[#5e6ad2]/30 group-hover:scale-105 transition-transform">
                <Disc3 className="w-3.5 h-3.5 text-[#5e6ad2]" />
              </div>
              <span className="font-semibold text-sm text-white tracking-tight hidden sm:inline">
                Music Hub
              </span>
            </button>
          </div>

          {/* Right: Tab Navigation & Effective Date */}
          <div className="flex items-center gap-2 sm:gap-4">
            <div className="flex items-center p-0.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-xs">
              <button
                type="button"
                onClick={() => onNavigateLegal?.('terms')}
                className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                  currentTab === 'terms'
                    ? 'bg-[#5e6ad2] text-white font-medium shadow-sm'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                이용약관
              </button>
              <button
                type="button"
                onClick={() => onNavigateLegal?.('privacy')}
                className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                  currentTab === 'privacy'
                    ? 'bg-[#5e6ad2] text-white font-medium shadow-sm'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                개인정보
              </button>
            </div>

            <span className="hidden md:inline text-[11px] text-neutral-500 font-mono shrink-0">
              시행일: {lastUpdated}
            </span>
          </div>
        </div>
      </header>

      {/* Main Document Body */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        {/* Document Header */}
        <div className="mb-10 pb-8 border-b border-white/[0.08]">
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight mb-2">{title}</h1>
          <p className="text-sm text-neutral-400 leading-relaxed">{subtitle}</p>
        </div>

        {/* Content */}
        <div className="prose prose-invert prose-neutral max-w-none text-sm leading-relaxed space-y-8">
          {children}
        </div>

        {/* Bottom Back Button & Footer */}
        <div className="mt-16 pt-8 border-t border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-500">
          <p>© 2026 Music Hub. All rights reserved.</p>
          <Button variant="secondary" size="sm" onClick={onBack} className="gap-1.5">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{backButtonLabel}</span>
          </Button>
        </div>
      </main>
    </div>
  );
};
