import React from 'react';
import { Pause, Play, Repeat, RotateCcw } from 'lucide-react';
import { Button } from '../../atoms/Button';
import { formatMsToPreciseTime } from './timeFormat';

export interface EditorTransportBarProps {
  isPlaying: boolean;
  isLooping: boolean;
  selectionDurationMs: number;
  durationMs: number;
  showReset?: boolean;
  resetLabel?: string;
  resetTitle?: string;
  disabled?: boolean;
  playbackDisabled?: boolean;
  playButtonTitle?: string;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onReset?: () => void;
}

export const EditorTransportBar: React.FC<EditorTransportBarProps> = ({
  isPlaying,
  isLooping,
  selectionDurationMs,
  durationMs,
  showReset = false,
  resetLabel = '초기화',
  resetTitle = '편집 내용 초기화',
  disabled = false,
  playbackDisabled = false,
  playButtonTitle,
  onTogglePlay,
  onToggleLoop,
  onReset,
}) => {
  const isPlaybackDisabled = disabled || playbackDisabled;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08]">
      {/* Playback Controls */}
      <div className="flex items-center gap-2 w-full sm:w-auto">
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={isPlaybackDisabled}
          title={playButtonTitle}
          onClick={onTogglePlay}
          className="flex-1 sm:flex-initial whitespace-nowrap"
        >
          {isPlaying ? (
            <>
              <Pause className="w-3.5 h-3.5 fill-current shrink-0" />
              <span>일시정지</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              <span>구간 미리듣기</span>
            </>
          )}
        </Button>

        <button
          type="button"
          disabled={isPlaybackDisabled}
          onClick={onToggleLoop}
          className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors shrink-0 whitespace-nowrap ${
            isPlaybackDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
          } ${
            isLooping
              ? 'bg-[#5e6ad2]/20 border-[#5e6ad2]/50 text-[#a5aeff]'
              : 'bg-white/[0.04] border-white/[0.08] text-neutral-400 hover:text-white'
          }`}
        >
          <Repeat className="w-3.5 h-3.5 shrink-0" />
          <span>반복</span>
        </button>
      </div>

      {/* Duration Pill & Reset */}
      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-white/[0.06] text-xs">
        <span className="px-2.5 py-1 rounded-full bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 text-[#a5aeff] font-medium font-mono tabular-nums text-[11px] sm:text-xs whitespace-nowrap shrink-0">
          선택 {formatMsToPreciseTime(selectionDurationMs)} / 전체{' '}
          {formatMsToPreciseTime(durationMs)}
        </span>

        {showReset && onReset ? (
          <button
            type="button"
            disabled={disabled}
            onClick={onReset}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            title={resetTitle}
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>{resetLabel}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
};
