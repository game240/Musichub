import React, { useEffect, useState } from 'react';
import { Music2 } from 'lucide-react';
import { getCachedOrFetchArtworkUrl } from '../../stores/player/mediaCache';
import { cn } from '../../utils/cn';

export interface TrackArtworkProps {
  trackId: number;
  hasArtwork: boolean;
  artworkUrl?: string | null;
  title: string | null;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export const TrackArtwork: React.FC<TrackArtworkProps> = ({
  trackId,
  hasArtwork,
  artworkUrl: propArtworkUrl,
  title,
  className = '',
  size = 'md',
}) => {
  const [fetchedArtwork, setFetchedArtwork] = useState<{
    trackId: number;
    url: string | null;
  } | null>(null);
  const [artworkErrorTrackId, setArtworkErrorTrackId] = useState<number | null>(null);

  const fetchedArtworkUrl = fetchedArtwork?.trackId === trackId ? fetchedArtwork.url : null;
  const finalArtworkUrl = propArtworkUrl ?? fetchedArtworkUrl;
  const isError = !propArtworkUrl && artworkErrorTrackId === trackId;

  useEffect(() => {
    // List responses omit the signed URL. Fetch it after the row can render.
    if (propArtworkUrl !== undefined && propArtworkUrl !== null) {
      return;
    }

    let isMounted = true;

    if (hasArtwork && !propArtworkUrl) {
      getCachedOrFetchArtworkUrl(trackId)
        .then((url) => {
          if (isMounted) {
            setFetchedArtwork({ trackId, url });
          }
        })
        .catch(() => {
          if (isMounted) {
            setArtworkErrorTrackId(trackId);
          }
        });
    }

    return () => {
      isMounted = false;
    };
  }, [trackId, hasArtwork, propArtworkUrl]);

  const sizeClasses = {
    sm: 'w-8 h-8 rounded-md',
    md: 'w-10 h-10 rounded-lg',
    lg: 'w-14 h-14 rounded-xl',
  };

  const iconSizes = {
    sm: 'w-4 h-4',
    md: 'w-5 h-5',
    lg: 'w-7 h-7',
  };

  if (!hasArtwork || isError || !finalArtworkUrl) {
    return (
      <div
        className={cn(
          'bg-white/[0.04] flex items-center justify-center text-neutral-500 shrink-0 border border-white/[0.08]',
          sizeClasses[size],
          className,
        )}
      >
        <Music2 className={iconSizes[size]} />
      </div>
    );
  }

  return (
    <img
      src={finalArtworkUrl}
      alt={title || '앨범 커버'}
      loading="lazy"
      onError={() => {
        setArtworkErrorTrackId(trackId);
      }}
      className={cn(
        'object-cover shrink-0 border border-white/[0.08] shadow-md',
        sizeClasses[size],
        className,
      )}
    />
  );
};
