export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatDateDdMmmYyyy(input: Date | string | number | null | undefined): string {
  if (!input) return '—';
  const str = typeof input === 'string' ? input.trim() : '';
  if (str && /^\d{2}-[A-Za-z]{3}-\d{4}$/.test(str)) {
    return str;
  }
  const isoDateMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateMatch) {
    const mIdx = Number(isoDateMatch[2]) - 1;
    if (mIdx >= 0 && mIdx < 12) {
      return `${isoDateMatch[3]}-${MONTHS_SHORT[mIdx]}-${isoDateMatch[1]}`;
    }
  }
  const parsed = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(parsed.getTime())) {
    return str || '—';
  }
  const dd = String(parsed.getDate()).padStart(2, '0');
  const mmm = MONTHS_SHORT[parsed.getMonth()];
  const yyyy = parsed.getFullYear();
  return `${dd}-${mmm}-${yyyy}`;
}

export function formatTime24(input: Date | string | number | null | undefined): string {
  if (!input) return '—';
  const parsed = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(parsed.getTime())) return '—';
  return `${String(parsed.getHours()).padStart(2, '0')}:${String(parsed.getMinutes()).padStart(2, '0')}`;
}

export function formatDateTime24(input: Date | string | number | null | undefined): string {
  if (!input) return '—';
  return `${formatDateDdMmmYyyy(input)} ${formatTime24(input)}`;
}

export function getGreeting(now: Date = new Date()): string {
  const hr = now.getHours();
  if (hr < 12) return 'Good Morning';
  if (hr < 17) return 'Good Afternoon';
  return 'Good Evening';
}

export function daysBetween(fromIsoOrDate: string | Date, toDate: Date = new Date()): number {
  const d = fromIsoOrDate instanceof Date ? fromIsoOrDate : new Date(fromIsoOrDate);
  if (Number.isNaN(d.getTime())) return 0;
  return (toDate.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
}

export function daysUntil(targetIsoOrDdMmmYyyy: string, fromDate: Date = new Date()): number | null {
  if (!targetIsoOrDdMmmYyyy) return null;
  const parsed = new Date(targetIsoOrDdMmmYyyy);
  if (Number.isNaN(parsed.getTime())) return null;
  return Math.ceil((parsed.getTime() - fromDate.getTime()) / (1000 * 60 * 60 * 24));
}

export function makeSafeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return (cleaned || `id_${Date.now()}`).slice(0, 120);
}

export function parseTimestampToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}
