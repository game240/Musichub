import React, { useEffect, useState } from 'react';
import { Disc3, ArrowRight, Music2, Music } from 'lucide-react';
import { cn } from '../../../../utils/cn';
import { formatBytes } from '../../../../utils/formatBytes';
import { getCachedOrFetchArtworkUrl } from '../../../../stores/player/mediaCache';

export interface VinylCollectionCardProps {
  trackCount: number;
  storageBytes?: number;
  recentArtworkTrackIds?: number[];
  onNavigateLibrary: () => void;
  className?: string;
}

export const VinylCollectionCard: React.FC<VinylCollectionCardProps> = ({
  trackCount,
  storageBytes = 0,
  recentArtworkTrackIds = [],
  onNavigateLibrary,
  className = '',
}) => {
  const artworkTrackIds = recentArtworkTrackIds.slice(0, 3);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onNavigateLibrary}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onNavigateLibrary();
        }
      }}
      className={cn(
        'group relative overflow-hidden rounded-2xl bg-[#0f1012] border border-white/[0.08]',
        'hover:border-white/[0.18] hover:shadow-2xl transition-all duration-300',
        'p-5 sm:p-6 flex flex-col justify-between cursor-pointer select-none',
        'min-h-[220px] sm:min-h-[250px]',
        className,
      )}
    >
      {/* Top Header Section */}
      <div className="relative z-10 flex items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/[0.08] text-[11px] font-semibold text-[#5e6ad2] mb-2 tracking-wide uppercase">
            <Music className="w-3 h-3" />
            <span>My Collection</span>
          </div>
          <h3 className="text-base sm:text-lg font-bold text-white group-hover:text-[#828cf8] transition-colors">
            전체 음원 보관함
          </h3>
          <p className="text-xs text-neutral-400 mt-0.5">
            총 <span className="text-neutral-200 font-semibold">{trackCount}곡</span> 소장 중
            {storageBytes > 0 && ` (${formatBytes(storageBytes)})`}
          </p>
        </div>

        {/* Arrow Badge Indicator */}
        <div className="w-8 h-8 rounded-full bg-white/[0.05] border border-white/[0.08] group-hover:bg-[#5e6ad2] group-hover:text-white group-hover:border-transparent flex items-center justify-center text-neutral-400 transition-all duration-300 group-hover:translate-x-0.5 shrink-0">
          <ArrowRight className="w-4 h-4" />
        </div>
      </div>

      {/* Center Interactive Vinyl & Overlapping Artworks Graphic */}
      <div className="relative z-10 my-4 h-24 sm:h-28 flex items-center justify-center">
        {/* Physical Black Vinyl Record (slides out on hover) */}
        <div className="absolute right-6 sm:right-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-[#0a0a0b] border border-neutral-700 shadow-2xl flex items-center justify-center transform transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-6 sm:group-hover:translate-x-8 group-hover:rotate-45">
          {/* Concentric Vinyl Grooves */}
          <div className="w-[84%] h-[84%] rounded-full border border-neutral-800/80 flex items-center justify-center">
            <div className="w-[72%] h-[72%] rounded-full border border-neutral-800 flex items-center justify-center">
              <div className="w-[60%] h-[60%] rounded-full border border-neutral-800/60 flex items-center justify-center">
                {/* Center Center Label */}
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gradient-to-tr from-[#5e6ad2] to-[#828cf8] border border-white/20 flex items-center justify-center shadow-inner">
                  {/* Spindle hole */}
                  <div className="w-2.5 h-2.5 rounded-full bg-[#0a0a0b] border border-neutral-700" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Stack of Tilted Album Artworks in Front */}
        <div className="relative z-20 flex items-center justify-center w-full">
          {/* Layer 1: Left tilted card */}
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-gradient-to-br from-neutral-800 to-neutral-900 border border-white/[0.1] shadow-xl overflow-hidden transform -rotate-12 -translate-x-6 sm:-translate-x-8 transition-transform duration-300 group-hover:-rotate-16 group-hover:-translate-x-8 sm:group-hover:-translate-x-10 shrink-0">
            <ArtworkPreview
              trackId={artworkTrackIds[0]}
              alt="Artwork preview 1"
              fallback={<Disc3 className="w-8 h-8 opacity-40" />}
            />
          </div>

          {/* Layer 2: Right tilted card */}
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-gradient-to-br from-[#2a273b] to-[#14131d] border border-white/[0.1] shadow-xl overflow-hidden transform rotate-6 translate-x-2 sm:translate-x-3 transition-transform duration-300 group-hover:rotate-8 group-hover:translate-x-3 sm:group-hover:translate-x-5 shrink-0">
            <ArtworkPreview
              trackId={artworkTrackIds[1]}
              alt="Artwork preview 2"
              fallback={<Music2 className="w-8 h-8 opacity-40 text-[#5e6ad2]" />}
            />
          </div>

          {/* Layer 3: Main prominent center card */}
          <div className="absolute w-22 h-22 sm:w-26 sm:h-26 rounded-xl bg-gradient-to-br from-[#1a1b1e] to-[#121316] border border-white/[0.15] shadow-2xl overflow-hidden transform -rotate-2 group-hover:scale-105 group-hover:-rotate-1 transition-all duration-300 shrink-0">
            <ArtworkPreview
              trackId={artworkTrackIds[2] ?? artworkTrackIds[0]}
              alt="Main artwork preview"
              fallback={<Disc3 className="w-10 h-10 animate-spin-slow opacity-60" />}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
          </div>
        </div>
      </div>

      {/* Bottom Action Footer */}
      <div className="relative z-10 pt-2 border-t border-white/[0.04] flex items-center justify-between text-xs text-neutral-400 group-hover:text-neutral-200 transition-colors">
        <span className="font-medium">보관함 열기 및 음원 관리</span>
        <span className="inline-flex items-center gap-1 text-[#828cf8] font-semibold">
          둘러보기 <ArrowRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </div>
  );
};

interface ArtworkPreviewProps {
  trackId?: number;
  alt: string;
  fallback: React.ReactNode;
}

const ArtworkPreview: React.FC<ArtworkPreviewProps> = ({ trackId, alt, fallback }) => {
  const [artwork, setArtwork] = useState<{ trackId: number; url: string | null } | null>(null);
  const [artworkErrorTrackId, setArtworkErrorTrackId] = useState<number | null>(null);

  const artworkUrl = trackId !== undefined && artwork?.trackId === trackId ? artwork.url : null;
  const hasArtworkError = artworkErrorTrackId === trackId;

  useEffect(() => {
    if (trackId === undefined) return;

    let isMounted = true;
    void getCachedOrFetchArtworkUrl(trackId)
      .then((url) => {
        if (isMounted) setArtwork({ trackId, url });
      })
      .catch(() => {
        if (isMounted) setArtwork({ trackId, url: null });
      });

    return () => {
      isMounted = false;
    };
  }, [trackId]);

  if (!artworkUrl || hasArtworkError) {
    return <div className="w-full h-full flex items-center justify-center">{fallback}</div>;
  }

  return (
    <img
      src={artworkUrl}
      alt={alt}
      onError={() => setArtworkErrorTrackId(trackId ?? null)}
      className="w-full h-full object-cover"
    />
  );
};
