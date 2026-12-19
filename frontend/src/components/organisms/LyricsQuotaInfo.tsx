import React, { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import type { LyricsQuotaResponse } from '../../types/lyrics';
import { cn } from '../../utils/cn';
import { formatCountdown } from '../../utils/useLyricsQuota';
import { Tooltip } from '../atoms/Tooltip';

export interface LyricsQuotaInfoProps {
  quota: LyricsQuotaResponse | undefined;
  remainingSeconds: number;
  isExhausted: boolean;
  showLoadingText?: boolean;
  className?: string;
}

export const LyricsQuotaInfo: React.FC<LyricsQuotaInfoProps> = ({
  quota,
  remainingSeconds,
  isExhausted,
  showLoadingText = false,
  className = '',
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isPinned) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (buttonRef.current && buttonRef.current.contains(event.target as Node)) {
        return;
      }
      setIsPinned(false);
      setIsHovered(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPinned(false);
        setIsHovered(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPinned]);

  if (!quota) {
    return showLoadingText ? (
      <span className={cn('text-xs text-neutral-400 font-mono tabular-nums', className)}>
        할당량 확인 중...
      </span>
    ) : null;
  }

  const tooltipContent = `10분당 최대 ${quota.limit}회까지 요청할 수 있어요.`;

  const isOpen = isPinned || isHovered;

  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-mono tabular-nums',
        isExhausted ? 'text-amber-300' : 'text-neutral-400',
        className,
      )}
    >
      {isExhausted ? (
        <span>
          요청 한도 초과 (0/{quota.limit}, {formatCountdown(remainingSeconds)} 후 초기화)
        </span>
      ) : (
        <span>
          잔여 횟수 {quota.remaining}/{quota.limit}
          {remainingSeconds > 0 ? ` (초기화 ${formatCountdown(remainingSeconds)})` : ''}
        </span>
      )}

      <Tooltip
        open={isOpen}
        onOpenChange={(nextOpen) => {
          setIsHovered(nextOpen);
        }}
        content={tooltipContent}
        side="top"
        align="center"
        className="z-120 max-w-[calc(100vw-2rem)] sm:whitespace-nowrap text-center sm:text-left"
      >
        <button
          ref={buttonRef}
          type="button"
          aria-label="가사 가져오기 할당량 안내"
          aria-expanded={isOpen}
          onClick={() => {
            setIsPinned((prev) => {
              const next = !prev;
              if (!next) {
                setIsHovered(false);
              }
              return next;
            });
          }}
          className={cn(
            'p-0.5 rounded-md transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5e6ad2]',
            isPinned
              ? 'text-neutral-100 bg-white/10'
              : 'text-neutral-400 hover:text-neutral-100 hover:bg-white/8',
          )}
        >
          <Info className="w-3.5 h-3.5" />
        </button>
      </Tooltip>
    </div>
  );
};
