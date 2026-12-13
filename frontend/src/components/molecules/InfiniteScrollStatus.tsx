import React from 'react';
import { Spinner } from '../atoms/Spinner';
import { cn } from '../../utils/cn';

export interface InfiniteScrollStatusProps {
  hasMore?: boolean;
  isLoading?: boolean;
  isError?: boolean;
  onRetry: () => void;
  loadingLabel?: string;
  errorLabel?: string;
  idleLabel?: string;
  className?: string;
}

export const InfiniteScrollStatus: React.FC<InfiniteScrollStatusProps> = ({
  hasMore = false,
  isLoading = false,
  isError = false,
  onRetry,
  loadingLabel = '목록을 더 불러오는 중...',
  errorLabel = '목록을 더 불러오지 못했습니다.',
  idleLabel = '스크롤하면 다음 항목을 불러옵니다',
  className = '',
}) => {
  if (!hasMore && !isLoading && !isError) {
    return null;
  }

  return (
    <div
      className={cn(
        'border-t border-white/[0.06] bg-white/[0.015] px-4 py-3 flex items-center justify-center',
        className,
      )}
    >
      {isError ? (
        <div className="flex items-center gap-3 text-xs text-neutral-400">
          <span>{errorLabel}</span>
          <button
            type="button"
            onClick={onRetry}
            className="px-2.5 py-1 rounded-md border border-white/[0.1] bg-white/[0.05] text-neutral-200 hover:text-white hover:bg-white/[0.1] transition-colors cursor-pointer"
          >
            다시 시도
          </button>
        </div>
      ) : isLoading ? (
        <div className="flex items-center gap-2 text-xs text-neutral-400">
          <Spinner size="sm" className="w-3.5 h-3.5 text-[#8590ea]" />
          <span>{loadingLabel}</span>
        </div>
      ) : (
        <span className="text-xs text-neutral-500">{idleLabel}</span>
      )}
    </div>
  );
};
