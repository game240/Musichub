import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ListMusic,
  Play,
  Heart,
  Moon,
  Headphones,
  Plus,
  Coffee,
  Flame,
  CloudRain,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Tooltip } from '../../../atoms/Tooltip';
import { toast } from '../../../../stores/toastStore';
import { cn } from '../../../../utils/cn';

export interface HomePlaylistsPlaceholderProps {
  className?: string;
}

interface MockPlaylist {
  id: string;
  title: string;
  trackCount: number;
  gradient: string;
  icon: React.ReactNode;
}

const MOCK_PLAYLISTS: MockPlaylist[] = [
  {
    id: 'favorites',
    title: '즐겨찾는 트랙',
    trackCount: 14,
    gradient: 'from-purple-900/50 via-violet-800/40 to-indigo-900/50 border-purple-500/30',
    icon: <Heart className="w-4 h-4 text-pink-400 fill-pink-400/40" />,
  },
  {
    id: 'night-drive',
    title: '새벽 드라이브 믹스',
    trackCount: 22,
    gradient: 'from-blue-900/50 via-indigo-900/40 to-slate-900/50 border-blue-500/30',
    icon: <Moon className="w-4 h-4 text-cyan-400" />,
  },
  {
    id: 'deep-focus',
    title: '집중을 위한 연주곡',
    trackCount: 18,
    gradient: 'from-emerald-900/50 via-teal-900/40 to-zinc-900/50 border-emerald-500/30',
    icon: <Headphones className="w-4 h-4 text-emerald-400" />,
  },
  {
    id: 'cafe-acoustic',
    title: '카페 어쿠스틱',
    trackCount: 12,
    gradient: 'from-amber-900/50 via-orange-900/40 to-stone-900/50 border-amber-500/30',
    icon: <Coffee className="w-4 h-4 text-amber-400" />,
  },
  {
    id: 'workout-energy',
    title: '운동 에너지 믹스',
    trackCount: 28,
    gradient: 'from-rose-900/50 via-red-900/40 to-neutral-900/50 border-rose-500/30',
    icon: <Flame className="w-4 h-4 text-rose-400" />,
  },
  {
    id: 'rainy-jazz',
    title: '비 오는 날의 재즈',
    trackCount: 16,
    gradient: 'from-slate-900/60 via-zinc-800/40 to-gray-900/60 border-slate-500/30',
    icon: <CloudRain className="w-4 h-4 text-blue-300" />,
  },
];

export const HomePlaylistsPlaceholder: React.FC<HomePlaylistsPlaceholderProps> = ({
  className = '',
}) => {
  const carouselRef = useRef<HTMLDivElement>(null);
  const [scrollMeta, setScrollMeta] = useState({
    canPrev: false,
    canNext: true,
  });

  const updateScrollMeta = useCallback(() => {
    const el = carouselRef.current;
    if (!el) return;

    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const canPrev = el.scrollLeft > 4;
    const canNext = maxScroll > 4 && el.scrollLeft < maxScroll - 4;

    setScrollMeta((prev) =>
      prev.canPrev === canPrev && prev.canNext === canNext ? prev : { canPrev, canNext },
    );
  }, []);

  useEffect(() => {
    const el = carouselRef.current;
    if (!el) return;

    updateScrollMeta();

    const observer = new ResizeObserver(updateScrollMeta);
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateScrollMeta]);

  const handleScrollBy = (direction: 'prev' | 'next') => {
    const el = carouselRef.current;
    if (!el) return;
    const step = Math.max(180, Math.round(el.clientWidth * 0.7));
    el.scrollBy({
      left: direction === 'prev' ? -step : step,
      behavior: 'smooth',
    });
  };

  const handlePlaylistClick = (playlist: MockPlaylist) => {
    toast.info(`'${playlist.title}' 플레이리스트 기능은 곧 지원될 예정입니다.`);
  };

  const handleCreatePlaylist = () => {
    toast.info('플레이리스트 생성 기능은 곧 준비됩니다!');
  };

  return (
    <div
      className={cn(
        'rounded-2xl bg-[#0f1012] border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between',
        'min-h-[220px] sm:min-h-[250px]',
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1 rounded-lg bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 text-[#5e6ad2] shrink-0">
            <ListMusic className="w-4 h-4" />
          </div>
          <h2 className="text-sm sm:text-base font-bold text-neutral-100 truncate">
            내 플레이리스트
          </h2>
        </div>

        <Tooltip content="새 플레이리스트 추가" side="top">
          <button
            type="button"
            onClick={handleCreatePlaylist}
            className="p-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] text-neutral-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
            aria-label="새 플레이리스트 추가"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
      </div>

      {/* Horizontal Swipable Album Card Carousel */}
      <div className="relative flex-1 flex items-center my-1">
        <div
          ref={carouselRef}
          onScroll={updateScrollMeta}
          className="flex gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden snap-x items-stretch w-full"
        >
          {/* Playlist Cards */}
          {MOCK_PLAYLISTS.map((playlist) => (
            <button
              key={playlist.id}
              type="button"
              onClick={() => handlePlaylistClick(playlist)}
              className="w-[114px] sm:w-[132px] shrink-0 snap-start rounded-xl border border-white/[0.04] hover:border-white/[0.12] bg-white/[0.02] hover:bg-white/[0.06] p-2.5 flex flex-col justify-between text-left cursor-pointer group transition-all select-none"
            >
              {/* Artwork Square Thumbnail */}
              <div
                className={cn(
                  'w-full aspect-square rounded-lg flex items-center justify-center border relative overflow-hidden bg-gradient-to-br mb-2',
                  playlist.gradient,
                )}
              >
                {playlist.icon}

                {/* Hover Play Overlay */}
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <div className="w-8 h-8 rounded-full bg-[#5e6ad2] text-white flex items-center justify-center shadow-lg">
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  </div>
                </div>
              </div>

              {/* Title & Count */}
              <div className="w-full min-w-0">
                <div className="text-xs font-semibold text-neutral-200 group-hover:text-white truncate">
                  {playlist.title}
                </div>
                <div className="text-[11px] text-neutral-400 truncate mt-0.5">
                  {playlist.trackCount}곡
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Subtle edge fade to hint horizontal overflow */}
        {scrollMeta.canNext && (
          <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#0f1012] to-transparent" />
        )}
      </div>

      {/* Bottom Footer: Step Controls */}
      <div className="pt-2 border-t border-white/[0.04] flex items-center justify-end gap-1">
        <button
          type="button"
          onClick={() => handleScrollBy('prev')}
          disabled={!scrollMeta.canPrev}
          aria-label="이전 플레이리스트 보기"
          className={cn(
            'p-1 rounded-md border border-white/[0.08] transition-colors',
            scrollMeta.canPrev
              ? 'bg-white/[0.04] text-neutral-300 hover:text-white hover:bg-white/[0.08] cursor-pointer'
              : 'bg-transparent text-neutral-600 border-white/[0.04] cursor-default',
          )}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleScrollBy('next')}
          disabled={!scrollMeta.canNext}
          aria-label="다음 플레이리스트 보기"
          className={cn(
            'p-1 rounded-md border border-white/[0.08] transition-colors',
            scrollMeta.canNext
              ? 'bg-white/[0.04] text-neutral-300 hover:text-white hover:bg-white/[0.08] cursor-pointer'
              : 'bg-transparent text-neutral-600 border-white/[0.04] cursor-default',
          )}
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
