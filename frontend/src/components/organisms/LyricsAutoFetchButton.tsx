import React from 'react';
import { CheckCircle2, Clock, Sparkles } from 'lucide-react';
import { Button } from '../atoms/Button';
import { Spinner } from '../atoms/Spinner';
import { useTagSyncStore } from '../../stores/tagSyncStore';
import { cn } from '../../utils/cn';
import { formatCountdown, useLyricsQuota } from '../../utils/useLyricsQuota';

export interface LyricsAutoFetchButtonProps {
  trackId: number;
  onOpenFetchModal: () => void;
  size?: 'sm' | 'md';
  variant?: 'primary' | 'secondary';
  compactOnMobile?: boolean;
  className?: string;
}

export const LyricsAutoFetchButton: React.FC<LyricsAutoFetchButtonProps> = ({
  trackId,
  onOpenFetchModal,
  size = 'sm',
  variant = 'secondary',
  compactOnMobile = false,
  className,
}) => {
  const { quota, remainingSeconds, isExhausted } = useLyricsQuota(true);
  const openLyricsProgressModal = useTagSyncStore((state) => state.openLyricsProgressModal);
  const lyricsTask = useTagSyncStore((state) =>
    state.tasks.find((t) => t.kind === 'lyrics-ai' && t.trackId === trackId),
  );

  if (lyricsTask && lyricsTask.status === 'syncing' && lyricsTask.jobId) {
    return (
      <Button
        type="button"
        variant="secondary"
        size={size}
        onClick={() => openLyricsProgressModal(lyricsTask.jobId!)}
        className={cn('border-[#5e6ad2]/40 bg-[#5e6ad2]/15 text-[#b5bdf6]', className)}
      >
        <Spinner size="sm" />
        {compactOnMobile ? (
          <>
            <span className="sm:hidden">확인</span>
            <span className="hidden sm:inline">가사 찾는 중</span>
          </>
        ) : (
          <span>가사 찾는 중</span>
        )}
      </Button>
    );
  }

  if (
    lyricsTask &&
    lyricsTask.status === 'completed' &&
    !lyricsTask.autoApplied &&
    lyricsTask.jobId
  ) {
    return (
      <Button
        type="button"
        variant="secondary"
        size={size}
        onClick={() => openLyricsProgressModal(lyricsTask.jobId!)}
        className={cn('border-emerald-500/40 bg-emerald-500/15 text-emerald-300', className)}
      >
        <CheckCircle2 className="w-3.5 h-3.5" />
        {compactOnMobile ? (
          <>
            <span className="sm:hidden">적용</span>
            <span className="hidden sm:inline">가사 적용 대기</span>
          </>
        ) : (
          <span>가사 적용 대기</span>
        )}
      </Button>
    );
  }

  if (isExhausted && quota) {
    return (
      <Button
        type="button"
        variant="secondary"
        size={size}
        disabled
        title="가져오기 요청 한도에 도달했습니다. 타이머 초기화 후 다시 이용할 수 있습니다."
        className={cn('opacity-75', className)}
      >
        <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        {compactOnMobile ? (
          <>
            <span className="sm:hidden font-mono tabular-nums">
              {formatCountdown(remainingSeconds)}
            </span>
            <span className="hidden sm:inline">
              제한됨 0/{quota.limit} ({formatCountdown(remainingSeconds)})
            </span>
          </>
        ) : (
          <span>
            제한됨 0/{quota.limit} ({formatCountdown(remainingSeconds)})
          </span>
        )}
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      onClick={onOpenFetchModal}
      className={className}
    >
      <Sparkles className="w-3.5 h-3.5 text-[#8590ea] shrink-0" />
      <span>가사 찾기</span>
      {quota && (
        <span className="text-[11px] font-mono tabular-nums opacity-70">
          {quota.remaining}/{quota.limit}
          {remainingSeconds > 0 && (
            <span className={compactOnMobile ? 'hidden sm:inline' : undefined}>
              {` (${formatCountdown(remainingSeconds)})`}
            </span>
          )}
        </span>
      )}
    </Button>
  );
};
