import React from 'react';
import {
  Loader2,
  DownloadCloud,
  RefreshCw,
  UploadCloud,
  CheckCircle2,
  XCircle,
  X,
  Download,
} from 'lucide-react';
import type { ExtractionJobDto, ExtractionJobStatus } from '../../../types/extraction';
import { Spinner } from '../../atoms/Spinner';

export interface ExtractionActiveJobCardProps {
  job: ExtractionJobDto;
  onCancel?: (jobId: number) => void;
  onClose?: () => void;
  onDownload?: (musicFileId: number, title?: string) => void;
  isDownloading?: boolean;
  isCancelling?: boolean;
  totalActiveCount?: number;
}

const STEPS: Array<{
  key: ExtractionJobStatus;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { key: 'PENDING', label: '대기 중', icon: Loader2 },
  { key: 'DOWNLOADING', label: '다운로드', icon: DownloadCloud },
  { key: 'CONVERTING', label: 'MP3 변환', icon: RefreshCw },
  { key: 'UPLOADING', label: '클라우드 업로드', icon: UploadCloud },
  { key: 'COMPLETED', label: '완료', icon: CheckCircle2 },
];

const getStepIndex = (status: ExtractionJobStatus): number => {
  switch (status) {
    case 'PENDING':
      return 0;
    case 'DOWNLOADING':
      return 1;
    case 'CONVERTING':
      return 2;
    case 'UPLOADING':
      return 3;
    case 'COMPLETED':
      return 4;
    case 'FAILED':
    case 'CANCELLED':
      return -1;
  }
};

export const ExtractionActiveJobCard: React.FC<ExtractionActiveJobCardProps> = ({
  job,
  onCancel,
  onClose,
  onDownload,
  isDownloading = false,
  isCancelling = false,
  totalActiveCount = 1,
}) => {
  const currentStep = getStepIndex(job.status);
  const displayedPercent =
    job.status === 'COMPLETED'
      ? 100
      : Math.max(0, Math.min(100, job.progressPercent ?? 0));

  const canCancel =
    onCancel && job.status !== 'COMPLETED' && job.status !== 'FAILED' && job.status !== 'CANCELLED';

  return (
    <div className="bg-[#0f1011] border border-[#5e6ad2]/30 rounded-2xl p-5 shadow-2xl relative overflow-hidden backdrop-blur-xl animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 relative z-10">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-neutral-100">
              {job.status === 'COMPLETED'
                ? `추출 완료 (#${job.id})`
                : job.status === 'FAILED'
                  ? `추출 실패 (#${job.id})`
                  : job.status === 'CANCELLED'
                    ? `추출 취소됨 (#${job.id})`
                    : `음원 추출 진행 중 (#${job.id})`}
            </span>
            {totalActiveCount > 1 ? (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#5e6ad2]/20 text-[#8590ea] border border-[#5e6ad2]/30">
                총 {totalActiveCount}개 작업 진행 중
              </span>
            ) : null}
          </div>
          <p className="text-[11px] text-neutral-400 mt-0.5 truncate max-w-md">
            {job.musicFileTitle || job.sourceUrl}
          </p>
        </div>

        <div className="flex items-center gap-3 self-end sm:self-center">
          <span className="text-xs font-mono font-semibold text-[#8590ea]">
            {displayedPercent}%
          </span>

          {job.status === 'COMPLETED' && job.musicFileId && onDownload ? (
            <button
              type="button"
              onClick={() => onDownload(job.musicFileId!, job.musicFileTitle || undefined)}
              disabled={isDownloading}
              title="추출된 음원 파일 다운로드"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium text-white bg-[#5e6ad2] hover:bg-[#6f7cf4] shadow-sm shadow-[#5e6ad2]/20 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isDownloading ? (
                <>
                  <Spinner size="sm" />
                  <span>다운로드 중...</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>음원 다운로드</span>
                </>
              )}
            </button>
          ) : null}

          {canCancel ? (
            <button
              type="button"
              onClick={() => onCancel(job.id)}
              disabled={isCancelling}
              title="추출 작업 중단"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-red-400 hover:text-white bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isCancelling ? (
                <>
                  <Spinner size="sm" />
                  <span>중단 중...</span>
                </>
              ) : (
                <>
                  <XCircle className="w-3.5 h-3.5" />
                  <span>추출 중단</span>
                </>
              )}
            </button>
          ) : onClose ? (
            <button
              type="button"
              onClick={onClose}
              title="상태 카드 닫기"
              className="p-1 rounded-lg text-neutral-400 hover:text-neutral-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full bg-white/[0.06] rounded-full h-1.5 overflow-hidden mb-5">
        <div
          className="bg-[#5e6ad2] h-full rounded-full transition-all duration-700 ease-out"
          style={{ width: `${displayedPercent}%` }}
        />
      </div>

      {/* Steps visualization */}
      <div className="grid grid-cols-5 gap-2 relative z-10">
        {STEPS.map((step, idx) => {
          const isDone = currentStep > idx;
          const isCurrent = currentStep === idx;
          const Icon = step.icon;

          return (
            <div
              key={step.key}
              className={`flex flex-col items-center gap-1.5 p-2 rounded-xl transition-all ${
                isCurrent
                  ? 'bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 text-white'
                  : isDone
                    ? 'text-neutral-400'
                    : 'text-neutral-600'
              }`}
            >
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center ${
                  isCurrent
                    ? 'bg-[#5e6ad2] text-white shadow-lg shadow-[#5e6ad2]/50'
                    : isDone
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : 'bg-white/[0.05] text-neutral-500'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 ${
                    isCurrent && step.key === 'CONVERTING'
                      ? 'animate-spin'
                      : isCurrent
                        ? 'animate-pulse'
                        : ''
                  }`}
                />
              </div>
              <span className="text-[10px] font-medium text-center truncate w-full">
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
