import React, { useEffect, useRef, useState } from 'react';
import { Check, Disc3, Loader2, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react';
import { cn } from '../../../../utils/cn';
import { Tooltip } from '../../../atoms/Tooltip';

type DemoPhase = 'empty' | 'moving' | 'pressing' | 'fetching' | 'ready';
type CursorMotionPhase = 'idle' | 'moving' | 'pressing';

interface DemoLyricLine {
  timeSec: number;
  text: string;
}

const DEMO_LINES: DemoLyricLine[] = [
  { timeSec: 12.4, text: '창밖을 스치는 차가운 밤공기 끝에' },
  { timeSec: 18.1, text: '희미하게 번져가는 가로등 불빛 아래' },
  { timeSec: 24.5, text: '아무 말 없이 나란히 걷던 그 골목길' },
  { timeSec: 31.2, text: '아직도 귓가에 맴도는 그날의 멜로디' },
];

const EMPTY_END_MS = 900;
const MOVING_END_MS = 1650;
const PRESSING_END_MS = 1930;
const FETCHING_END_MS = 3280;
const SYNC_MOVING_START_MS = 5600;
const SYNC_PRESSING_START_MS = 6350;
const SYNC_APPLIED_MS = 6650;
const CYCLE_DURATION_MS = 12000;

const formatPreciseSeconds = (seconds: number): string => {
  const totalTenths = Math.max(0, Math.round(seconds * 10));
  const mins = Math.floor(totalTenths / 600);
  const secTenths = totalTenths % 600;
  const wholeSecs = Math.floor(secTenths / 10);
  const tenths = secTenths % 10;
  return `${mins}:${String(wholeSecs).padStart(2, '0')}.${tenths}`;
};

interface PointerCursorProps {
  phase: CursorMotionPhase;
  positionClassName?: string;
}

const PointerCursor: React.FC<PointerCursorProps> = ({
  phase,
  positionClassName = '-bottom-3 -right-2',
}) => (
  <div
    aria-hidden="true"
    className={cn(
      'pointer-events-none absolute z-20 transition-all duration-700 ease-out',
      positionClassName,
      phase === 'moving'
        ? 'translate-x-0 translate-y-0 opacity-100 scale-100'
        : phase === 'pressing'
          ? '-translate-x-0.5 -translate-y-0.5 opacity-100 scale-75 duration-150'
          : 'translate-x-5 translate-y-4 opacity-0 scale-100',
    )}
  >
    {phase === 'pressing' && (
      <span className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-white/50 animate-ping" />
    )}
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      className="drop-shadow-[0_3px_8px_rgba(0,0,0,0.65)]"
    >
      <path
        d="M4.5 3.5L19 11.2L12.3 13.1L9.5 19.5L4.5 3.5Z"
        fill="#ffffff"
        stroke="#08090a"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  </div>
);

export const AiLyricsMockup: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const elapsedRef = useRef(0);
  const [isInView, setIsInView] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [manualLineIdx, setManualLineIdx] = useState<number | null>(null);
  const [manualOffsetSec, setManualOffsetSec] = useState<number | null>(null);
  const [isAutoLoopPaused, setIsAutoLoopPaused] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsInView(true);
        }
      },
      { threshold: 0.3 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isInView || isAutoLoopPaused || typeof requestAnimationFrame === 'undefined') {
      return;
    }

    let frameId = 0;
    let lastTick = performance.now();

    const tick = (now: number) => {
      const delta = Math.min(100, Math.max(0, now - lastTick));
      lastTick = now;

      const nextElapsed = (elapsedRef.current + delta) % CYCLE_DURATION_MS;
      if (nextElapsed < elapsedRef.current) {
        setManualLineIdx(null);
        setManualOffsetSec(null);
      }
      elapsedRef.current = nextElapsed;
      setElapsedMs(nextElapsed);

      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isInView, isAutoLoopPaused]);

  const phase: DemoPhase =
    elapsedMs < EMPTY_END_MS
      ? 'empty'
      : elapsedMs < MOVING_END_MS
        ? 'moving'
        : elapsedMs < PRESSING_END_MS
          ? 'pressing'
          : elapsedMs < FETCHING_END_MS
            ? 'fetching'
            : 'ready';

  const fetchCursorPhase: CursorMotionPhase =
    phase === 'moving' ? 'moving' : phase === 'pressing' ? 'pressing' : 'idle';

  const syncCursorPhase: CursorMotionPhase =
    !isAutoLoopPaused && phase === 'ready'
      ? elapsedMs >= SYNC_MOVING_START_MS && elapsedMs < SYNC_PRESSING_START_MS
        ? 'moving'
        : elapsedMs >= SYNC_PRESSING_START_MS && elapsedMs < SYNC_APPLIED_MS
          ? 'pressing'
          : 'idle'
      : 'idle';

  const readyElapsedMs = Math.max(0, elapsedMs - FETCHING_END_MS);
  const revealedCount =
    phase === 'ready' ? DEMO_LINES.filter((_, idx) => readyElapsedMs >= 60 + idx * 90).length : 0;
  const autoLineIdx = readyElapsedMs < 1300 ? 0 : 1;
  const activeLineIdx = manualLineIdx ?? autoLineIdx;

  const autoOffsetSec = phase === 'ready' && elapsedMs >= SYNC_APPLIED_MS ? 0.5 : 0;
  const effectiveOffsetSec = manualOffsetSec ?? autoOffsetSec;
  const isSyncPulseActive =
    !isAutoLoopPaused &&
    phase === 'ready' &&
    elapsedMs >= SYNC_APPLIED_MS &&
    elapsedMs < SYNC_APPLIED_MS + 900;

  const formattedOffset =
    effectiveOffsetSec > 0
      ? `+${effectiveOffsetSec.toFixed(1)}s`
      : `${effectiveOffsetSec.toFixed(1)}s`;

  const progressRatio = Math.min(1, Math.max(0, elapsedMs / CYCLE_DURATION_MS));

  const handleTriggerFetch = () => {
    if (phase === 'moving' || phase === 'pressing' || phase === 'fetching') {
      return;
    }
    setManualLineIdx(null);
    setManualOffsetSec(null);
    setIsAutoLoopPaused(false);
    elapsedRef.current = MOVING_END_MS;
    setElapsedMs(MOVING_END_MS);
  };

  const handleResetDemo = () => {
    setManualLineIdx(null);
    setManualOffsetSec(null);
    setIsAutoLoopPaused(false);
    elapsedRef.current = 0;
    setElapsedMs(0);
  };

  const handleSelectLine = (index: number) => {
    setIsAutoLoopPaused(true);
    setManualLineIdx(index);
  };

  const handleAdjustSync = (deltaSec: number) => {
    setIsAutoLoopPaused(true);
    setManualOffsetSec(Number((effectiveOffsetSec + deltaSec).toFixed(1)));
  };

  return (
    <div
      ref={containerRef}
      className="w-full rounded-2xl border border-white/8 bg-[#0f1011]/90 backdrop-blur-xl shadow-2xl shadow-black/80 overflow-hidden text-neutral-200 select-none"
    >
      {/* Window Header */}
      <div className="h-10 px-4 border-b border-white/6 bg-white/2 flex items-center justify-between gap-2 text-xs text-neutral-400">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex gap-1.5 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-neutral-700/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-neutral-700/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-neutral-700/80" />
          </div>
          <span className="ml-1.5 font-mono text-[11px] text-neutral-300 truncate">가사 보기</span>
        </div>
      </div>

      {/* Main Content */}
      <div className="p-4 sm:p-5 space-y-4">
        {/* Track Header + Status / Replay */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-linear-to-br from-[#5e6ad2]/30 to-purple-500/20 border border-white/10 flex items-center justify-center shrink-0">
              <Disc3 className="w-4 h-4 text-[#8590ed]" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-white truncate">
                Midnight Session (Live Cover)
              </p>
              <p className="text-[11px] text-neutral-400 truncate">미발매 라이브 음원</p>
            </div>
          </div>

          {phase === 'ready' ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                <Check className="w-3 h-3" />
                <span>생성 완료</span>
              </span>
              <Tooltip content="다시 시연" side="top">
                <button
                  type="button"
                  onClick={handleResetDemo}
                  aria-label="가사 생성 다시 보기"
                  className="p-1.5 rounded-lg bg-white/4 hover:bg-white/8 border border-white/8 text-neutral-400 hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            </div>
          ) : phase === 'fetching' ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#5e6ad2]/15 border border-[#5e6ad2]/35 text-[#b5bdf6] shrink-0">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>AI 생성 중</span>
            </span>
          ) : (
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/4 border border-white/8 text-neutral-400 shrink-0">
              가사 없음
            </span>
          )}
        </div>

        {/* Fixed-Height Stage Container (prevents layout jump across states) */}
        <div className="h-60 flex flex-col justify-between">
          {phase === 'empty' || phase === 'moving' || phase === 'pressing' ? (
            <div className="flex-1 rounded-xl border border-dashed border-white/8 bg-[#08090a] px-4 flex flex-col items-center justify-center text-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/4 border border-white/8 flex items-center justify-center text-neutral-300">
                <Sparkles className="w-4 h-4 text-[#8590ea]" />
              </div>
              <div className="space-y-1">
                <p className="text-xs sm:text-sm font-medium text-neutral-200">
                  등록된 가사가 없는 음원입니다
                </p>
                <p className="text-[11px] text-neutral-400">
                  버튼을 누르면 AI가 음원에 맞는 가사를 자동으로 찾아줍니다.
                </p>
              </div>
              <div className="relative inline-flex">
                <button
                  type="button"
                  onClick={handleTriggerFetch}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border transition-all duration-200 cursor-pointer',
                    phase === 'pressing'
                      ? 'scale-95 bg-[#6f7cf4] border-indigo-300/60 text-white ring-4 ring-[#5e6ad2]/35'
                      : phase === 'moving'
                        ? 'bg-[#6f7cf4] border-indigo-300/40 text-white shadow-lg shadow-[#5e6ad2]/30'
                        : 'bg-[#5e6ad2] hover:bg-[#6f7cf4] border-indigo-400/30 text-white shadow-lg shadow-[#5e6ad2]/20',
                  )}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI 가사 찾기</span>
                </button>

                <PointerCursor phase={fetchCursorPhase} />
              </div>
            </div>
          ) : phase === 'fetching' ? (
            <div className="flex-1 rounded-xl border border-white/8 bg-[#08090a] p-4 flex flex-col gap-4">
              <div className="flex items-center gap-2.5">
                <Loader2 className="w-4 h-4 text-[#8590ea] animate-spin shrink-0" />
                <span className="text-xs font-medium text-neutral-200">
                  AI가 음원을 분석해 가사와 싱크를 생성하고 있습니다...
                </span>
              </div>

              <div className="space-y-2.5 my-auto">
                <div className="h-7 rounded-lg bg-white/4 animate-pulse w-[82%]" />
                <div
                  className="h-7 rounded-lg bg-white/4 animate-pulse w-[68%]"
                  style={{ animationDelay: '120ms' }}
                />
                <div
                  className="h-7 rounded-lg bg-white/4 animate-pulse w-[76%]"
                  style={{ animationDelay: '240ms' }}
                />
                <div
                  className="h-7 rounded-lg bg-white/4 animate-pulse w-[60%]"
                  style={{ animationDelay: '360ms' }}
                />
              </div>
            </div>
          ) : (
            <>
              <div className="rounded-xl bg-[#08090a] border border-white/8 p-2.5 space-y-1">
                {DEMO_LINES.map((line, index) => {
                  const isVisible = index < revealedCount;
                  const isActive = index === activeLineIdx;
                  const shiftedTimeSec = Math.max(0, line.timeSec + effectiveOffsetSec);

                  return (
                    <button
                      key={line.timeSec}
                      type="button"
                      onClick={() => handleSelectLine(index)}
                      className={cn(
                        'w-full flex items-baseline gap-3 px-3 py-2 rounded-lg text-left transition-all duration-300 cursor-pointer',
                        isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1.5',
                        isActive
                          ? 'bg-[#5e6ad2]/15 border border-[#5e6ad2]/30'
                          : 'border border-transparent hover:bg-white/3',
                      )}
                    >
                      <span
                        className={cn(
                          'text-[11px] font-mono tabular-nums shrink-0 transition-colors duration-300',
                          isSyncPulseActive
                            ? 'text-[#a5aef3] font-semibold'
                            : isActive
                              ? 'text-[#8590ea] font-semibold'
                              : 'text-neutral-500',
                        )}
                      >
                        {formatPreciseSeconds(shiftedTimeSec)}
                      </span>
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate text-xs sm:text-sm leading-relaxed transition-colors',
                          isActive ? 'text-white font-semibold' : 'text-neutral-400',
                        )}
                      >
                        {line.text}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Compact 1-Row Sync Adjustment Demo Bar */}
              <div className="flex items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-1.5 pl-2 text-[11px] text-neutral-400">
                  <SlidersHorizontal className="w-3 h-3 text-[#8590ea] shrink-0" />
                  <span>싱크</span>
                  <span
                    className={cn(
                      'min-w-12 text-center font-mono tabular-nums px-1.5 py-0.5 rounded bg-white/4 border border-white/6 transition-colors duration-200',
                      effectiveOffsetSec !== 0
                        ? 'text-[#a5aef3] border-[#5e6ad2]/30 bg-[#5e6ad2]/10'
                        : 'text-neutral-400',
                    )}
                  >
                    {formattedOffset}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleAdjustSync(-0.5)}
                    className="px-2 py-1 rounded-md text-[11px] font-mono tabular-nums border border-white/8 bg-white/3 hover:bg-white/8 text-neutral-300 hover:text-white transition-colors cursor-pointer"
                  >
                    -0.5s
                  </button>

                  <div className="relative inline-flex">
                    <button
                      type="button"
                      onClick={() => handleAdjustSync(0.5)}
                      className={cn(
                        'px-2 py-1 rounded-md text-[11px] font-mono tabular-nums border transition-all duration-200 cursor-pointer',
                        syncCursorPhase === 'pressing'
                          ? 'scale-95 bg-[#5e6ad2]/30 border-[#5e6ad2]/60 text-white ring-2 ring-[#5e6ad2]/35'
                          : syncCursorPhase === 'moving'
                            ? 'bg-white/10 border-white/20 text-white'
                            : 'border-white/8 bg-white/3 hover:bg-white/8 text-neutral-300 hover:text-white',
                      )}
                    >
                      +0.5s
                    </button>

                    <PointerCursor
                      phase={syncCursorPhase}
                      positionClassName="-bottom-2.5 -right-1.5"
                    />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Subtle Linear Timeline Progress Bar */}
      <div className="h-0.5 w-full bg-white/4 overflow-hidden">
        <div
          className={cn(
            'h-full w-full origin-left transition-colors duration-200',
            isAutoLoopPaused ? 'bg-neutral-600/50' : 'bg-[#5e6ad2]/80',
          )}
          style={{ transform: `scaleX(${progressRatio})` }}
        />
      </div>
    </div>
  );
};
