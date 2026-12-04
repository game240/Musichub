import React from 'react';
import { Skeleton } from '../../../atoms/Skeleton';

export const PlaylistDetailSkeleton: React.FC = () => {
  return (
    <div
      className="flex flex-col gap-6 animate-fade-in"
      aria-busy="true"
      aria-label="플레이리스트 로딩 중"
    >
      <div className="flex items-center gap-2">
        <Skeleton className="h-8 w-24 rounded-lg" />
      </div>
      <div className="rounded-2xl bg-[#0f1012] border border-white/[0.08] p-6 flex flex-col sm:flex-row gap-6">
        <Skeleton className="w-36 h-36 rounded-2xl shrink-0" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-7 w-48 rounded-lg" />
          <Skeleton className="h-4 w-72 rounded-lg" />
          <Skeleton className="h-9 w-40 rounded-lg" />
        </div>
      </div>
      <div className="rounded-2xl bg-[#0f1012] border border-white/[0.08] p-4 space-y-3">
        {Array.from({ length: 5 }).map((_, idx) => (
          <Skeleton key={idx} className="h-12 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
};
