import type { MaterialLot } from '../types/spai';
import { formatDateDdMmmYyyy } from './formatters';

export const RAW_MATERIAL_OCT_CUTOFF_ISO = '2026-10-01';

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function normalizeFourDigitYear(yearRaw: number): number {
  if (yearRaw >= 1000 && yearRaw < 1100) {
    // Fix common spreadsheet typo like 19-10-1026 -> 2026
    return yearRaw + 1000;
  }
  if (yearRaw >= 0 && yearRaw < 100) {
    return 2000 + yearRaw;
  }
  return yearRaw;
}

export function parseRawMaterialDateToIso(raw: string | Date | number | null | undefined): string {
  if (!raw && raw !== 0) return '';
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return '';
    const y = normalizeFourDigitYear(raw.getFullYear());
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    // Excel serial date number (1900 epoch with leap-year offset)
    const ms = Math.round((raw - 25569) * 86400 * 1000);
    const dt = new Date(ms);
    if (!Number.isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dt.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  const text = String(raw).trim();
  if (!text) return '';
  const lower = text.toLowerCase();
  if (lower === 'missing' || lower === '—' || lower === '-' || lower === 'na' || lower === 'n/a') {
    return '';
  }

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const y = normalizeFourDigitYear(Number(isoMatch[1]));
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1990 && y <= 2099) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD-MMM-YYYY or D-MMM-YY or DD MMM YYYY
  const dmyTextMatch = text.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/](\d{2,4})$/);
  if (dmyTextMatch) {
    const d = Number(dmyTextMatch[1]);
    const monKey = dmyTextMatch[2].slice(0, 3).toLowerCase();
    const mStr = MONTH_MAP[monKey];
    const y = normalizeFourDigitYear(Number(dmyTextMatch[3]));
    if (mStr && d >= 1 && d <= 31 && y >= 1990 && y <= 2099) {
      return `${y}-${mStr}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY (Pakistan/Sindhco standard)
  const dmyNumMatch = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmyNumMatch) {
    const a = Number(dmyNumMatch[1]);
    const b = Number(dmyNumMatch[2]);
    const y = normalizeFourDigitYear(Number(dmyNumMatch[3]));
    let d = a;
    let m = b;
    // Handle MM/DD/YYYY only if second part > 12 and first <= 12
    if (b > 12 && a <= 12) {
      m = a;
      d = b;
    }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1990 && y <= 2099) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Fallback parser
  const parsed = Date.parse(text);
  if (!Number.isNaN(parsed)) {
    const dt = new Date(parsed);
    const y = dt.getFullYear();
    if (y >= 1990 && y <= 2099) {
      return `${y}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    }
  }

  return '';
}

export function getLotArrivalIso(lot: Pick<MaterialLot, 'receivedDate' | 'receivedDisplay'>): string {
  return parseRawMaterialDateToIso(lot.receivedDate) || parseRawMaterialDateToIso(lot.receivedDisplay);
}

export function formatLotArrivalDisplay(lot: Pick<MaterialLot, 'receivedDate' | 'receivedDisplay'>): string {
  const iso = getLotArrivalIso(lot);
  if (iso) return formatDateDdMmmYyyy(iso);
  const raw = (lot.receivedDisplay || '').trim();
  if (!raw || raw.toLowerCase() === 'missing') return '—';
  return raw;
}

export function isMaterialLotPreOctober(lot: Pick<MaterialLot, 'receivedDate' | 'receivedDisplay'>): boolean {
  const iso = getLotArrivalIso(lot);
  return Boolean(iso && iso < RAW_MATERIAL_OCT_CUTOFF_ISO);
}

export function isMaterialLotEnded(lot: MaterialLot): boolean {
  // Explicit user override takes precedence (Reset -> stockEnded: false; Mark Ended -> stockEnded: true)
  if (lot.stockEnded === false) return false;
  if (lot.stockEnded === true) return true;
  if (Number(lot.qtyBalance) <= 0) return true;
  if (isMaterialLotPreOctober(lot)) return true;
  return false;
}

/**
 * Observes a chronological column of mixed DD/MM/YYYY and MM/DD/YYYY dates
 * line-by-line and resolves ambiguous (day <= 12) dates so the sheet remains
 * chronologically consistent without manual format conversion.
 */
export function resolveSequenceAwareDates(
  rawValues: Array<string | Date | number | null | undefined>,
): string[] {
  const cands = rawValues.map((raw) => {
    const iso = parseRawMaterialDateToIso(raw);
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return [''];
    const [y, m, day] = iso.split('-').map(Number);
    if (day >= 1 && day <= 12 && m >= 1 && m <= 12 && m !== day) {
      const swapped = `${y}-${String(day).padStart(2, '0')}-${String(m).padStart(2, '0')}`;
      return [iso, swapped];
    }
    return [iso];
  });

  const n = cands.length;
  const cost = cands.map((c) => c.map(() => Number.POSITIVE_INFINITY));
  const back = cands.map((c) => c.map(() => 0));

  const dayNum = (iso: string): number => {
    const [y, m, day] = iso.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, day) / 86400000);
  };

  const transCost = (a: string, b: string): number => {
    if (!a || !b) return 0;
    const diff = dayNum(b) - dayNum(a);
    if (diff === 0) return 0;
    if (diff > 0 && diff <= 15) return 0.1 * diff;
    if (diff > 15 && diff <= 45) return 2 + 0.1 * diff;
    if (diff > 45) return 100 + diff;
    if (diff >= -5) return 8 + Math.abs(diff);
    return 150 + Math.abs(diff);
  };

  let prevIdx = -1;
  for (let i = 0; i < n; i += 1) {
    if (cands[i][0] === '') {
      cost[i][0] = 0;
      continue;
    }
    if (prevIdx === -1) {
      for (let j = 0; j < cands[i].length; j += 1) {
        cost[i][j] = j * 0.01;
      }
      prevIdx = i;
      continue;
    }
    for (let j = 0; j < cands[i].length; j += 1) {
      let best = Number.POSITIVE_INFINITY;
      let bestK = 0;
      for (let k = 0; k < cands[prevIdx].length; k += 1) {
        const sc = cost[prevIdx][k] + transCost(cands[prevIdx][k], cands[i][j]);
        if (sc < best) {
          best = sc;
          bestK = k;
        }
      }
      cost[i][j] = best;
      back[i][j] = bestK;
    }
    prevIdx = i;
  }

  const out = new Array<string>(n).fill('');
  if (prevIdx !== -1) {
    let best = Number.POSITIVE_INFINITY;
    let curJ = 0;
    for (let j = 0; j < cands[prevIdx].length; j += 1) {
      if (cost[prevIdx][j] < best) {
        best = cost[prevIdx][j];
        curJ = j;
      }
    }
    for (let i = prevIdx; i >= 0; i -= 1) {
      if (cands[i][0] === '') continue;
      out[i] = cands[i][curJ] ?? '';
      curJ = back[i][curJ] ?? 0;
    }
  }
  return out;
}
