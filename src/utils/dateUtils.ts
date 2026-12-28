export type FirestoreDateLike =
  | string
  | number
  | Date
  | { toMillis?: () => number; toDate?: () => Date; seconds?: number; nanoseconds?: number }
  | null
  | undefined;

/**
 * Safely converts any date-like value (ISO string, epoch ms, Date, or Firestore Timestamp)
 * into epoch milliseconds (returns 0 if invalid or missing).
 */
export function toDateMillis(val: FirestoreDateLike): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof val === 'object') {
    if (typeof val.toMillis === 'function') {
      const ms = val.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof val.toDate === 'function') {
      const ms = val.toDate().getTime();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof val.seconds === 'number') {
      return val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1e6);
    }
    return 0;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return 0;
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      return Number.isFinite(num) ? num : 0;
    }
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

export function toDateObj(val: FirestoreDateLike): Date | null {
  const ms = toDateMillis(val);
  if (!ms) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDateTime(val: FirestoreDateLike, fallback = ''): string {
  const d = toDateObj(val);
  return d ? d.toLocaleString() : fallback;
}

export function formatDateOnly(val: FirestoreDateLike, fallback = ''): string {
  const d = toDateObj(val);
  return d ? d.toLocaleDateString() : fallback;
}

export function formatTimeOnly(val: FirestoreDateLike, fallback = ''): string {
  const d = toDateObj(val);
  return d ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : fallback;
}
