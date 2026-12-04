import React from 'react';
import { Skeleton } from '../../atoms/Skeleton';
import { TrackTableSkeleton } from './track/TrackTableSkeleton';

export const LibraryPageSkeleton: React.FC = () => {
  return (
    <div
      className="flex flex-col gap-5 animate-fade-in"
      aria-busy="true"
      aria-label="전체 음원 보관함 로딩 중"
    >
      {/* Action Toolbar Skeleton */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1">
          <Skeleton className="h-9 flex-1 max-w-full sm:max-w-md rounded-xl bg-white/[0.06]" />
          <Skeleton className="w-8 h-8 rounded-lg bg-white/[0.05] shrink-0" />
        </div>
        <div className="flex items-center gap-2 sm:gap-2.5 justify-between sm:justify-end shrink-0">
          <Skeleton className="h-8 w-20 rounded-md bg-white/[0.06]" />
          <Skeleton className="h-9 w-28 rounded-xl bg-white/[0.08]" />
        </div>
      </div>

      {/* Tracks Table Skeleton */}
      <TrackTableSkeleton rowCount={8} />
    </div>
  );
};
