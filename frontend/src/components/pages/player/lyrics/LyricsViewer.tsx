import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, Mic2, RefreshCw } from 'lucide-react';
import { Button } from '../../../atoms/Button';
import { Skeleton } from '../../../atoms/Skeleton';
import { EmptyState } from '../../../molecules/EmptyState';
import { formatSeconds } from '../../../../utils/formatTime';
import { cn } from '../../../../utils/cn';
import { findActiveLineIndex, type ParsedLyrics } from './lrcParser';

export interface LyricsViewerProps {
  parsedLyrics: ParsedLyrics;
  currentTime: number;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onEditLyrics: () => void;
  onSeek: (timeSec: number) => void;
}

const SKELETON_WIDTHS = ['w-3/5', 'w-4/5', 'w-2/3', 'w-3/4', 'w-1/2', 'w-4/5', 'w-2/3', 'w-3/5'];

export const LyricsViewer: React.FC<LyricsViewerProps> = ({
  parsedLyrics,
  currentTime,
  isLoading,
  isError,
  onRetry,
  onEditLyrics,
  onSeek,
}) => {
  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);

  const activeLineIndex = useMemo(() => {
    if (parsedLyrics.mode !== 'synced') {
      return -1;
    }
    return findActiveLineIndex(parsedLyrics.lines, currentTime);
  }, [parsedLyrics, currentTime]);

  // Keep active synced line centered unless user is manually browsing lyrics
  useEffect(() => {
    if (parsedLyrics.mode !== 'synced' || isUserScrolling || activeLineIndex < 0) {
      return;
    }
    activeLineRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [parsedLyrics.mode, activeLineIndex, isUserScrolling]);

  const handleReturnToCurrent = () => {
    setIsUserScrolling(false);
    if (activeLineIndex >= 0) {
      activeLineRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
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
        <EmptyState
          icon={<Mic2 className="w-8 h-8" />}
          title="등록된 가사가 없습니다"
          description="이 곡의 가사를 직접 입력하거나 LRC 타임스탬프 가사를 붙여넣어 보세요."
          actionLabel="가사 입력하기"
          onAction={onEditLyrics}
          className="w-full max-w-md border-dashed bg-white/[0.02]"
        />
      </div>
    );
  }

  if (parsedLyrics.mode === 'plain') {
    return (
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto pr-2 sm:pr-4 py-4 sm:py-8 space-y-2.5 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.12)_transparent]"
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
        <div className="h-16" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="relative flex-1 flex flex-col min-h-0">
      <div
        ref={containerRef}
        onWheel={() => setIsUserScrolling(true)}
        onTouchMove={() => setIsUserScrolling(true)}
        className="flex-1 overflow-y-auto pr-2 sm:pr-4 py-12 sm:py-24 space-y-2 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.12)_transparent]"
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
              onClick={() => {
                setIsUserScrolling(false);
                onSeek(line.timeSec);
              }}
              className={cn(
                'group w-full text-left px-3 py-2 rounded-xl transition-all duration-200 cursor-pointer flex items-baseline gap-3',
                'hover:bg-white/[0.04] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5e6ad2]',
                isActive && 'bg-[#5e6ad2]/12',
              )}
            >
              <span
                className={cn(
                  'text-[11px] font-mono tabular-nums shrink-0 transition-opacity',
                  isActive
                    ? 'text-[#8590ea] opacity-100'
                    : 'text-neutral-500 opacity-0 group-hover:opacity-100',
                )}
              >
                {formatSeconds(line.timeSec)}
              </span>
              <span
                className={cn(
                  'text-lg sm:text-2xl leading-snug tracking-[-0.015em] transition-all duration-200',
                  isActive
                    ? 'text-white font-semibold'
                    : isPast
                      ? 'text-neutral-500 font-medium group-hover:text-neutral-300'
                      : 'text-neutral-400 font-medium group-hover:text-neutral-200',
                  !line.text && 'tracking-widest text-sm sm:text-base opacity-60',
                )}
              >
                {displayText}
              </span>
            </button>
          );
        })}
      </div>

      {isUserScrolling && (
        <div className="pointer-events-none absolute bottom-4 inset-x-0 flex justify-center">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleReturnToCurrent}
            className="pointer-events-auto bg-[#14161a]/95 border-[#5e6ad2]/40 text-neutral-100 shadow-xl backdrop-blur-md hover:bg-[#1b1e24]"
          >
            <LocateFixed className="w-3.5 h-3.5 text-[#8590ea]" />
            현재 재생 위치로
          </Button>
        </div>
      )}
    </div>
  );
};
