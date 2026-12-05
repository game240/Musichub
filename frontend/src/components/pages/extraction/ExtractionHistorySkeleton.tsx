import React from 'react';
import { Clock } from 'lucide-react';
import { Skeleton } from '../../atoms/Skeleton';
import { cn } from '../../../utils/cn';

export interface ExtractionHistorySkeletonProps {
  rowCount?: number;
}

const TITLE_WIDTHS = ['w-44 sm:w-64', 'w-36 sm:w-52', 'w-48 sm:w-72', 'w-40 sm:w-56', 'w-32 sm:w-48'];
const URL_WIDTHS = ['w-40 sm:w-56', 'w-48 sm:w-60', 'w-36 sm:w-48', 'w-44 sm:w-52', 'w-32 sm:w-44'];

export const ExtractionHistorySkeleton: React.FC<ExtractionHistorySkeletonProps> = ({
  rowCount = 5,
}) => {
  return (
    <div
      className="bg-[#0f1011] border border-white/[0.08] rounded-2xl overflow-hidden shadow-xl backdrop-blur-xl"
      aria-busy="true"
      aria-label="추출 작업 히스토리를 불러오는 중입니다"
    >
      {/* Table Card Header */}
      <div className="px-5 border-b border-white/[0.06] flex items-center justify-between h-[60px] min-h-[60px]">
        <div className="h-8 flex items-center gap-2">
          <Clock className="w-4 h-4 text-neutral-400 shrink-0" />
          <h3 className="text-xs font-semibold text-neutral-200 shrink-0">추출 작업 히스토리</h3>
          <Skeleton className="h-5 w-10 rounded-full bg-white/[0.05]" />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full table-fixed text-left text-xs border-collapse min-w-[720px]">
          <thead>
            <tr className="border-b border-white/[0.06] text-neutral-400 font-medium bg-white/[0.02]">
              <th className="w-12 py-3 px-2 text-center select-none">
                <span className="font-mono text-neutral-500">#</span>
              </th>
              <th className="py-3 px-4 w-auto">추출 음원 정보</th>
              <th className="py-3 px-4 w-32 sm:w-36">상태</th>
              <th className="py-3 px-4 w-44 sm:w-48">추출 날짜</th>
              <th className="py-3 px-4 w-32 sm:w-36 text-right"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.04]">
            {Array.from({ length: rowCount }).map((_, idx) => (
              <tr key={idx} className="select-none">
                <td className="w-12 py-3 px-2 text-center bg-[#0f1011]">
                  <div className="w-7 h-7 mx-auto flex items-center justify-center">
                    <Skeleton className="w-4 h-3.5 rounded bg-white/[0.05]" />
                  </div>
                </td>

                <td className="py-3 px-4 w-auto">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Skeleton className="w-7 h-7 rounded-lg shrink-0 mt-0.5 bg-white/[0.06]" />
                    <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                      <Skeleton
                        className={cn('h-3.5 rounded bg-white/[0.08]', TITLE_WIDTHS[idx % TITLE_WIDTHS.length])}
                      />
                      <Skeleton
                        className={cn('h-2.5 rounded bg-white/[0.04]', URL_WIDTHS[idx % URL_WIDTHS.length])}
                      />
                    </div>
                  </div>
                </td>

                <td className="py-3 px-4 w-32 sm:w-36">
                  <Skeleton className="h-5 w-16 rounded-full bg-white/[0.06]" />
                </td>

                <td className="py-3 px-4 w-44 sm:w-48">
                  <Skeleton className="h-3.5 w-32 rounded bg-white/[0.05]" />
                </td>

                <td className="py-3 px-4 w-32 sm:w-36 text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Skeleton className="w-7 h-7 rounded-lg bg-white/[0.04]" />
                    <Skeleton className="w-7 h-7 rounded-lg bg-white/[0.04]" />
                    <Skeleton className="w-7 h-7 rounded-lg bg-white/[0.04]" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
