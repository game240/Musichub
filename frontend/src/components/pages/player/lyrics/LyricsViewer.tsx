import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, Mic2, Pencil, Play, RefreshCw } from 'lucide-react';
import { Button } from '../../../atoms/Button';
import { Skeleton } from '../../../atoms/Skeleton';
import { LyricsAutoFetchButton } from '../../../organisms/LyricsAutoFetchButton';
import { formatSeconds } from '../../../../utils/formatTime';
import { cn } from '../../../../utils/cn';
import { findActiveLineIndex, type ParsedLyrics } from './lrcParser';

export interface LyricsViewerProps {
  trackId: number;
  parsedLyrics: ParsedLyrics;
  currentTime: number;
  isVisible?: boolean;
  mobileTopInsetPx?: number;
  shiftReturnUp?: boolean;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onEditLyrics: () => void;
  onAutoFetchLyrics: () => void;
  onSeek: (timeSec: number) => void;
}

const SKELETON_WIDTHS = ['w-3/5', 'w-4/5', 'w-2/3', 'w-3/4', 'w-1/2', 'w-4/5', 'w-2/3', 'w-3/5'];
const AUTO_RESUME_SCROLL_MS = 6000;

export const LyricsViewer: React.FC<LyricsViewerProps> = ({
  trackId,
  parsedLyrics,
  currentTime,
  isVisible = true,
  mobileTopInsetPx = 0,
  shiftReturnUp = false,
  isLoading,
  isError,
  onRetry,
  onEditLyrics,
  onAutoFetchLyrics,
  onSeek,
}) => {
  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const resumeTimerRef = useRef<number | null>(null);

  const activeLineIndex = useMemo(() => {
    if (parsedLyrics.mode !== 'synced') {
      return -1;
    }
    return findActiveLineIndex(parsedLyrics.lines, currentTime);
  }, [parsedLyrics, currentTime]);

  const markUserScrolling = () => {
    setIsUserScrolling(true);
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = window.setTimeout(() => {
      setIsUserScrolling(false);
      resumeTimerRef.current = null;
    }, AUTO_RESUME_SCROLL_MS);
  };

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
    };
  }, []);

  const scrollActiveLineIntoContainer = (behavior: ScrollBehavior) => {
    const container = containerRef.current;
    const activeLine = activeLineRef.current;
    if (!container || !activeLine) {
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const lineRect = activeLine.getBoundingClientRect();
    if (containerRect.height <= 0) {
      return;
    }
    const targetTop =
      container.scrollTop +
      (lineRect.top - containerRect.top) -
      container.clientHeight / 2 +
      lineRect.height / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior,
    });
  };

  // Keep active synced line centered inside the lyrics container without scrolling ancestors
  useEffect(() => {
    if (!isVisible || parsedLyrics.mode !== 'synced' || isUserScrolling || activeLineIndex < 0) {
      return;
    }
    scrollActiveLineIntoContainer('smooth');
  }, [isVisible, parsedLyrics.mode, activeLineIndex, isUserScrolling]);

  const handleReturnToCurrent = () => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    setIsUserScrolling(false);
    if (activeLineIndex >= 0) {
      scrollActiveLineIntoContainer('smooth');
    } else {
      containerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col justify-center gap-4 px-2 py-8" aria-busy="true">
        {SKELETON_WIDTHS.map((widthClass, idx) => (
          <Skeleton key={idx} className={cn('h-6 rounded-md', widthClass)} />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm text-neutral-300 mb-4">가사 정보를 불러오지 못했습니다.</p>
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="w-3.5 h-3.5" />
          다시 시도
        </Button>
      </div>
    );
  }

  if (parsedLyrics.mode === 'empty') {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-dashed border-white/10 bg-white/2 px-6 py-10 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/8 bg-white/4 text-neutral-300">
            <Mic2 className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-neutral-100">등록된 가사가 없습니다</h3>
          <p className="mt-1.5 text-xs sm:text-sm text-neutral-400 leading-relaxed">
            싱크 가사를 자동으로 찾거나 직접 입력해 보세요.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <LyricsAutoFetchButton
              trackId={trackId}
              onOpenFetchModal={onAutoFetchLyrics}
              variant="primary"
              size="md"
            />
            <Button type="button" variant="secondary" size="md" onClick={onEditLyrics}>
              <Pencil className="w-3.5 h-3.5" />
              직접 입력
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (parsedLyrics.mode === 'plain') {
    return (
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto pr-2 sm:pr-4 pt-10 pb-16 md:py-6 space-y-2.5 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.12)_transparent]"
      >
        {parsedLyrics.lines.map((line, index) => {
          const isBlank = line.trim().length === 0;
          if (isBlank) {
            return <div key={index} className="h-4" aria-hidden="true" />;
          }
          return (
            <p
              key={index}
              className="text-base sm:text-xl font-medium text-neutral-200 leading-relaxed tracking-[-0.01em] whitespace-pre-wrap"
            >
              {line}
            </p>
          );
        })}
      </div>
    );
  }

  return (
    <div className="relative flex-1 flex flex-col min-h-0">
      <div
        ref={containerRef}
        onWheel={markUserScrolling}
        onTouchMove={markUserScrolling}
        style={
          mobileTopInsetPx > 0
            ? ({ '--lyrics-mobile-inset': `${mobileTopInsetPx}px` } as React.CSSProperties)
            : undefined
        }
        className={cn(
          'flex-1 overflow-y-auto pr-2 sm:pr-4 pt-10 pb-16 md:py-6 space-y-1.5 transition-[padding] duration-200 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.12)_transparent]',
          mobileTopInsetPx > 0 && 'pt-[var(--lyrics-mobile-inset)] md:pt-6',
        )}
      >
        {parsedLyrics.lines.map((line, index) => {
          const isActive = index === activeLineIndex;
          const isPast = activeLineIndex >= 0 && index < activeLineIndex;
          const displayText = line.text || '•••';

          return (
            <button
              key={`${line.timeSec}-${index}`}
              ref={isActive ? activeLineRef : undefined}
              type="button"
              aria-current={isActive ? 'true' : undefined}
              onClick={() => {
                if (resumeTimerRef.current !== null) {
                  window.clearTimeout(resumeTimerRef.current);
                  resumeTimerRef.current = null;
                }
                setIsUserScrolling(false);
                onSeek(line.timeSec);
              }}
              className={cn(
                'group relative w-full text-left px-3 py-2.5 rounded-xl transition-all duration-300 cursor-pointer flex items-baseline gap-3',
                'hover:bg-white/4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5e6ad2]',
              )}
            >
              <span
                className={cn(
                  'w-12 shrink-0 flex items-center gap-1 text-[11px] font-mono tabular-nums transition-opacity duration-200 mt-1',
                  isActive
                    ? 'text-[#8590ea] opacity-90'
                    : 'text-neutral-500 opacity-0 group-hover:opacity-100',
                )}
              >
                <Play className="w-2.5 h-2.5 fill-current shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                <span>{formatSeconds(line.timeSec)}</span>
              </span>

              <div className="min-w-0 flex-1 space-y-1">
                <span
                  className={cn(
                    'block text-lg sm:text-2xl leading-snug tracking-[-0.02em] origin-left transition-all duration-300',
                    isActive
                      ? 'text-white font-semibold scale-[1.02] drop-shadow-[0_0_16px_rgba(255,255,255,0.14)]'
                      : isPast
                        ? 'text-neutral-500/75 font-medium group-hover:text-neutral-300'
                        : 'text-neutral-400 font-medium group-hover:text-neutral-200',
                    !line.text && 'tracking-widest text-sm sm:text-base opacity-60',
                  )}
                >
                  {displayText}
                </span>
                {line.translation && (
                  <span
                    className={cn(
                      'block text-xs sm:text-sm leading-snug transition-colors duration-300',
                      isActive
                        ? 'text-[#b8c0f5]'
                        : isPast
                          ? 'text-neutral-600/80 group-hover:text-neutral-400'
                          : 'text-neutral-500 group-hover:text-neutral-300',
                    )}
                  >
                    {line.translation}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {isUserScrolling && (
        <div
          className={cn(
            'pointer-events-none absolute inset-x-0 z-20 flex justify-start md:justify-center transition-all duration-200',
            shiftReturnUp ? 'bottom-15 md:bottom-3.5' : 'bottom-3.5',
          )}
        >
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleReturnToCurrent}
            className="pointer-events-auto h-9 px-2.5 sm:px-3 rounded-full bg-[#14161a]/95 border-[#5e6ad2]/40 text-neutral-100 shadow-xl backdrop-blur-md hover:bg-[#1b1e24]"
          >
            <LocateFixed className="w-3.5 h-3.5 text-[#8590ea] shrink-0" />
            <span>현재 위치로</span>
          </Button>
        </div>
      )}
    </div>
  );
};
