import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { formatMsToPreciseTime, parseTimeToMs } from './timeFormat';

export interface WaveformTrimmerProps {
  peaks: number[];
  durationMs: number;
  startMs: number;
  endMs: number;
  currentMs: number;
  fadeInMs: number;
  fadeOutMs: number;
  disabled?: boolean;
  onRangeChange: (startMs: number, endMs: number) => void;
  onSeekMs: (ms: number) => void;
}

const MIN_SELECTION_MS = 500;
type DragTarget = 'start' | 'end' | 'playhead' | null;

export const WaveformTrimmer: React.FC<WaveformTrimmerProps> = ({
  peaks,
  durationMs,
  startMs,
  endMs,
  currentMs,
  fadeInMs,
  fadeOutMs,
  disabled = false,
  onRangeChange,
  onSeekMs,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 128 });
  const [editingField, setEditingField] = useState<'start' | 'end' | null>(null);
  const [draftTimeValue, setDraftTimeValue] = useState('');

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0) {
        setCanvasSize({ width: Math.floor(rect.width), height: 128 });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvasSize.width <= 0 || durationMs <= 0) {
      return;
    }

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const { width, height } = canvasSize;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const startRatio = Math.max(0, Math.min(1, startMs / durationMs));
    const endRatio = Math.max(0, Math.min(1, endMs / durationMs));
    const playheadRatio = Math.max(0, Math.min(1, currentMs / durationMs));

    const startX = startRatio * width;
    const endX = endRatio * width;
    const playheadX = playheadRatio * width;

    // 1. Highlight active selection region
    ctx.fillStyle = 'rgba(94, 106, 210, 0.10)';
    ctx.fillRect(startX, 0, Math.max(0, endX - startX), height);

    // 2. Dim cut-out zones
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    if (startX > 0) {
      ctx.fillRect(0, 0, startX, height);
    }
    if (endX < width) {
      ctx.fillRect(endX, 0, width - endX, height);
    }

    // 3. Draw mirrored waveform bars
    const barCount = Math.max(1, Math.min(peaks.length, Math.floor(width / 3)));
    const barGap = 1.5;
    const step = width / barCount;
    const barWidth = Math.max(1.5, step - barGap);
    const centerY = height / 2;
    const maxBarHeight = height * 0.78;

    for (let i = 0; i < barCount; i++) {
      const peakStart = Math.floor((i * peaks.length) / barCount);
      const peakEnd = Math.max(peakStart + 1, Math.floor(((i + 1) * peaks.length) / barCount));
      let peakVal = 0;
      for (let j = peakStart; j < peakEnd; j++) {
        if (peaks[j] > peakVal) {
          peakVal = peaks[j];
        }
      }

      const x = i * step + barGap / 2;
      const barCenter = x + barWidth / 2;
      const barH = Math.max(3, peakVal * maxBarHeight);
      const y = centerY - barH / 2;

      const isInside = barCenter >= startX && barCenter <= endX;
      const isPlayed = isInside && barCenter <= playheadX;

      if (!isInside) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      } else if (isPlayed) {
        ctx.fillStyle = '#a5aeff';
      } else {
        ctx.fillStyle = '#5e6ad2';
      }

      const radius = Math.min(2, barWidth / 2);
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barH, radius);
      ctx.fill();
    }

    // 4. Draw Fade-in / Fade-out visual ramps inside selection
    if (fadeInMs > 0) {
      const fadeInWidth = Math.min(endX - startX, (fadeInMs / durationMs) * width);
      if (fadeInWidth > 2) {
        ctx.fillStyle = 'rgba(133, 144, 234, 0.18)';
        ctx.beginPath();
        ctx.moveTo(startX, height);
        ctx.lineTo(startX, 0);
        ctx.lineTo(startX + fadeInWidth, 0);
        ctx.closePath();
        ctx.fill();
      }
    }
    if (fadeOutMs > 0) {
      const fadeOutWidth = Math.min(endX - startX, (fadeOutMs / durationMs) * width);
      if (fadeOutWidth > 2) {
        ctx.fillStyle = 'rgba(133, 144, 234, 0.18)';
        ctx.beginPath();
        ctx.moveTo(endX, height);
        ctx.lineTo(endX, 0);
        ctx.lineTo(endX - fadeOutWidth, 0);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 5. Center baseline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(width, centerY);
    ctx.stroke();

    // 6. Playhead line
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(playheadX, 4);
    ctx.lineTo(playheadX, height - 4);
    ctx.stroke();
  }, [peaks, durationMs, startMs, endMs, currentMs, fadeInMs, fadeOutMs, canvasSize]);

  const pointerToMs = useCallback(
    (clientX: number): number => {
      const container = containerRef.current;
      if (!container || durationMs <= 0) {
        return 0;
      }
      const rect = container.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return Math.round(ratio * durationMs);
    },
    [durationMs],
  );

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || durationMs <= 0) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragTarget('playhead');
    const ms = pointerToMs(e.clientX);
    const clamped = Math.max(startMs, Math.min(endMs, ms));
    onSeekMs(clamped);
  };

  const handleHandlePointerDown = (
    target: 'start' | 'end',
    e: React.PointerEvent<HTMLButtonElement>,
  ) => {
    e.stopPropagation();
    if (disabled || durationMs <= 0) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragTarget(target);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragTarget || disabled || durationMs <= 0) {
      return;
    }
    const ms = pointerToMs(e.clientX);
    if (dragTarget === 'start') {
      const nextStart = Math.max(0, Math.min(endMs - MIN_SELECTION_MS, ms));
      onRangeChange(nextStart, endMs);
    } else if (dragTarget === 'end') {
      const nextEnd = Math.min(durationMs, Math.max(startMs + MIN_SELECTION_MS, ms));
      onRangeChange(startMs, nextEnd);
    } else if (dragTarget === 'playhead') {
      const clamped = Math.max(startMs, Math.min(endMs, ms));
      onSeekMs(clamped);
    }
  };

  const handlePointerUp = () => {
    setDragTarget(null);
  };

  const commitStartInput = () => {
    const parsed = parseTimeToMs(draftTimeValue);
    setEditingField(null);
    if (parsed === null) {
      return;
    }
    const clamped = Math.max(0, Math.min(endMs - MIN_SELECTION_MS, parsed));
    onRangeChange(clamped, endMs);
  };

  const commitEndInput = () => {
    const parsed = parseTimeToMs(draftTimeValue);
    setEditingField(null);
    if (parsed === null) {
      return;
    }
    const clamped = Math.min(durationMs, Math.max(startMs + MIN_SELECTION_MS, parsed));
    onRangeChange(startMs, clamped);
  };

  const startInputValue =
    editingField === 'start' ? draftTimeValue : formatMsToPreciseTime(startMs);
  const endInputValue = editingField === 'end' ? draftTimeValue : formatMsToPreciseTime(endMs);

  const startPercent = durationMs > 0 ? (startMs / durationMs) * 100 : 0;
  const endPercent = durationMs > 0 ? (endMs / durationMs) * 100 : 100;
  const selectedDurationMs = Math.max(0, endMs - startMs);
  const isTrimmed = startMs > 20 || endMs < durationMs - 50;

  return (
    <div className="space-y-3">
      {/* Waveform Canvas + Interactive Trim Handles */}
      <div
        ref={containerRef}
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative h-32 w-full rounded-xl bg-[#08090a] border border-white/[0.08] overflow-hidden select-none touch-none cursor-crosshair"
      >
        <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />

        {/* Active Selection Top/Bottom Border */}
        <div
          className="absolute top-0 bottom-0 border-y-2 border-[#5e6ad2] pointer-events-none"
          style={{
            left: `${startPercent}%`,
            width: `${Math.max(0, endPercent - startPercent)}%`,
          }}
        />

        {/* Start Trim Handle */}
        <button
          type="button"
          disabled={disabled}
          aria-label="시작 구간 핸들"
          onPointerDown={(e) => handleHandlePointerDown('start', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute top-0 bottom-0 -translate-x-1/2 w-5 flex items-center justify-center cursor-ew-resize group z-10 focus:outline-none"
          style={{ left: `${startPercent}%` }}
        >
          <span className="w-2.5 h-12 rounded-full bg-[#8590ea] border border-white/60 shadow-[0_0_12px_rgba(94,106,210,0.8)] group-hover:scale-110 transition-transform" />
        </button>

        {/* End Trim Handle */}
        <button
          type="button"
          disabled={disabled}
          aria-label="종료 구간 핸들"
          onPointerDown={(e) => handleHandlePointerDown('end', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute top-0 bottom-0 -translate-x-1/2 w-5 flex items-center justify-center cursor-ew-resize group z-10 focus:outline-none"
          style={{ left: `${endPercent}%` }}
        >
          <span className="w-2.5 h-12 rounded-full bg-[#8590ea] border border-white/60 shadow-[0_0_12px_rgba(94,106,210,0.8)] group-hover:scale-110 transition-transform" />
        </button>
      </div>

      {/* Time Inputs & Selection Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <label className="text-neutral-400">시작</label>
          <input
            type="text"
            value={startInputValue}
            disabled={disabled}
            onFocus={() => {
              setEditingField('start');
              setDraftTimeValue(formatMsToPreciseTime(startMs));
            }}
            onChange={(e) => setDraftTimeValue(e.target.value)}
            onBlur={commitStartInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            className="w-20 px-2 py-1 rounded-md bg-white/[0.04] border border-white/[0.1] text-neutral-100 font-mono text-center focus:outline-none focus:border-[#5e6ad2]"
            aria-label="시작 시간"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 text-[#a5aeff] font-medium font-mono">
            선택 {formatMsToPreciseTime(selectedDurationMs)} / 전체{' '}
            {formatMsToPreciseTime(durationMs)}
          </span>
          {isTrimmed ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRangeChange(0, durationMs)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
              title="구간 초기화"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>전체</span>
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <label className="text-neutral-400">종료</label>
          <input
            type="text"
            value={endInputValue}
            disabled={disabled}
            onFocus={() => {
              setEditingField('end');
              setDraftTimeValue(formatMsToPreciseTime(endMs));
            }}
            onChange={(e) => setDraftTimeValue(e.target.value)}
            onBlur={commitEndInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            className="w-20 px-2 py-1 rounded-md bg-white/[0.04] border border-white/[0.1] text-neutral-100 font-mono text-center focus:outline-none focus:border-[#5e6ad2]"
            aria-label="종료 시간"
          />
        </div>
      </div>
    </div>
  );
};
