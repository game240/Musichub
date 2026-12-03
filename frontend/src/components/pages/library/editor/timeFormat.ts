import axios from 'axios';

export function formatMsToPreciseTime(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const totalSeconds = Math.floor(safeMs / 1000);
  const tenths = Math.floor((safeMs % 1000) / 100);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

export function parseTimeToMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.includes(':')) {
    const parts = trimmed.split(':');
    if (parts.length !== 2) {
      return null;
    }
    const minutes = Number(parts[0]);
    const seconds = Number(parts[1]);
    if (!Number.isInteger(minutes) || minutes < 0 || !Number.isFinite(seconds) || seconds < 0) {
      return null;
    }
    if (seconds >= 60) {
      return null;
    }
    return Math.round((minutes * 60 + seconds) * 1000);
  }

  const secondsOnly = Number(trimmed);
  if (!Number.isFinite(secondsOnly) || secondsOnly < 0) {
    return null;
  }
  return Math.round(secondsOnly * 1000);
}

export function dbToPercent(db: number): number {
  return Math.round(Math.pow(10, db / 20) * 100);
}

export function formatDbLabel(db: number): string {
  const rounded = Math.round(db * 10) / 10;
  if (rounded > 0) {
    return `+${rounded.toFixed(1)} dB`;
  }
  if (rounded < 0) {
    return `${rounded.toFixed(1)} dB`;
  }
  return '0.0 dB';
}

export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    if (err.code === 'ECONNABORTED' || err.response?.status === 504) {
      return '오디오 처리 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.';
    }
    const data = err.response?.data as { message?: string } | undefined;
    if (data?.message && typeof data.message === 'string') {
      return data.message;
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}
