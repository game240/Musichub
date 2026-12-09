import React, { useState } from 'react';
import { MousePointerClick } from 'lucide-react';
import { WaveformTrimmer } from '../../../organisms/audio-editor/WaveformTrimmer';
import { VolumeControls } from '../../../organisms/audio-editor/VolumeControls';
import { EditorTransportBar } from '../../../organisms/audio-editor/EditorTransportBar';
import { useAudioPreview } from '../../../organisms/audio-editor/useAudioPreview';
import { SAMPLE_EDITOR_TRACKS, type SampleEditorTrack } from '../data/sampleEditorTracks';

interface RealAudioEditorPanelProps {
  track: SampleEditorTrack;
}

const RealAudioEditorPanel: React.FC<RealAudioEditorPanelProps> = ({ track }) => {
  const durationMs = track.durationMs;
  const [startMs, setStartMs] = useState(0);
  const [endMs, setEndMs] = useState(durationMs);
  const [gainDb, setGainDb] = useState(0);
  const [fadeInMs, setFadeInMs] = useState(0);
  const [fadeOutMs, setFadeOutMs] = useState(0);

  const preview = useAudioPreview({
    previewUrl: track.audioUrl,
    startMs,
    endMs,
    gainDb,
    fadeInMs,
    fadeOutMs,
    baseVolume: 1,
  });

  const selectionDurationMs = Math.max(0, endMs - startMs);
  const isTrimmed = durationMs > 0 && (startMs > 20 || endMs < durationMs - 50);
  const isAudioAdjusted = Math.abs(gainDb) > 0.05 || fadeInMs > 0 || fadeOutMs > 0;
  const hasAnyChange = isTrimmed || isAudioAdjusted;

  const handleRangeChange = (nextStart: number, nextEnd: number) => {
    setStartMs(nextStart);
    setEndMs(nextEnd);
    const nextDuration = Math.max(0, nextEnd - nextStart);
    if (fadeInMs + fadeOutMs > nextDuration) {
      const clampedIn = Math.min(fadeInMs, nextDuration);
      const clampedOut = Math.min(fadeOutMs, Math.max(0, nextDuration - clampedIn));
      setFadeInMs(clampedIn);
      setFadeOutMs(clampedOut);
    }
  };

  const handleFadeInChange = (nextFadeIn: number) => {
    const maxAllowed = Math.max(0, selectionDurationMs - fadeOutMs);
    setFadeInMs(Math.min(nextFadeIn, maxAllowed));
  };

  const handleFadeOutChange = (nextFadeOut: number) => {
    const maxAllowed = Math.max(0, selectionDurationMs - fadeInMs);
    setFadeOutMs(Math.min(nextFadeOut, maxAllowed));
  };

  const handleResetAll = () => {
    setStartMs(0);
    setEndMs(durationMs);
    setGainDb(0);
    setFadeInMs(0);
    setFadeOutMs(0);
    preview.seekToMs(0);
  };

  return (
    <div className="p-4 sm:p-5 space-y-4">
      <WaveformTrimmer
        peaks={track.peaks}
        durationMs={durationMs}
        startMs={startMs}
        endMs={endMs}
        currentMs={preview.currentMs}
        fadeInMs={fadeInMs}
        fadeOutMs={fadeOutMs}
        onRangeChange={handleRangeChange}
        onSeekMs={preview.seekToMs}
      />

      {/* Preview Transport Bar */}
      <EditorTransportBar
        isPlaying={preview.isPlaying}
        isLooping={preview.isLooping}
        selectionDurationMs={selectionDurationMs}
        durationMs={durationMs}
        showReset={hasAnyChange}
        resetLabel="초기화"
        resetTitle="편집 내용 초기화"
        onTogglePlay={() => void preview.togglePlay()}
        onToggleLoop={preview.toggleLoop}
        onReset={handleResetAll}
      />

      {preview.previewError ? (
        <p className="text-[11px] text-amber-400 px-1">{preview.previewError}</p>
      ) : null}

      <VolumeControls
        gainDb={gainDb}
        fadeInMs={fadeInMs}
        fadeOutMs={fadeOutMs}
        maxFadeInMs={Math.max(0, selectionDurationMs - fadeOutMs)}
        maxFadeOutMs={Math.max(0, selectionDurationMs - fadeInMs)}
        onGainChange={setGainDb}
        onFadeInChange={handleFadeInChange}
        onFadeOutChange={handleFadeOutChange}
      />
    </div>
  );
};

export const AudioEditorMockup: React.FC = () => {
  const [selectedTrackId, setSelectedTrackId] = useState<string>(SAMPLE_EDITOR_TRACKS[0].id);

  const activeTrack =
    SAMPLE_EDITOR_TRACKS.find((track) => track.id === selectedTrackId) ?? SAMPLE_EDITOR_TRACKS[0];

  return (
    <div className="w-full rounded-2xl border border-white/[0.08] bg-[#0f1011]/95 backdrop-blur-xl shadow-2xl shadow-black/80 overflow-hidden text-neutral-200">
      {/* Window Header */}
      <div className="h-10 px-4 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2 text-xs text-neutral-400">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex gap-1.5 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-neutral-700/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-neutral-700/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-neutral-700/80" />
          </div>
          <span className="ml-1.5 font-mono text-[11px] text-neutral-300 truncate">
            오디오 편집기
            <span className="hidden sm:inline text-neutral-600"> • </span>
            <span className="hidden sm:inline text-neutral-400">
              {activeTrack.title} - {activeTrack.artist}
            </span>
          </span>
        </div>
      </div>

      {/* Interactive Sample Track Selector */}
      <div className="px-4 py-3 border-b border-white/[0.06] bg-white/[0.015] flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-neutral-400 flex items-center gap-1.5">
          <MousePointerClick className="w-3.5 h-3.5 text-[#8590ed] shrink-0" />
          <span>체험할 음원 선택</span>
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          {SAMPLE_EDITOR_TRACKS.map((track) => {
            const isSelected = track.id === activeTrack.id;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => setSelectedTrackId(track.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer border ${
                  isSelected
                    ? 'bg-[#5e6ad2]/20 border-[#5e6ad2]/40 text-white'
                    : 'bg-white/[0.03] border-white/[0.08] text-neutral-400 hover:text-neutral-200 hover:bg-white/[0.06]'
                }`}
              >
                {track.title}
              </button>
            );
          })}
        </div>
      </div>

      {/* Real Interactive Audio Editor */}
      <RealAudioEditorPanel key={activeTrack.id} track={activeTrack} />
    </div>
  );
};
