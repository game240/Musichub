import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Minus, Plus, ZoomIn } from 'lucide-react';
import { Button } from '../../atoms/Button';
import { Skeleton } from '../../atoms/Skeleton';
import { Spinner } from '../../atoms/Spinner';
import { formatMsToPreciseTime, parseTimeToMs } from './timeFormat';

export type WaveformStatus = 'ready' | 'loading' | 'error';

export interface WaveformTrimmerProps {
  peaks: number[];
  durationMs: number;
  startMs: number;
  endMs: number;
  currentMs: number;
  fadeInMs: number;
  fadeOutMs: number;
  disabled?: boolean;
  waveformStatus?: WaveformStatus;
  waveformErrorMessage?: string | null;
  onRetryWaveform?: () => void;
  onRangeChange: (startMs: number, endMs: number) => void;
  onSeekMs: (ms: number) => void;
}

const MIN_SELECTION_MS = 500;
const ZOOM_LEVELS: (1 | 2 | 4)[] = [1, 2, 4];
const SKELETON_BAR_HEIGHTS = [
  22, 34, 48, 30, 56, 72, 44, 62, 78, 50, 36, 64, 82, 58, 42, 70, 86, 60, 38, 54, 76, 46, 66, 80,
  52, 34, 60, 74, 48, 68, 84, 56, 40, 62, 78, 46, 32, 58, 72, 44, 64, 50, 36, 52, 40, 28, 38, 24,
];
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
  waveformStatus = 'ready',
  waveformErrorMessage = null,
  onRetryWaveform,
  onRangeChange,
  onSeekMs,
}) => {
  const isWaveformReady = waveformStatus === 'ready';
  const isRangeDisabled = disabled || durationMs <= 0;
  const scrollRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [zoom, setZoom] = useState<1 | 2 | 4>(1);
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
  }, [zoom, waveformStatus]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!isWaveformReady || !canvas || canvasSize.width <= 0 || durationMs <= 0) {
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

    // 3. Draw mirrored waveform bars (increases bar resolution proportionally when zoomed)
    const barCount = Math.max(1, Math.min(peaks.length, Math.floor(width / 2.5)));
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
  }, [
    isWaveformReady,
    peaks,
    durationMs,
    startMs,
    endMs,
    currentMs,
    fadeInMs,
    fadeOutMs,
    canvasSize,
  ]);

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
    if (disabled || !isWaveformReady || durationMs <= 0) {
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
    if (disabled || !isWaveformReady || durationMs <= 0) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragTarget(target);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragTarget || disabled || !isWaveformReady || durationMs <= 0) {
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

  const nudgeStart = (deltaMs: number) => {
    if (disabled || durationMs <= 0) {
      return;
    }
    const nextStart = Math.max(0, Math.min(endMs - MIN_SELECTION_MS, startMs + deltaMs));
    onRangeChange(nextStart, endMs);
  };

  const nudgeEnd = (deltaMs: number) => {
    if (disabled || durationMs <= 0) {
      return;
    }
    const nextEnd = Math.min(durationMs, Math.max(startMs + MIN_SELECTION_MS, endMs + deltaMs));
    onRangeChange(startMs, nextEnd);
  };

  const handleHandleKeyDown = (target: 'start' | 'end', e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 1000 : 100;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (target === 'start') {
        nudgeStart(-step);
      } else {
        nudgeEnd(-step);
      }
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (target === 'start') {
        nudgeStart(step);
      } else {
        nudgeEnd(step);
      }
    }
  };

  const handleZoomChange = (nextZoom: 1 | 2 | 4) => {
    setZoom(nextZoom);
    requestAnimationFrame(() => {
      const scroller = scrollRef.current;
      if (!scroller || durationMs <= 0) {
        return;
      }
      if (nextZoom === 1) {
        scroller.scrollLeft = 0;
        return;
      }
      const focusRatio = Math.max(0, Math.min(1, currentMs / durationMs));
      const fullWidth = scroller.clientWidth * nextZoom;
      scroller.scrollLeft = Math.max(0, focusRatio * fullWidth - scroller.clientWidth / 2);
    });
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

  const toolbarHelperText =
    waveformStatus === 'loading'
      ? '파형 분석 중에도 아래 시간 입력과 음량·저장 옵션을 바로 수정할 수 있습니다'
      : waveformStatus === 'error'
        ? '파형을 불러오지 못했지만 시간 입력과 음량·저장 옵션은 그대로 사용할 수 있습니다'
        : '파형을 클릭해 이동하거나 핸들을 드래그해 구간을 조절하세요';

  return (
    <div className="space-y-3">
      {/* Zoom Toolbar */}
      <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-400">
        <span className="break-keep">{toolbarHelperText}</span>
        <div className="flex items-center gap-1 shrink-0">
          <ZoomIn className="w-3.5 h-3.5 text-neutral-500 mr-0.5" />
          {ZOOM_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              disabled={disabled || !isWaveformReady}
              onClick={() => handleZoomChange(level)}
              className={`px-2 py-0.5 rounded-md font-mono transition-colors ${
                disabled || !isWaveformReady ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
              } ${
                zoom === level
                  ? 'bg-[#5e6ad2]/25 text-[#a5aeff] border border-[#5e6ad2]/40'
                  : 'bg-white/[0.03] text-neutral-400 border border-white/[0.06] hover:text-white'
              }`}
            >
              {level}x
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Zoomed Waveform Canvas / Skeleton / Error */}
      <div
        className={`relative rounded-xl overflow-hidden border bg-[#08090a] ${
          waveformStatus === 'error' ? 'border-red-500/20' : 'border-white/[0.08]'
        }`}
      >
        {waveformStatus === 'loading' ? (
          <div className="relative h-32 w-full overflow-hidden">
            {durationMs > 0 ? (
              <div
                className="absolute top-0 bottom-0 bg-[#5e6ad2]/10 border-y border-[#5e6ad2]/40 pointer-events-none"
                style={{
                  left: `${startPercent}%`,
                  width: `${Math.max(0, endPercent - startPercent)}%`,
                }}
              />
            ) : null}

            <div
              className="h-full w-full px-3 flex items-center justify-between gap-1 opacity-60 pointer-events-none"
              aria-hidden="true"
            >
              {SKELETON_BAR_HEIGHTS.map((barHeight, index) => (
                <Skeleton
                  key={index}
                  className="flex-1 rounded-full bg-white/[0.08]"
                  style={{ height: `${barHeight}%` }}
                />
              ))}
            </div>

            <div className="absolute inset-0 flex items-center justify-center p-3 pointer-events-none">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0f1011]/85 backdrop-blur-sm border border-white/[0.1] shadow-lg">
                <Spinner size="sm" className="text-[#8590ea]" />
                <span className="text-xs text-neutral-200">오디오 파형을 분석하고 있습니다...</span>
              </div>
            </div>
          </div>
        ) : waveformStatus === 'error' ? (
          <div className="h-32 w-full flex flex-col items-center justify-center gap-2.5 p-4 text-center">
            <div className="inline-flex items-center gap-1.5 text-xs text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{waveformErrorMessage || '파형 데이터를 불러오지 못했습니다.'}</span>
            </div>
            {onRetryWaveform ? (
              <Button type="button" variant="secondary" size="sm" onClick={onRetryWaveform}>
                파형 다시 불러오기
              </Button>
            ) : null}
          </div>
        ) : (
          <div ref={scrollRef} className="w-full overflow-x-auto">
            <div
              ref={containerRef}
              onPointerDown={handleTrackPointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ width: `${zoom * 100}%` }}
              className="relative h-32 min-w-full overflow-hidden select-none touch-none cursor-crosshair"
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
                onKeyDown={(e) => handleHandleKeyDown('start', e)}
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
                onKeyDown={(e) => handleHandleKeyDown('end', e)}
                className="absolute top-0 bottom-0 -translate-x-1/2 w-5 flex items-center justify-center cursor-ew-resize group z-10 focus:outline-none"
                style={{ left: `${endPercent}%` }}
              >
                <span className="w-2.5 h-12 rounded-full bg-[#8590ea] border border-white/60 shadow-[0_0_12px_rgba(94,106,210,0.8)] group-hover:scale-110 transition-transform" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Time Inputs (with 0.1s nudge) & Live Timeline */}
      <div className="grid grid-cols-2 sm:grid-cols-3 items-center gap-2 sm:gap-2.5 text-[11px] sm:text-xs">
        <div className="order-2 sm:order-1 flex items-center gap-1 sm:gap-1.5 justify-start">
          <label className="text-neutral-400 shrink-0">시작</label>
          <div className="inline-flex items-center rounded-md bg-white/[0.04] border border-white/[0.1] overflow-hidden">
            <button
              type="button"
              disabled={isRangeDisabled || startMs <= 0}
              onClick={(e) => nudgeStart(e.shiftKey ? -1000 : -100)}
              title="시작 시간 0.1초 당기기 (Shift: 1초)"
              className="p-1 text-neutral-400 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer"
              aria-label="시작 시간 0.1초 감소"
            >
              <Minus className="w-3 h-3" />
            </button>
            <input
              type="text"
              value={startInputValue}
              disabled={isRangeDisabled}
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
              className="w-13 sm:w-16 py-1 bg-transparent text-neutral-100 font-mono text-center focus:outline-none disabled:opacity-40"
              aria-label="시작 시간"
            />
            <button
              type="button"
              disabled={isRangeDisabled || startMs >= endMs - MIN_SELECTION_MS}
              onClick={(e) => nudgeStart(e.shiftKey ? 1000 : 100)}
              title="시작 시간 0.1초 밀기 (Shift: 1초)"
              className="p-1 text-neutral-400 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer"
              aria-label="시작 시간 0.1초 증가"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="order-1 sm:order-2 col-span-2 sm:col-span-1 flex items-center justify-center">
          <span className="px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] text-neutral-300 font-medium font-mono tabular-nums whitespace-nowrap">
            <span className="text-white">{formatMsToPreciseTime(currentMs)}</span>
            <span className="text-neutral-500 mx-1">/</span>
            <span className="text-neutral-400">{formatMsToPreciseTime(durationMs)}</span>
          </span>
        </div>

        <div className="order-3 flex items-center gap-1 sm:gap-1.5 justify-end">
          <label className="text-neutral-400 shrink-0">종료</label>
          <div className="inline-flex items-center rounded-md bg-white/[0.04] border border-white/[0.1] overflow-hidden">
            <button
              type="button"
              disabled={isRangeDisabled || endMs <= startMs + MIN_SELECTION_MS}
              onClick={(e) => nudgeEnd(e.shiftKey ? -1000 : -100)}
              title="종료 시간 0.1초 당기기 (Shift: 1초)"
              className="p-1 text-neutral-400 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer"
              aria-label="종료 시간 0.1초 감소"
            >
              <Minus className="w-3 h-3" />
            </button>
            <input
              type="text"
              value={endInputValue}
              disabled={isRangeDisabled}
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
              className="w-13 sm:w-16 py-1 bg-transparent text-neutral-100 font-mono text-center focus:outline-none disabled:opacity-40"
              aria-label="종료 시간"
            />
            <button
              type="button"
              disabled={isRangeDisabled || endMs >= durationMs}
              onClick={(e) => nudgeEnd(e.shiftKey ? 1000 : 100)}
              title="종료 시간 0.1초 밀기 (Shift: 1초)"
              className="p-1 text-neutral-400 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer"
              aria-label="종료 시간 0.1초 증가"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
