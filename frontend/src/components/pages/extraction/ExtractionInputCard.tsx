import React, { useState } from 'react';
import { Clipboard, AlertCircle, Download, Search, X } from 'lucide-react';
import { YoutubeIcon } from '../../atoms/YoutubeIcon';
import { Button } from '../../atoms/Button';
import { Spinner } from '../../atoms/Spinner';
import { extractionApi } from '../../../api/extractionApi';
import type { YouTubeSearchResultDto } from '../../../types/extraction';
import { ExtractionSearchResults } from './ExtractionSearchResults';

export interface ExtractionInputCardProps {
  onSubmit: (url: string) => Promise<void>;
  isLoading: boolean;
  activeSourceUrls?: Set<string>;
}

const YOUTUBE_REGEX =
  /^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com\/(watch\?v=|shorts\/|embed\/)|youtu\.be\/)[a-zA-Z0-9_-]+.*/i;

const OTHER_HTTP_URL_REGEX = /^https?:\/\//i;
const EMPTY_URL_SET = new Set<string>();

export const ExtractionInputCard: React.FC<ExtractionInputCardProps> = ({
  onSubmit,
  isLoading,
  activeSourceUrls = EMPTY_URL_SET,
}) => {
  const [input, setInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<YouTubeSearchResultDto[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isSearchPanelOpen, setIsSearchPanelOpen] = useState(false);
  const [submittingUrl, setSubmittingUrl] = useState<string | null>(null);
  const [requestedUrls, setRequestedUrls] = useState<Set<string>>(new Set());

  const trimmed = input.trim();
  const isYoutubeUrl = YOUTUBE_REGEX.test(trimmed);
  const isInvalidUrl = trimmed.length > 0 && OTHER_HTTP_URL_REGEX.test(trimmed) && !isYoutubeUrl;
  const isBusy = isLoading || isSearching;

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setInput(text.trim());
        setErrorMessage(null);
      }
    } catch {
      // Clipboard read may fail without user gesture or permissions
    }
  };

  const executeSearch = async (query: string) => {
    setSearchQuery(query);
    setIsSearchPanelOpen(true);
    setIsSearching(true);
    setSearchError(null);
    setRequestedUrls(new Set());

    try {
      const results = await extractionApi.searchYoutube(query, 10);
      setSearchResults(results);
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'YouTube 검색 중 오류가 발생했습니다.';
      setSearchResults([]);
      setSearchError(message);
    } finally {
      setIsSearching(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!trimmed) {
      setErrorMessage('검색어 또는 YouTube 영상 URL을 입력해주세요.');
      return;
    }

    if (isInvalidUrl) {
      setErrorMessage(
        '올바른 YouTube 영상 URL 형식이 아닙니다. (예: https://www.youtube.com/watch?v=...)',
      );
      return;
    }

    setErrorMessage(null);

    if (isYoutubeUrl) {
      try {
        await onSubmit(trimmed);
        setInput('');
      } catch (err: unknown) {
        const message =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          '추출 요청 중 오류가 발생했습니다.';
        setErrorMessage(message);
      }
      return;
    }

    if (trimmed.length > 100) {
      setErrorMessage('검색어는 100자 이내로 입력해주세요.');
      return;
    }

    await executeSearch(trimmed);
  };

  const handleExtractFromSearch = async (item: YouTubeSearchResultDto) => {
    setSubmittingUrl(item.url);
    try {
      await onSubmit(item.url);
      setRequestedUrls((prev) => {
        const next = new Set(prev);
        next.add(item.url);
        return next;
      });
    } catch {
      // Toast error is handled by parent mutation
    } finally {
      setSubmittingUrl(null);
    }
  };

  return (
    <div className="bg-[#0f1011] border border-white/[0.08] rounded-2xl p-5 sm:p-6 shadow-xl backdrop-blur-xl">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500">
          <YoutubeIcon className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-sm sm:text-base font-semibold text-neutral-100 flex items-center gap-2">
            YouTube 검색 및 음원 추출
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            곡 제목이나 검색어를 입력해 바로 찾거나, YouTube 영상 링크를 붙여넣어 MP3로 추출하세요.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2 sm:gap-2.5">
          <div className="relative flex-1 flex items-center min-w-0">
            <div className="absolute left-3.5 text-neutral-400 pointer-events-none">
              {isYoutubeUrl ? (
                <YoutubeIcon className="w-4 h-4 text-red-500" />
              ) : (
                <Search className="w-4 h-4 text-neutral-500" />
              )}
            </div>

            <input
              type="text"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                }
              }}
              placeholder="YouTube 검색어를 입력하거나 영상 URL을 붙여넣으세요"
              disabled={isBusy}
              className={`w-full bg-white/[0.03] border rounded-xl pl-10 pr-20 sm:pr-24 py-2.5 text-xs text-neutral-100 placeholder-neutral-500 transition-colors outline-none focus:ring-1 ${
                isInvalidUrl
                  ? 'border-red-500/50 focus:border-red-500 focus:ring-red-500/20'
                  : 'border-white/[0.1] focus:border-[#5e6ad2] focus:ring-[#5e6ad2]/20'
              }`}
            />

            <div className="absolute right-2 flex items-center gap-1">
              {input.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setInput('');
                    setErrorMessage(null);
                  }}
                  disabled={isBusy}
                  title="입력 지우기"
                  className="p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlePaste}
                  disabled={isBusy}
                  title="클립보드에서 붙여넣기"
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-neutral-400 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Clipboard className="w-3 h-3" />
                  <span>붙여넣기</span>
                </button>
              )}
            </div>
          </div>

          <Button
            type="submit"
            disabled={isBusy || !trimmed || isInvalidUrl}
            className="h-[38px] rounded-xl px-4 sm:px-5 text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
          >
            {isSearching ? (
              <span className="flex items-center gap-1.5 sm:gap-2">
                <Spinner size="sm" />
                <span>검색 중...</span>
              </span>
            ) : isLoading && isYoutubeUrl ? (
              <span className="flex items-center gap-1.5 sm:gap-2">
                <Spinner size="sm" />
                <span>추출 요청 중...</span>
              </span>
            ) : isYoutubeUrl ? (
              <span className="flex items-center gap-1.5 sm:gap-2">
                <Download className="w-4 h-4" />
                <span>음원 추출</span>
              </span>
            ) : (
              <span className="flex items-center gap-1.5 sm:gap-2">
                <Search className="w-4 h-4" />
                <span>YouTube 검색</span>
              </span>
            )}
          </Button>
        </div>

        {errorMessage ? (
          <div className="flex items-center gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 px-3 py-2 rounded-xl animate-fade-in">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        ) : null}
      </form>

      {isSearchPanelOpen ? (
        <ExtractionSearchResults
          key={searchQuery}
          query={searchQuery}
          results={searchResults}
          isSearching={isSearching}
          errorMessage={searchError}
          activeSourceUrls={activeSourceUrls}
          requestedUrls={requestedUrls}
          submittingUrl={submittingUrl}
          onExtract={handleExtractFromSearch}
          onClose={() => setIsSearchPanelOpen(false)}
          onRetry={() => executeSearch(searchQuery)}
        />
      ) : null}
    </div>
  );
};
