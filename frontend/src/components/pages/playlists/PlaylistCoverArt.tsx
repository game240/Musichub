import React from 'react';
import { Music } from 'lucide-react';
import { cn } from '../../../utils/cn';

export interface PlaylistCoverArtProps {
  seed?: number | string;
  artworkUrls?: string[];
  alt: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES = {
  xs: 'w-10 h-10 rounded-lg',
  sm: 'w-12 h-12 rounded-lg',
  md: 'w-full aspect-square rounded-lg',
  lg: 'w-32 h-32 sm:w-40 sm:h-40 rounded-2xl',
};

const ICON_CLASSES = {
  xs: 'w-4 h-4',
  sm: 'w-5 h-5',
  md: 'w-7 h-7',
  lg: 'w-12 h-12',
};

export const PlaylistCoverArt: React.FC<PlaylistCoverArtProps> = ({
  alt,
  size = 'md',
  className,
}) => {
  return (
    <div
      role="img"
      aria-label={`${alt} 플레이리스트 썸네일`}
      className={cn(
        'relative overflow-hidden border border-white/[0.08] bg-white/[0.04] text-neutral-400 shrink-0 select-none flex items-center justify-center',
        SIZE_CLASSES[size],
        className,
      )}
    >
      <Music className={ICON_CLASSES[size]} />
    </div>
  );
};
