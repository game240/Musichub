import React, { useState, useEffect, useCallback } from 'react';
import {
  ListMusic,
  Download,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import { usePlayerStore } from '../../../stores/playerStore';
import { TrackArtwork } from '../../molecules/TrackArtwork';
import { PlayerControls } from './PlayerControls';
import { PlayerSeekBar } from './PlayerSeekBar';
import { VolumeSlider } from '../../molecules/VolumeSlider';
import { PlayerQueueDrawer } from './queue/PlayerQueueDrawer';
import { PlayerLyricsOverlay } from './lyrics/PlayerLyricsOverlay';
import { Tooltip } from '../../atoms/Tooltip';
import { Spinner } from '../../atoms/Spinner';
import { musicApi } from '../../../api/musicApi';
import { triggerBrowserDownload } from '../../../utils/downloadFile';

type ActiveDrawer = 'none' | 'queue' | 'lyrics';

export const GlobalPlayer: React.FC = () => {
  const {
    currentTrack,
    queue,
    shuffledQueue,
    queueIndex,
    isPlaying,
    isLoading,
    currentTime,
    duration,
    volume,
    isMuted,
    repeatMode,
    isShuffle,
    playTrack,
    togglePlay,
    seekTo,
    setVolume,
    toggleMute,
    toggleRepeat,
    toggleShuffle,
    playNext,
    playPrev,
    removeFromQueue,
    clearQueue,
    reorderQueue,
    updateTrackInfo,
  } = usePlayerStore();

  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('none');
  const [isDownloadingCurrent, setIsDownloadingCurrent] = useState(false);

  const isQueueOpen = activeDrawer === 'queue';
  const isLyricsOpen = activeDrawer === 'lyrics';

  // Sync activeDrawer with browser history state (supports mobile hardware/browser back gesture)
  useEffect(() => {
    const existingDrawer = window.history.state?.musichubDrawer;
    if (existingDrawer === 'queue' || existingDrawer === 'lyrics') {
      const cleanState = { ...window.history.state };
      delete cleanState.musichubDrawer;
      window.history.replaceState(cleanState, '');
    }

    const handlePopState = (event: PopStateEvent) => {
      const drawerState = event.state?.musichubDrawer;
      if (drawerState === 'queue' || drawerState === 'lyrics') {
        setActiveDrawer(drawerState);
      } else {
        setActiveDrawer('none');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      const currentDrawer = window.history.state?.musichubDrawer;
      if (currentDrawer === 'queue' || currentDrawer === 'lyrics') {
        window.history.back();
      }
    };
  }, []);

  const openDrawer = useCallback(
    (target: Exclude<ActiveDrawer, 'none'>) => {
      if (activeDrawer === target) {
        return;
      }
      if (activeDrawer === 'none') {
        window.history.pushState({ ...window.history.state, musichubDrawer: target }, '');
      } else {
        window.history.replaceState({ ...window.history.state, musichubDrawer: target }, '');
      }
      setActiveDrawer(target);
    },
    [activeDrawer],
  );

  const closeDrawer = useCallback(() => {
    if (activeDrawer !== 'none') {
      setActiveDrawer('none');
      const currentDrawer = window.history.state?.musichubDrawer;
      if (currentDrawer === 'queue' || currentDrawer === 'lyrics') {
        window.history.back();
      }
    }
  }, [activeDrawer]);

  const toggleDrawer = useCallback(
    (target: Exclude<ActiveDrawer, 'none'>) => {
      if (activeDrawer === target) {
        closeDrawer();
      } else {
        openDrawer(target);
      }
    },
    [activeDrawer, openDrawer, closeDrawer],
  );

  const handleDownloadCurrent = async () => {
    if (!currentTrack || isDownloadingCurrent) return;
    try {
      setIsDownloadingCurrent(true);
      const { downloadUrl, fileName } = await musicApi.getDownloadUrl(currentTrack.id);
      triggerBrowserDownload(downloadUrl, fileName);
    } catch (err) {
      console.error('Failed to download current track:', err);
    } finally {
      setIsDownloadingCurrent(false);
    }
  };

  if (!currentTrack) {
    return null;
  }

  return (
    <>
      {/* Mobile Player Dock (< md) */}
      <div className="flex md:hidden flex-col w-full h-16 safe-area-bottom bg-[#08090a]/95 border-t border-white/[0.08] backdrop-blur-2xl shadow-2xl relative select-none">
        {/* Top Slim Scrub Track */}
        <div
          role="slider"
          tabIndex={0}
          aria-label="재생 진행률"
          aria-valuemin={0}
          aria-valuemax={duration || 100}
          aria-valuenow={currentTime}
          className="w-full h-1 bg-white/[0.08] relative cursor-pointer"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width > 0 && duration > 0) {
              const clickX = e.clientX - rect.left;
              const ratio = Math.max(0, Math.min(1, clickX / rect.width));
              seekTo(ratio * duration);
            }
          }}
        >
          <div
            className="h-full bg-[#5e6ad2]"
            style={{
              width: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%`,
            }}
          />
        </div>

        {/* Mobile Main Row */}
        <div className="flex-1 flex items-center justify-between px-3.5 gap-2">
          {/* Metadata (Click to toggle Lyrics & Track Info) */}
          <button
            type="button"
            onClick={() => toggleDrawer('lyrics')}
            aria-expanded={isLyricsOpen}
            aria-label={isLyricsOpen ? '가사 화면 닫기' : '가사 및 곡 정보 열기'}
            className={`flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-lg px-1.5 py-1 -ml-1.5 transition-colors cursor-pointer ${
              isLyricsOpen ? 'bg-[#5e6ad2]/15' : 'active:bg-white/[0.06]'
            }`}
          >
            <TrackArtwork
              trackId={currentTrack.id}
              hasArtwork={currentTrack.hasArtwork}
              artworkUrl={currentTrack.artworkUrl}
              title={currentTrack.title}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <p
                className={`text-xs font-semibold truncate ${
                  isLyricsOpen ? 'text-[#a5aef3]' : 'text-neutral-100'
                }`}
              >
                {currentTrack.title || currentTrack.fileName}
              </p>
              <p className="text-[10px] text-neutral-400 truncate">
                {currentTrack.artist || '알 수 없는 아티스트'}
              </p>
            </div>
          </button>

          {/* Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={playPrev}
              aria-label="이전 곡"
              className="p-1.5 text-neutral-400 hover:text-white active:scale-95 transition-all cursor-pointer"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              disabled={isLoading}
              aria-label={isPlaying ? '일시정지' : '재생'}
              className="p-2 bg-white text-black rounded-full active:scale-90 shadow-md transition-transform cursor-pointer disabled:opacity-50 mx-0.5"
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={playNext}
              aria-label="다음 곡"
              className="p-1.5 text-neutral-400 hover:text-white active:scale-95 transition-all cursor-pointer"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => toggleDrawer('queue')}
              aria-label="재생목록 열기"
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ml-0.5 ${
                isQueueOpen
                  ? 'text-[#8590ea] bg-[#5e6ad2]/20 border-[#5e6ad2]/30'
                  : 'border-transparent text-neutral-400 hover:text-white'
              }`}
            >
              <ListMusic className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Player Dock (>= md) */}
      <div className="hidden md:flex w-full h-20 bg-[#08090a]/90 border-t border-white/[0.08] backdrop-blur-2xl px-6 items-center justify-between shadow-2xl">
        {/* Left: Now Playing Metadata (Click to toggle Lyrics & Track Info) */}
        <div className="flex items-center w-1/4 min-w-[200px]">
          <Tooltip content={isLyricsOpen ? '가사 닫기' : '가사 및 곡 정보 보기'} side="top">
            <button
              type="button"
              onClick={() => toggleDrawer('lyrics')}
              aria-expanded={isLyricsOpen}
              aria-label={isLyricsOpen ? '가사 화면 닫기' : '가사 및 곡 정보 열기'}
              className={`group flex items-center gap-3 max-w-full rounded-xl px-2 py-1.5 -ml-2 text-left border transition-colors duration-150 cursor-pointer ${
                isLyricsOpen
                  ? 'bg-[#5e6ad2]/15 border-[#5e6ad2]/30'
                  : 'border-transparent hover:bg-white/[0.05]'
              }`}
            >
              <div className="relative shrink-0">
                <TrackArtwork
                  trackId={currentTrack.id}
                  hasArtwork={currentTrack.hasArtwork}
                  artworkUrl={currentTrack.artworkUrl}
                  title={currentTrack.title}
                  size="md"
                />
                <span
                  aria-hidden="true"
                  className={`absolute inset-0 rounded-lg bg-black/55 flex items-center justify-center transition-opacity duration-150 ${
                    isLyricsOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  {isLyricsOpen ? (
                    <ChevronDown className="w-4 h-4 text-[#8590ea]" />
                  ) : (
                    <ChevronUp className="w-4 h-4 text-white" />
                  )}
                </span>
              </div>
              <div className="min-w-0 pr-1">
                <p
                  className={`text-sm font-semibold truncate transition-colors ${
                    isLyricsOpen ? 'text-[#a5aef3]' : 'text-neutral-100 group-hover:text-white'
                  }`}
                >
                  {currentTrack.title || currentTrack.fileName}
                </p>
                <p className="text-xs text-neutral-400 truncate">
                  {currentTrack.artist || '알 수 없는 아티스트'}
                </p>
              </div>
            </button>
          </Tooltip>
        </div>

        {/* Center: Controls & Seek bar */}
        <div className="flex flex-col items-center gap-1 w-2/4 max-w-xl">
          <PlayerControls
            isPlaying={isPlaying}
            isLoading={isLoading}
            isShuffle={isShuffle}
            repeatMode={repeatMode}
            onTogglePlay={togglePlay}
            onPlayNext={playNext}
            onPlayPrev={playPrev}
            onToggleShuffle={toggleShuffle}
            onToggleRepeat={toggleRepeat}
          />
          <PlayerSeekBar currentTime={currentTime} duration={duration} onSeek={seekTo} />
        </div>

        {/* Right: Volume & Queue Toggle */}
        <div className="flex items-center justify-end gap-3 w-1/4 min-w-[200px]">
          <VolumeSlider
            volume={volume}
            isMuted={isMuted}
            onVolumeChange={setVolume}
            onToggleMute={toggleMute}
          />

          <Tooltip content="현재 곡 다운로드" side="top">
            <button
              type="button"
              onClick={handleDownloadCurrent}
              disabled={isDownloadingCurrent}
              className="p-2 text-neutral-400 hover:text-white rounded-lg border border-transparent hover:bg-white/[0.05] transition-colors cursor-pointer disabled:opacity-50"
            >
              {isDownloadingCurrent ? (
                <Spinner size="sm" className="w-5 h-5 text-[#8590ea]" />
              ) : (
                <Download className="w-5 h-5" />
              )}
            </button>
          </Tooltip>

          <Tooltip content="재생목록" side="top">
            <button
              type="button"
              onClick={() => toggleDrawer('queue')}
              className={`p-2 rounded-lg border transition-colors duration-150 cursor-pointer ${
                isQueueOpen
                  ? 'text-[#8590ea] bg-[#5e6ad2]/15 border-[#5e6ad2]/30'
                  : 'border-transparent text-neutral-400 hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              <ListMusic className="w-5 h-5" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Lyrics & Now Playing Overlay */}
      <PlayerLyricsOverlay
        isOpen={isLyricsOpen}
        onClose={closeDrawer}
        onOpenQueue={() => openDrawer('queue')}
        track={currentTrack}
        currentTime={currentTime}
        onSeek={seekTo}
        onTrackUpdated={updateTrackInfo}
      />

      {/* Queue Drawer */}
      <PlayerQueueDrawer
        isOpen={isQueueOpen}
        onClose={closeDrawer}
        queue={isShuffle && shuffledQueue.length > 0 ? shuffledQueue : queue}
        isShuffle={isShuffle}
        currentTrackId={currentTrack.id}
        queueIndex={queueIndex}
        onPlayTrack={(track, index) => {
          playTrack(track, { targetIndex: index, preserveShuffle: true });
        }}
        onRemoveTrack={removeFromQueue}
        onClearQueue={clearQueue}
        onToggleShuffle={toggleShuffle}
        onReorderTrack={reorderQueue}
        volume={volume}
        isMuted={isMuted}
        onVolumeChange={setVolume}
        onToggleMute={toggleMute}
      />
    </>
  );
};
