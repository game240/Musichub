import React from 'react';
import { RotateCcw, Sparkles, Volume2 } from 'lucide-react';
import { Slider } from '../../../atoms/Slider';
import { dbToPercent, formatDbLabel } from './timeFormat';

export interface VolumeControlsProps {
  gainDb: number;
  normalize: boolean;
  fadeInMs: number;
  fadeOutMs: number;
  maxFadeInMs: number;
  maxFadeOutMs: number;
  disabled?: boolean;
  onGainChange: (gainDb: number) => void;
  onNormalizeChange: (normalize: boolean) => void;
  onFadeInChange: (fadeInMs: number) => void;
  onFadeOutChange: (fadeOutMs: number) => void;
}

export const VolumeControls: React.FC<VolumeControlsProps> = ({
  gainDb,
  normalize,
  fadeInMs,
  fadeOutMs,
  maxFadeInMs,
  maxFadeOutMs,
  disabled = false,
  onGainChange,
  onNormalizeChange,
  onFadeInChange,
  onFadeOutChange,
}) => {
  const effectiveMaxFadeIn = Math.min(5000, Math.max(0, Math.floor(maxFadeInMs / 100) * 100));
  const effectiveMaxFadeOut = Math.min(5000, Math.max(0, Math.floor(maxFadeOutMs / 100) * 100));

  return (
    <div className="rounded-xl bg-white/[0.02] border border-white/[0.08] p-4 space-y-4">
      {/* Gain & Loudness Normalization */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#8590ea]" />
            <span className="text-xs font-semibold text-neutral-200">음량 조절</span>
            <span className="text-xs font-mono text-[#a5aeff] bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 px-2 py-0.5 rounded-md">
              {formatDbLabel(gainDb)} ({dbToPercent(gainDb)}%)
            </span>
          </div>

          <div className="flex items-center gap-2">
            {Math.abs(gainDb) > 0.05 ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onGainChange(0)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-neutral-400 hover:text-white rounded-md hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>0 dB</span>
              </button>
            ) : null}

            <button
              type="button"
              disabled={disabled}
              onClick={() => onNormalizeChange(!normalize)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                normalize
                  ? 'bg-[#5e6ad2]/20 border-[#5e6ad2]/50 text-[#a5aeff]'
                  : 'bg-white/[0.04] border-white/[0.08] text-neutral-300 hover:text-white hover:bg-white/[0.08]'
              }`}
              title="EBU R128 기준으로 음량을 균일하게 보정하고 클리핑을 방지합니다"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>음량 평준화</span>
            </button>
          </div>
        </div>

        <div className="relative pt-0.5">
          {/* Exact 0 dB tick mark aligned with native range thumb center (20 / 32 = 0.625) */}
          <span
            aria-hidden="true"
            style={{ left: 'calc(8px + (100% - 16px) * 0.625)' }}
            className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-0.5 h-2.5 rounded-full bg-white/30"
          />
          <Slider
            min={-20}
            max={12}
            step={0.5}
            value={gainDb}
            disabled={disabled}
            expandOnHover={false}
            onChange={onGainChange}
          />
        </div>

        <div className="relative h-4 text-[10px] text-neutral-500 font-mono select-none">
          <span className="absolute left-0 top-0">-20 dB</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onGainChange(0)}
            style={{ left: 'calc(8px + (100% - 16px) * 0.625)' }}
            className="absolute top-0 -translate-x-1/2 hover:text-neutral-300 transition-colors cursor-pointer"
          >
            0 dB (원본)
          </button>
          <span className="absolute right-0 top-0">+12 dB (클리핑 방지)</span>
        </div>
      </div>

      {/* Fade In / Fade Out */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-white/[0.06]">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-neutral-300 font-medium">페이드 인</span>
            <span className="text-neutral-400 font-mono">{(fadeInMs / 1000).toFixed(1)}초</span>
          </div>
          <Slider
            min={0}
            max={effectiveMaxFadeIn}
            step={100}
            value={Math.min(fadeInMs, effectiveMaxFadeIn)}
            disabled={disabled || effectiveMaxFadeIn === 0}
            expandOnHover={false}
            onChange={onFadeInChange}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-neutral-300 font-medium">페이드 아웃</span>
            <span className="text-neutral-400 font-mono">{(fadeOutMs / 1000).toFixed(1)}초</span>
          </div>
          <Slider
            min={0}
            max={effectiveMaxFadeOut}
            step={100}
            value={Math.min(fadeOutMs, effectiveMaxFadeOut)}
            disabled={disabled || effectiveMaxFadeOut === 0}
            expandOnHover={false}
            onChange={onFadeOutChange}
          />
        </div>
      </div>
    </div>
  );
};
