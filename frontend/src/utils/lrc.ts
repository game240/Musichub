export interface SyncedLyricLine {
  timeSec: number;
  text: string;
  translation?: string;
}

export type ParsedLyrics =
  | { mode: 'empty' }
  | { mode: 'plain'; lines: string[] }
  | { mode: 'synced'; lines: SyncedLyricLine[] };

const TIMESTAMP_PATTERN = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_LINE_PATTERN = /^\[offset:([+-]?\d+)\]$/i;
const META_TAG_PATTERN = /^\[(ti|ar|al|au|by|length|re|ve):.*\]$/i;

function parseTimestampToSeconds(minutesStr: string, secondsStr: string, fracStr?: string): number {
  const minutes = parseInt(minutesStr, 10);
  const seconds = parseInt(secondsStr, 10);
  if (Number.isNaN(minutes) || Number.isNaN(seconds) || seconds >= 60) {
    return -1;
  }

  let fractionSec = 0;
  if (fracStr) {
    const padded =
      fracStr.length === 1 ? `${fracStr}00` : fracStr.length === 2 ? `${fracStr}0` : fracStr;
    fractionSec = parseInt(padded, 10) / 1000;
  }

  return minutes * 60 + seconds + fractionSec;
}

/**
 * Parses raw lyrics into empty, plain text lines, or time-sorted LRC lines (with optional bilingual merge).
 */
export function parseLyrics(raw: string | null | undefined): ParsedLyrics {
  if (!raw || !raw.trim()) {
    return { mode: 'empty' };
  }

  const rawLines = raw.split(/\r?\n/);
  let offsetMs = 0;
  const syncedLines: SyncedLyricLine[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    const offsetMatch = trimmed.match(OFFSET_LINE_PATTERN);
    if (offsetMatch) {
      const parsedOffset = parseInt(offsetMatch[1], 10);
      if (!Number.isNaN(parsedOffset)) {
        offsetMs = parsedOffset;
      }
      continue;
    }

    if (META_TAG_PATTERN.test(trimmed)) {
      continue;
    }

    const timestamps: number[] = [];
    TIMESTAMP_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TIMESTAMP_PATTERN.exec(trimmed)) !== null) {
      const timeSec = parseTimestampToSeconds(match[1], match[2], match[3]);
      if (timeSec >= 0) {
        timestamps.push(timeSec);
      }
    }

    if (timestamps.length > 0) {
      const text = trimmed.replace(TIMESTAMP_PATTERN, '').trim();
      for (const timeSec of timestamps) {
        syncedLines.push({
          timeSec: Math.max(0, timeSec - offsetMs / 1000),
          text,
        });
      }
    }
  }

  if (syncedLines.length > 0) {
    syncedLines.sort((a, b) => a.timeSec - b.timeSec);
    // Merge standard bilingual pairs sharing the same timestamp
    const mergedLines: SyncedLyricLine[] = [];
    for (const current of syncedLines) {
      const prev = mergedLines[mergedLines.length - 1];
      if (
        prev &&
        !prev.translation &&
        prev.text.length > 0 &&
        current.text.length > 0 &&
        Math.abs(current.timeSec - prev.timeSec) < 0.01
      ) {
        prev.translation = current.text;
      } else {
        mergedLines.push({ ...current });
      }
    }
    return { mode: 'synced', lines: mergedLines };
  }

  return { mode: 'plain', lines: rawLines };
}

/**
 * Finds the index of the active lyric line for the given playback position.
 */
export function findActiveLineIndex(lines: SyncedLyricLine[], currentTimeSec: number): number {
  if (lines.length === 0) {
    return -1;
  }

  const target = currentTimeSec + 0.05;
  let low = 0;
  let high = lines.length - 1;
  let active = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].timeSec <= target) {
      active = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return active;
}

/**
 * Extracts the current [offset:ms] tag value from an LRC string (returns 0 if absent).
 */
export function getLrcOffsetMs(raw: string | null | undefined): number {
  if (!raw) {
    return 0;
  }
  for (const rawLine of raw.split(/\r?\n/)) {
    const match = rawLine.trim().match(OFFSET_LINE_PATTERN);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (!Number.isNaN(parsed)) {
        return parsed;
      }
    }
  }
  return 0;
}

/**
 * Updates or inserts an [offset:ms] metadata line in an LRC string (removes it when offsetMs === 0).
 */
export function setLrcOffsetMs(raw: string, nextOffsetMs: number): string {
  const rounded = Math.round(nextOffsetMs);
  const lines = raw.split(/\r?\n/);
  const filtered = lines.filter((line) => !OFFSET_LINE_PATTERN.test(line.trim()));

  if (rounded === 0) {
    return filtered.join('\n').trim();
  }

  const sign = rounded > 0 ? `+${rounded}` : `${rounded}`;
  const offsetLine = `[offset:${sign}]`;

  // Place offset right after leading metadata tags if present
  let insertIndex = 0;
  while (insertIndex < filtered.length && META_TAG_PATTERN.test(filtered[insertIndex].trim())) {
    insertIndex++;
  }
  filtered.splice(insertIndex, 0, offsetLine);
  return filtered.join('\n').trim();
}
