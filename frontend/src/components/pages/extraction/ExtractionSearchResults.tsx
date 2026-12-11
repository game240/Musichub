import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Download,
  Play,
  Radio,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { YouTubeSearchResultDto } from '../../../types/extraction';
import { Spinner } from '../../atoms/Spinner';

export interface ExtractionSearchResultsProps {
  query: string;
  results: YouTubeSearchResultDto[];
  isSearching: boolean;
  errorMessage: string | null;
  activeSourceUrls: Set<string>;
  requestedUrls: Set<string>;
  submittingUrl: string | null;
  onExtract: (item: YouTubeSearchResultDto) => void;
  onClose: () => void;
  onRetry: () => void;
}

const MAX_EXTRACTABLE_DURATION_SECONDS = 1800;

function formatDurationLabel(seconds: number | null, isLive: boolean): string | null {
  if (isLive) {
    return 'LIVE';
  }
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return null;
  }

  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

export const ExtractionSearchResults: React.FC<ExtractionSearchResultsProps> = ({
  query,
  results,
  isSearching,
  errorMessage,
  activeSourceUrls,
  requestedUrls,
  submittingUrl,
  onExtract,
  onClose,
  onRetry,
}) => {
  const [previewVideoId, setPreviewVideoId] = useState<string | null>(null);
  const openPreviewVideoId = results.some((r) => r.videoId === previewVideoId)
    ? previewVideoId
    : null;

  return (
    <div className="mt-4 pt-4 border-t border-white/[0.06] animate-fade-in">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Search className="w-3.5 h-3.5 text-[#8590ea] shrink-0" />
          <span className="text-xs font-medium text-neutral-300 truncate">
            &ldquo;{query}&rdquo; 검색 결과
          </span>
          {!isSearching && !errorMessage ? (
            <span className="text-[11px] font-mono text-neutral-500 shrink-0">
              {results.length}건
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onClose}
          title="검색 결과 닫기"
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-neutral-400 hover:text-neutral-200 bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] transition-colors cursor-pointer shrink-0"
        >
          <X className="w-3 h-3" />
          <span>닫기</span>
        </button>
      </div>

      {isSearching ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.05] animate-pulse"
            >
              <div className="w-24 sm:w-28 aspect-video rounded-lg bg-white/[0.06] shrink-0" />
              <div className="flex-1 min-w-0 flex flex-col gap-2">
                <div className="h-3.5 w-3/4 rounded bg-white/[0.07]" />
                <div className="h-2.5 w-1/3 rounded bg-white/[0.05]" />
              </div>
              <div className="h-8 w-20 rounded-lg bg-white/[0.06] shrink-0" />
            </div>
          ))}
        </div>
      ) : errorMessage ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-300">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium text-neutral-100 bg-white/[0.08] hover:bg-white/[0.14] transition-colors cursor-pointer self-end sm:self-center shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>다시 검색</span>
          </button>
        </div>
      ) : results.length === 0 ? (
        <div className="py-8 text-center rounded-xl bg-white/[0.02] border border-white/[0.05]">
          <p className="text-xs font-medium text-neutral-300">검색 결과가 없습니다</p>
          <p className="text-[11px] text-neutral-500 mt-1">
            다른 키워드로 검색하거나 YouTube 영상 URL을 직접 입력해보세요.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-1">
          {results.map((item) => {
            const durationLabel = formatDurationLabel(item.durationSeconds, item.isLive);
            const isTooLong =
              !item.isLive &&
              item.durationSeconds !== null &&
              item.durationSeconds > MAX_EXTRACTABLE_DURATION_SECONDS;
            const isUnavailable = item.isLive || isTooLong;
            const isActive = activeSourceUrls.has(item.url);
            const isRequested = requestedUrls.has(item.url);
            const isSubmitting = submittingUrl === item.url;
            const isPreviewOpen = openPreviewVideoId === item.videoId;

            return (
              <div
                key={item.videoId}
                className="rounded-xl bg-white/[0.02] hover:bg-white/[0.04] border border-white/[0.06] transition-colors p-2.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                    <div className="relative w-24 sm:w-28 aspect-video rounded-lg overflow-hidden bg-white/[0.04] shrink-0 border border-white/[0.06]">
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : null}
                      {durationLabel ? (
                        <span
                          className={`absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium leading-none ${
                            item.isLive
                              ? 'bg-red-600/90 text-white'
                              : 'bg-black/80 text-neutral-100'
                          }`}
                        >
                          {durationLabel}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex-1 min-w-0">
                      <p className="text-xs sm:text-sm font-medium text-neutral-100 line-clamp-2 leading-snug">
                        {item.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        {item.channel ? (
                          <span className="text-[11px] text-neutral-400 truncate max-w-[220px]">
                            {item.channel}
                          </span>
                        ) : null}
                        {item.isLive ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-red-500/10 text-red-400 border border-red-500/20">
                            <Radio className="w-2.5 h-2.5" />
                            <span>라이브 추출 불가</span>
                          </span>
                        ) : isTooLong ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                            <Clock className="w-2.5 h-2.5" />
                            <span>30분 초과 추출 불가</span>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewVideoId(isPreviewOpen ? null : item.videoId)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                        isPreviewOpen
                          ? 'bg-white/[0.1] text-white border-white/[0.18]'
                          : 'bg-white/[0.03] hover:bg-white/[0.08] text-neutral-300 border-white/[0.08]'
                      }`}
                    >
                      {isPreviewOpen ? (
                        <>
                          <X className="w-3 h-3" />
                          <span>닫기</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3" />
                          <span>미리보기</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isUnavailable || isActive || isRequested || isSubmitting}
                      onClick={() => onExtract(item)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                        isActive || isRequested
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25 cursor-default'
                          : isUnavailable
                            ? 'bg-white/[0.03] text-neutral-500 border-white/[0.06] cursor-not-allowed'
                            : 'bg-[#5e6ad2] hover:bg-[#6f7cf4] text-white border-indigo-400/30 cursor-pointer disabled:opacity-60'
                      }`}
                    >
                      {isSubmitting ? (
                        <>
                          <Spinner size="sm" />
                          <span>요청 중</span>
                        </>
                      ) : isActive ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>추출 중</span>
                        </>
                      ) : isRequested ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>요청됨</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3 h-3" />
                          <span>음원 추출</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {isPreviewOpen ? (
                  <div className="mt-2.5 pt-2.5 border-t border-white/[0.06]">
                    <div className="w-full max-w-md aspect-video rounded-lg overflow-hidden bg-black border border-white/[0.08]">
                      <iframe
                        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(item.videoId)}?autoplay=1`}
                        title={item.title}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        className="w-full h-full border-0"
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
