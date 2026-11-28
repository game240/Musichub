import React from 'react';
import { Disc3 } from 'lucide-react';

interface LandingFooterProps {
  onNavigateLegal?: (route: 'privacy' | 'terms') => void;
}

export const LandingFooter: React.FC<LandingFooterProps> = ({ onNavigateLegal }) => {
  return (
    <footer className="border-t border-white/[0.08] bg-[#070809] py-12 px-4 md:px-6 text-xs text-neutral-400">
      <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
        {/* Left: Brand & Copy */}
        <div className="flex flex-col sm:flex-row items-center gap-3 text-center sm:text-left">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-md bg-[#5e6ad2] flex items-center justify-center">
              <Disc3 className="w-3.5 h-3.5 text-white" />
            </div>
            <span className="font-semibold text-white tracking-tight text-sm">Music Hub</span>
          </div>
          <span className="hidden sm:inline text-neutral-400">•</span>
          <p className="text-neutral-400 text-xs">
            나만의 소장 음원을 위한 클라우드 스트리밍 락커.
          </p>
        </div>

        {/* Right: Legal & Github Links */}
        <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-5">
          <button
            type="button"
            onClick={() => onNavigateLegal?.('privacy')}
            className="hover:text-white transition-colors"
          >
            개인정보처리방침
          </button>
          <button
            type="button"
            onClick={() => onNavigateLegal?.('terms')}
            className="hover:text-white transition-colors"
          >
            서비스이용약관
          </button>
          <a
            href="https://github.com"
            target="_blank"
            rel="noreferrer"
            className="text-neutral-400 hover:text-white transition-colors flex items-center gap-1"
            title="GitHub Repository"
          >
            <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
              />
            </svg>
          </a>
        </div>
      </div>

      <div className="max-w-6xl mx-auto mt-6 pt-6 border-t border-white/[0.04] text-center text-neutral-400 text-[11px] font-mono">
        © {new Date().getFullYear()} Music Hub. All rights reserved. Built for Personal Music
        Collections.
      </div>
    </footer>
  );
};
