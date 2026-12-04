import React from 'react';
import { Skeleton } from '../../atoms/Skeleton';

export const HomePageSkeleton: React.FC = () => {
  return (
    <div
      className="flex flex-col gap-6 animate-fade-in"
      aria-busy="true"
      aria-label="홈 화면 로딩 중"
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
        {/* Recently Played Tracks Skeleton */}
        <div className="col-span-1 lg:col-span-2 flex flex-col gap-3 rounded-2xl bg-[#0f1012] border border-white/[0.08] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Skeleton className="w-6 h-6 rounded-md bg-white/[0.08]" />
              <Skeleton className="h-4 w-24 rounded bg-white/[0.08]" />
            </div>
            <Skeleton className="h-7 w-20 rounded-lg bg-white/[0.06]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className={`items-center gap-3 p-2 rounded-xl bg-white/[0.02] border border-white/[0.04] ${
                  i >= 4 ? 'hidden sm:flex' : 'flex'
                }`}
              >
                <Skeleton className="w-11 h-11 rounded-lg shrink-0 bg-white/[0.08]" />
                <div className="flex-1 space-y-1.5 min-w-0">
                  <Skeleton className="h-3.5 w-3/4 rounded bg-white/[0.08]" />
                  <Skeleton className="h-2.5 w-1/2 rounded bg-white/[0.06]" />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* My Playlists Card Skeleton */}
        <div className="col-span-1 rounded-2xl bg-[#0f1012] border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between min-h-[220px] sm:min-h-[250px]">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2">
              <Skeleton className="w-6 h-6 rounded-lg bg-white/[0.08]" />
              <Skeleton className="h-4 w-28 rounded bg-white/[0.08]" />
            </div>
            <Skeleton className="w-7 h-7 rounded-lg bg-white/[0.06]" />
          </div>

          <div className="flex-1 flex items-center gap-2.5 overflow-hidden my-1">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="w-[114px] sm:w-[132px] shrink-0 rounded-xl border border-white/[0.04] bg-white/[0.02] p-2.5 space-y-2"
              >
                <Skeleton className="w-full aspect-square rounded-lg" />
                <Skeleton className="h-3.5 w-4/5 rounded" />
                <Skeleton className="h-3 w-1/2 rounded" />
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-white/[0.04] flex items-center justify-end gap-1">
            <Skeleton className="w-6 h-6 rounded-md bg-white/[0.05]" />
            <Skeleton className="w-6 h-6 rounded-md bg-white/[0.05]" />
          </div>
        </div>

        {/* Vinyl Collection Card Skeleton */}
        <div className="col-span-1 rounded-2xl bg-[#0f1012] border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between min-h-[220px] sm:min-h-[250px]">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <Skeleton className="h-5 w-24 rounded-full bg-white/[0.06]" />
              <Skeleton className="h-5 w-32 rounded bg-white/[0.08]" />
              <Skeleton className="h-3.5 w-28 rounded bg-white/[0.06]" />
            </div>
            <Skeleton className="w-8 h-8 rounded-full bg-white/[0.06] shrink-0" />
          </div>

          <div className="my-4 h-24 sm:h-28 flex items-center justify-center">
            <div className="relative flex items-center justify-center">
              <Skeleton className="w-22 h-22 sm:w-26 sm:h-26 rounded-xl bg-white/[0.07]" />
            </div>
          </div>

          <div className="pt-2 border-t border-white/[0.04] flex items-center justify-between">
            <Skeleton className="h-3.5 w-32 rounded bg-white/[0.06]" />
            <Skeleton className="h-3.5 w-16 rounded bg-white/[0.06]" />
          </div>
        </div>
      </div>
    </div>
  );
};
