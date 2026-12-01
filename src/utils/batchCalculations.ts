import type {
  BatchRecord,
  BatchStockSummary,
  BmrRegisterEntry,
  DosageForm,
  StockBalanceType,
  StockEntryType,
  StockLedgerEntry,
} from '../types/spai';
import { formatDateDdMmmYyyy, makeSafeId } from './formatters';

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

export function parseRegisterDateToIso(entry: Pick<BmrRegisterEntry, 'dateIso' | 'dateDisplay'>): string {
  const iso = (entry.dateIso || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return iso;
  }
  const disp = (entry.dateDisplay || '').trim();
  if (!disp) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(disp)) return disp;

  // Match DD-MMM-YYYY or DD/MMM/YY or DD-MMM-YY
  const m = disp.match(/^(\d{1,2})[-\/\s]([A-Za-z]{3})[-\/\s](\d{2,4})$/);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = MONTH_MAP[m[2].toLowerCase()];
    const yyyy = m[3].length === 2 ? `20${m[3]}` : m[3];
    if (mm) return `${yyyy}-${mm}-${dd}`;
  }
  return '';
}

/**
 * Legacy record check: every BMR Register row dated strictly before goLiveDate (default 01-Dec-2026 -> <= 30-Nov-2026).
 */
export function isLegacyRegisterRow(
  entry: Pick<BmrRegisterEntry, 'dateIso' | 'dateDisplay' | 'bmrNo'>,
  goLiveDate = '2026-12-01',
): boolean {
  const dateIso = parseRegisterDateToIso(entry);
  if (!dateIso) return false;
  return dateIso < goLiveDate;
}

export const POST_NOV_2026_BMR_START = 262111;
export const POST_NOV_2026_BMR_FLOOR = 262110;

export function extractBmrNumeric(bmrNo: string): number | null {
  const m = (bmrNo || '').trim().match(/^BMR-(\d+)$/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/**
 * Returns true for BMR register entries added after 30-Nov-2026 or numbered >= 262111.
 * Guards against the historical July 2025 typo BMR-251113 ("15-Jul-2027").
 */
export function isPostNov30BmrEntry(
  entry: Pick<BmrRegisterEntry, 'bmrNo' | 'dateIso' | 'dateDisplay'>,
): boolean {
  const num = extractBmrNumeric(entry.bmrNo);
  if (num !== null && num >= POST_NOV_2026_BMR_START) {
    return true;
  }
  const iso = parseRegisterDateToIso(entry);
  if (iso && iso > '2026-11-30' && (num === null || num >= 260000)) {
    return true;
  }
  return false;
}

/**
 * Counter = the last (highest) BMR row that has a date, floored at 262110 so new post-Nov BMRs start at 262111.
 */
export function findLastDatedBmrNumber(rows: BmrRegisterEntry[], fallback = POST_NOV_2026_BMR_FLOOR): number {
  let maxDated = 0;
  for (const r of rows) {
    const num = extractBmrNumeric(r.bmrNo);
    if (num === null) continue;
    const hasDate = parseRegisterDateToIso(r) !== '' || (r.dateDisplay || '').trim() !== '';
    if (hasDate && num > maxDated) {
      maxDated = num;
    }
  }
  return Math.max(maxDated > 0 ? maxDated : fallback, POST_NOV_2026_BMR_FLOOR);
}

/**
 * Rule:
 * - Counter is the last row that has a date (floored at 262110 after 30-Nov-2026).
 * - Next number is the next one >= 262111 whose row has no product and no date (planned rows are skipped).
 * - The new batch details are written into the existing blank row if one exists.
 */
export function findNextRealBmrSlot(
  rows: BmrRegisterEntry[],
  prefix = 'BMR-',
  digits = 6,
  minStartNumber = POST_NOV_2026_BMR_START,
): {
  counterNumber: number;
  nextNumber: number;
  bmrNo: string;
  existingBlankRow: BmrRegisterEntry | null;
  nextSr: number;
} {
  const floor = Math.max(minStartNumber - 1, POST_NOV_2026_BMR_FLOOR);
  const counterNumber = Math.max(findLastDatedBmrNumber(rows, floor), floor);
  const byNum = new Map<number, BmrRegisterEntry>();
  let maxSr = 0;
  for (const r of rows) {
    if (r.sr > maxSr) maxSr = r.sr;
    const num = extractBmrNumeric(r.bmrNo);
    if (num !== null) byNum.set(num, r);
  }

  for (let candidate = counterNumber + 1; candidate <= counterNumber + 5000; candidate += 1) {
    const existing = byNum.get(candidate);
    if (existing) {
      const hasProduct = (existing.productName || '').trim() !== '';
      const hasDate = parseRegisterDateToIso(existing) !== '' || (existing.dateDisplay || '').trim() !== '';
      const hasStatus = (existing.status || '').trim() !== '';
      // Planned rows have product (or date or void/status) -> skip them
      if (hasProduct || hasDate || hasStatus) {
        continue;
      }
      return {
        counterNumber,
        nextNumber: candidate,
        bmrNo: existing.bmrNo,
        existingBlankRow: existing,
        nextSr: existing.sr,
      };
    }

    return {
      counterNumber,
      nextNumber: candidate,
      bmrNo: `${prefix}${String(candidate).padStart(digits, '0')}`,
      existingBlankRow: null,
      nextSr: maxSr + 1,
    };
  }

  const fallbackNum = counterNumber + 1;
  return {
    counterNumber,
    nextNumber: fallbackNum,
    bmrNo: `${prefix}${String(fallbackNum).padStart(digits, '0')}`,
    existingBlankRow: null,
    nextSr: maxSr + 1,
  };
}

export function findNextTrialBmrNo(batches: Array<Pick<BatchRecord, 'bmrNo' | 'isTrial'>>): string {
  let maxTrial = 0;
  for (const b of batches) {
    const m = (b.bmrNo || '').trim().match(/^TRIAL-(\d+)$/i);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > maxTrial) maxTrial = val;
    }
  }
  return `TRIAL-${String(maxTrial + 1).padStart(3, '0')}`;
}

export function parseUnitWeightMg(unitSize?: string, fallbackMg = 500): number {
  if (!unitSize) return fallbackMg;
  const s = unitSize.trim().toLowerCase();
  const mgMatch = s.match(/([\d.]+)\s*mg/);
  if (mgMatch) {
    const v = Number(mgMatch[1]);
    return Number.isFinite(v) && v > 0 ? v : fallbackMg;
  }
  const gMatch = s.match(/([\d.]+)\s*g/);
  if (gMatch) {
    const v = Number(gMatch[1]) * 1000;
    return Number.isFinite(v) && v > 0 ? v : fallbackMg;
  }
  const rawNum = Number(s.replace(/[^0-9.]/g, ''));
  return Number.isFinite(rawNum) && rawNum > 0 ? rawNum : fallbackMg;
}

export function supportsStockTracking(dosageForm: DosageForm): boolean {
  return dosageForm === 'Tablet' || dosageForm === 'Capsule';
}

export function isLiquidDosageForm(dosageForm: DosageForm): boolean {
  return dosageForm === 'Syrup' || dosageForm === 'Lotion' || dosageForm === 'Drops';
}

// Stage Calculations
export function calcMixingMetrics(batchSize: number, outputAfterMixing: number) {
  const safeBatch = Math.max(0, Number(batchSize) || 0);
  const safeOut = Math.max(0, Number(outputAfterMixing) || 0);
  const lossQty = Number((safeBatch - safeOut).toFixed(4));
  const lossPct = safeBatch > 0 ? Number(((lossQty / safeBatch) * 100).toFixed(2)) : 0;
  const yieldPct = safeBatch > 0 ? Number(((safeOut / safeBatch) * 100).toFixed(2)) : 0;
  return { outputQty: safeOut, lossQty, lossPct, yieldPct };
}

export function calcCompressionMetrics(params: {
  batchSizeKg: number;
  weightBeforeKg: number;
  tabletWeightMg: number;
  compressedWeightKg: number;
}) {
  const batchSizeKg = Math.max(0, Number(params.batchSizeKg) || 0);
  const weightBeforeKg = Math.max(0, Number(params.weightBeforeKg) || 0);
  const tabletWeightMg = Math.max(0.001, Number(params.tabletWeightMg) || 1000);
  const compressedWeightKg = Math.max(0, Number(params.compressedWeightKg) || 0);

  const tabletsProduced = Math.round((compressedWeightKg * 1_000_000) / tabletWeightMg);
  const stageYieldPct = weightBeforeKg > 0 ? Number(((compressedWeightKg / weightBeforeKg) * 100).toFixed(2)) : 0;
  const lossKg = Number((weightBeforeKg - compressedWeightKg).toFixed(4));
  const lossPct = weightBeforeKg > 0 ? Number(((lossKg / weightBeforeKg) * 100).toFixed(2)) : 0;
  const wastageTablets = Math.round((lossKg * 1_000_000) / tabletWeightMg);
  const overallYieldPct = batchSizeKg > 0 ? Number(((compressedWeightKg / batchSizeKg) * 100).toFixed(2)) : 0;

  return {
    tabletsProduced,
    stageYieldPct,
    lossKg,
    lossPct,
    wastageTablets,
    overallYieldPct,
  };
}

export function calcCoatingMetrics(params: {
  batchSizeKg: number;
  compressionWeightKg: number;
  compressionTabletWeightMg: number;
  coatedWeightKg: number;
  coatedTabletWeightMg?: number;
  coatedTabletCount?: number;
}) {
  const batchSizeKg = Math.max(0, Number(params.batchSizeKg) || 0);
  const compressionWeightKg = Math.max(0, Number(params.compressionWeightKg) || 0);
  const baseWeightMg = Math.max(0.001, Number(params.compressionTabletWeightMg) || 1000);
  const coatedWeightKg = Math.max(0, Number(params.coatedWeightKg) || 0);
  const customMg = Number(params.coatedTabletWeightMg || 0);
  const customCount = Number(params.coatedTabletCount || 0);

  const coatingYieldPct =
    compressionWeightKg > 0 ? Number(((coatedWeightKg / compressionWeightKg) * 100).toFixed(2)) : 0;
  const lossKg = Number((compressionWeightKg - coatedWeightKg).toFixed(4));
  const lossPct = compressionWeightKg > 0 ? Number(((lossKg / compressionWeightKg) * 100).toFixed(2)) : 0;
  const overallYieldPct = batchSizeKg > 0 ? Number(((coatedWeightKg / batchSizeKg) * 100).toFixed(2)) : 0;

  let coatedTablets = 0;
  let effectiveTabletWeightMg = baseWeightMg;
  if (customCount > 0) {
    coatedTablets = Math.round(customCount);
    effectiveTabletWeightMg = coatedTablets > 0 ? Number(((coatedWeightKg * 1_000_000) / coatedTablets).toFixed(2)) : baseWeightMg;
  } else {
    effectiveTabletWeightMg = customMg > 0 ? customMg : baseWeightMg;
    coatedTablets = Math.round((coatedWeightKg * 1_000_000) / effectiveTabletWeightMg);
  }

  return {
    coatingYieldPct,
    lossKg,
    lossPct,
    overallYieldPct,
    coatedTablets,
    effectiveTabletWeightMg,
  };
}

export function calcCapsuleFillRun(params: {
  capsuleFillWeightMg: number;
  powderUsedKg?: number;
  capsulesFilled?: number;
}) {
  const fillWeightMg = Math.max(0.001, Number(params.capsuleFillWeightMg) || 500);
  const hasPowder = params.powderUsedKg !== undefined && params.powderUsedKg > 0;
  const hasCaps = params.capsulesFilled !== undefined && params.capsulesFilled > 0;

  let powderUsedKg = 0;
  let capsulesFilled = 0;
  if (hasPowder) {
    powderUsedKg = Number(Number(params.powderUsedKg).toFixed(4));
    capsulesFilled = Math.round((powderUsedKg * 1_000_000) / fillWeightMg);
  } else if (hasCaps) {
    capsulesFilled = Math.round(Number(params.capsulesFilled));
    powderUsedKg = Number(((capsulesFilled * fillWeightMg) / 1_000_000).toFixed(4));
  }

  return { powderUsedKg, capsulesFilled, fillWeightMg };
}

export function createEmptyStockSummary(): BatchStockSummary {
  return {
    bulkPowderKg: 0,
    looseUnits: 0,
    blisters: 0,
    blisterDetails: {},
    jars: 0,
    jarDetails: {},
    unitCartons: 0,
    cartonDetails: {},
    totalUnitsAccounted: 0,
    packedAndLooseUnits: 0,
    lastMovementDate: '',
  };
}

export function sumDetailUnits(details: Record<string, number>): number {
  let total = 0;
  for (const [spec, count] of Object.entries(details || {})) {
    const qty = Number(count) || 0;
    if (qty <= 0) continue;
    if (spec.includes('x')) {
      const [bPerCarton, bSize] = spec.split('x').map(Number);
      if (Number.isFinite(bPerCarton) && Number.isFinite(bSize)) {
        total += qty * bPerCarton * bSize;
      }
    } else {
      const perPack = Number(spec);
      if (Number.isFinite(perPack)) {
        total += qty * perPack;
      }
    }
  }
  return total;
}

export function recomputeStockTotals(
  summary: BatchStockSummary,
  dosageForm: DosageForm,
  unitWeightMg = 500,
): BatchStockSummary {
  const blisterTotalCount = Object.values(summary.blisterDetails || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const jarTotalCount = Object.values(summary.jarDetails || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const cartonTotalCount = Object.values(summary.cartonDetails || {}).reduce((a, b) => a + (Number(b) || 0), 0);

  const looseUnits = Math.max(0, Math.round(Number(summary.looseUnits) || 0));
  const bulkPowderKg = Math.max(0, Number((Number(summary.bulkPowderKg) || 0).toFixed(4)));

  const blisterUnits = sumDetailUnits(summary.blisterDetails);
  const jarUnits = sumDetailUnits(summary.jarDetails);
  const cartonUnits = sumDetailUnits(summary.cartonDetails);
  const packedAndLooseUnits = looseUnits + blisterUnits + jarUnits + cartonUnits;

  const bulkCapsuleEq =
    dosageForm === 'Capsule' && bulkPowderKg > 0 && unitWeightMg > 0
      ? Math.round((bulkPowderKg * 1_000_000) / unitWeightMg)
      : 0;

  return {
    ...summary,
    bulkPowderKg,
    looseUnits,
    blisters: blisterTotalCount,
    jars: jarTotalCount,
    unitCartons: cartonTotalCount,
    packedAndLooseUnits,
    totalUnitsAccounted: packedAndLooseUnits + bulkCapsuleEq,
  };
}

export function isStockZero(summary?: BatchStockSummary | null): boolean {
  if (!summary) return false;
  return (
    (Number(summary.bulkPowderKg) || 0) <= 0.0001 &&
    (Number(summary.looseUnits) || 0) <= 0 &&
    (Number(summary.blisters) || 0) <= 0 &&
    (Number(summary.jars) || 0) <= 0 &&
    (Number(summary.unitCartons) || 0) <= 0
  );
}

export function hasRemainingStock(batch: BatchRecord): boolean {
  if (!supportsStockTracking(batch.dosageForm)) return false;
  if (batch.status === 'Void' || batch.deleted) return false;
  if (!batch.stockSummary) return false;
  if (batch.stockSummary.closedManually) return false;
  return !isStockZero(batch.stockSummary);
}

export interface StockMovementInput {
  batchId: string;
  entryType: StockEntryType;
  date?: string;
  userEmail: string;
  userName: string;
  quantity: number;
  stockType?: StockBalanceType;
  blisterSize?: number;
  unitsPerJar?: number;
  blistersPerCarton?: number;
  dispatchFormat?: 'jars' | 'blisters' | 'unitCartons' | 'looseUnits';
  deltaDirection?: 1 | -1;
  specKey?: string;
  orderNote?: string;
  reason?: string;
  reversedEntryId?: string;
  bulkKgOverride?: number;
}

export function applyStockLedgerMovement(
  currentRaw: BatchStockSummary | undefined,
  input: StockMovementInput,
  dosageForm: DosageForm,
  unitWeightMg = 500,
): { nextSummary: BatchStockSummary; entry: StockLedgerEntry } {
  const base: BatchStockSummary = currentRaw
    ? {
        ...currentRaw,
        blisterDetails: { ...(currentRaw.blisterDetails || {}) },
        jarDetails: { ...(currentRaw.jarDetails || {}) },
        cartonDetails: { ...(currentRaw.cartonDetails || {}) },
      }
    : createEmptyStockSummary();

  const qty = Number(input.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('Quantity must be greater than zero.');
  }

  const moveDate = input.date?.trim() || formatDateDdMmmYyyy(new Date());
  let bulkKgDelta = 0;
  let looseDelta = 0;
  let blisterDelta = 0;
  let jarDelta = 0;
  let cartonDelta = 0;
  let unitsAffected = 0;
  let specKey = input.specKey || '';

  const adjustDetail = (map: Record<string, number>, key: string, delta: number, label: string) => {
    const prev = Number(map[key] || 0);
    const next = prev + delta;
    if (next < 0) {
      throw new Error(`Insufficient ${label} (${key}). Available: ${prev}, requested deduction: ${Math.abs(delta)}.`);
    }
    if (next === 0) {
      delete map[key];
    } else {
      map[key] = next;
    }
  };

  switch (input.entryType) {
    case 'initial_bulk': {
      bulkKgDelta = Number(qty.toFixed(4));
      base.bulkPowderKg = Number((base.bulkPowderKg + bulkKgDelta).toFixed(4));
      unitsAffected = Math.round((bulkKgDelta * 1_000_000) / Math.max(0.001, unitWeightMg));
      break;
    }
    case 'initial_loose': {
      looseDelta = Math.round(qty);
      base.looseUnits += looseDelta;
      unitsAffected = looseDelta;
      break;
    }
    case 'capsule_fill_run': {
      const kgUsed = Number((input.bulkKgOverride ?? 0).toFixed(4));
      if (kgUsed <= 0) throw new Error('Powder used (kg) must be greater than zero.');
      if (base.bulkPowderKg + 0.0001 < kgUsed) {
        throw new Error(`Insufficient bulk powder. Available: ${base.bulkPowderKg} kg, requested: ${kgUsed} kg.`);
      }
      bulkKgDelta = -kgUsed;
      looseDelta = Math.round(qty);
      base.bulkPowderKg = Math.max(0, Number((base.bulkPowderKg - kgUsed).toFixed(4)));
      base.looseUnits += looseDelta;
      unitsAffected = looseDelta;
      break;
    }
    case 'pack_blisters_stock': {
      const blisterSize = Number(input.blisterSize || 10);
      if (![10, 20, 30].includes(blisterSize)) {
        throw new Error('Blister size must be 10, 20, or 30.');
      }
      const blistersCount = Math.round(qty);
      const looseNeeded = blistersCount * blisterSize;
      if (base.looseUnits < looseNeeded) {
        throw new Error(`Insufficient loose units. Available: ${base.looseUnits.toLocaleString()}, required: ${looseNeeded.toLocaleString()}.`);
      }
      looseDelta = -looseNeeded;
      blisterDelta = blistersCount;
      specKey = String(blisterSize);
      base.looseUnits -= looseNeeded;
      adjustDetail(base.blisterDetails, specKey, blistersCount, 'blisters');
      unitsAffected = looseNeeded;
      break;
    }
    case 'pack_jars_stock': {
      const unitsPerJar = Math.round(Number(input.unitsPerJar || 0));
      if (unitsPerJar <= 0) throw new Error('Units per jar must be greater than zero.');
      const jarsCount = Math.round(qty);
      const looseNeeded = jarsCount * unitsPerJar;
      if (base.looseUnits < looseNeeded) {
        throw new Error(`Insufficient loose units. Available: ${base.looseUnits.toLocaleString()}, required: ${looseNeeded.toLocaleString()}.`);
      }
      looseDelta = -looseNeeded;
      jarDelta = jarsCount;
      specKey = String(unitsPerJar);
      base.looseUnits -= looseNeeded;
      adjustDetail(base.jarDetails, specKey, jarsCount, 'jars');
      unitsAffected = looseNeeded;
      break;
    }
    case 'pack_cartons_from_blisters': {
      const blistersPerCarton = Math.round(Number(input.blistersPerCarton || 0));
      const blisterSize = Number(input.blisterSize || 10);
      if (blistersPerCarton <= 0) throw new Error('Blisters per carton must be greater than zero.');
      const cartonCount = Math.round(qty);
      const blistersNeeded = cartonCount * blistersPerCarton;
      const bKey = String(blisterSize);
      const availBlisters = Number(base.blisterDetails[bKey] || 0);
      if (availBlisters < blistersNeeded) {
        throw new Error(`Insufficient blisters of ${blisterSize}. Available: ${availBlisters.toLocaleString()}, required: ${blistersNeeded.toLocaleString()}.`);
      }
      blisterDelta = -blistersNeeded;
      cartonDelta = cartonCount;
      specKey = `${blistersPerCarton}x${blisterSize}`;
      adjustDetail(base.blisterDetails, bKey, -blistersNeeded, 'blisters');
      adjustDetail(base.cartonDetails, specKey, cartonCount, 'unit cartons');
      unitsAffected = blistersNeeded * blisterSize;
      break;
    }
    case 'pack_and_dispatch': {
      const format = input.dispatchFormat || 'jars';
      const count = Math.round(qty);
      let looseNeeded = 0;
      if (format === 'jars') {
        const upj = Math.round(Number(input.unitsPerJar || 0));
        if (upj <= 0) throw new Error('Units per jar must be greater than zero.');
        looseNeeded = count * upj;
        specKey = `${upj}`;
      } else if (format === 'blisters') {
        const bs = Number(input.blisterSize || 10);
        looseNeeded = count * bs;
        specKey = `${bs}`;
      } else {
        const bpc = Math.round(Number(input.blistersPerCarton || 0));
        const bs = Number(input.blisterSize || 10);
        if (bpc <= 0) throw new Error('Blisters per carton must be greater than zero.');
        looseNeeded = count * bpc * bs;
        specKey = `${bpc}x${bs}`;
      }
      if (base.looseUnits < looseNeeded) {
        throw new Error(`Insufficient loose units for pack & dispatch. Available: ${base.looseUnits.toLocaleString()}, required: ${looseNeeded.toLocaleString()}.`);
      }
      looseDelta = -looseNeeded;
      base.looseUnits -= looseNeeded;
      unitsAffected = looseNeeded;
      break;
    }
    case 'dispatch_packed': {
      const format = input.dispatchFormat || 'jars';
      const count = Math.round(qty);
      if (format === 'looseUnits') {
        if (base.looseUnits < count) {
          throw new Error(`Insufficient loose units. Available: ${base.looseUnits.toLocaleString()}, requested: ${count.toLocaleString()}.`);
        }
        looseDelta = -count;
        base.looseUnits -= count;
        unitsAffected = count;
      } else if (format === 'blisters') {
        const bs = Number(input.blisterSize || 10);
        specKey = specKey || String(bs);
        adjustDetail(base.blisterDetails, specKey, -count, 'blisters');
        blisterDelta = -count;
        unitsAffected = count * (Number(specKey) || bs);
      } else if (format === 'jars') {
        const upj = Math.round(Number(input.unitsPerJar || 0));
        specKey = specKey || String(upj);
        if (!specKey || specKey === '0') throw new Error('Select jar pack size to dispatch.');
        adjustDetail(base.jarDetails, specKey, -count, 'jars');
        jarDelta = -count;
        unitsAffected = count * (Number(specKey) || upj);
      } else {
        const bpc = Math.round(Number(input.blistersPerCarton || 0));
        const bs = Number(input.blisterSize || 10);
        specKey = specKey || `${bpc}x${bs}`;
        adjustDetail(base.cartonDetails, specKey, -count, 'unit cartons');
        cartonDelta = -count;
        const [pBpc, pBs] = specKey.split('x').map(Number);
        unitsAffected = count * (pBpc || bpc) * (pBs || bs);
      }
      break;
    }
    case 'wastage': {
      if (!input.reason?.trim()) throw new Error('Reason is mandatory for wastage or rejection.');
      const st = input.stockType || 'looseUnits';
      if (st === 'bulkPowderKg') {
        if (base.bulkPowderKg + 0.0001 < qty) {
          throw new Error(`Insufficient bulk powder. Available: ${base.bulkPowderKg} kg, wastage: ${qty} kg.`);
        }
        bulkKgDelta = -Number(qty.toFixed(4));
        base.bulkPowderKg = Math.max(0, Number((base.bulkPowderKg - qty).toFixed(4)));
        unitsAffected = Math.round((qty * 1_000_000) / Math.max(0.001, unitWeightMg));
      } else if (st === 'looseUnits') {
        const count = Math.round(qty);
        if (base.looseUnits < count) {
          throw new Error(`Insufficient loose units. Available: ${base.looseUnits.toLocaleString()}, wastage: ${count.toLocaleString()}.`);
        }
        looseDelta = -count;
        base.looseUnits -= count;
        unitsAffected = count;
      } else if (st === 'blisters') {
        const count = Math.round(qty);
        const key = specKey || String(input.blisterSize || 10);
        specKey = key;
        adjustDetail(base.blisterDetails, key, -count, 'blisters');
        blisterDelta = -count;
        unitsAffected = count * (Number(key) || 10);
      } else if (st === 'jars') {
        const count = Math.round(qty);
        const key = specKey || String(input.unitsPerJar || 30);
        specKey = key;
        adjustDetail(base.jarDetails, key, -count, 'jars');
        jarDelta = -count;
        unitsAffected = count * (Number(key) || 30);
      } else {
        const count = Math.round(qty);
        const key = specKey || `${input.blistersPerCarton || 2}x${input.blisterSize || 10}`;
        specKey = key;
        adjustDetail(base.cartonDetails, key, -count, 'unit cartons');
        cartonDelta = -count;
        const [pBpc, pBs] = key.split('x').map(Number);
        unitsAffected = count * (pBpc || 1) * (pBs || 10);
      }
      break;
    }
    case 'correction':
    case 'reversal': {
      if (!input.reason?.trim()) throw new Error('Reason is mandatory for stock correction or reversal.');
      const dir = input.deltaDirection || 1;
      const st = input.stockType || 'looseUnits';
      if (st === 'bulkPowderKg') {
        const d = Number((dir * qty).toFixed(4));
        if (base.bulkPowderKg + d < -0.0001) {
          throw new Error(`Stock cannot go below zero. Available bulk powder: ${base.bulkPowderKg} kg.`);
        }
        bulkKgDelta = d;
        base.bulkPowderKg = Math.max(0, Number((base.bulkPowderKg + d).toFixed(4)));
        unitsAffected = Math.round((Math.abs(d) * 1_000_000) / Math.max(0.001, unitWeightMg));
      } else if (st === 'looseUnits') {
        const d = dir * Math.round(qty);
        if (base.looseUnits + d < 0) {
          throw new Error(`Stock cannot go below zero. Available loose units: ${base.looseUnits.toLocaleString()}.`);
        }
        looseDelta = d;
        base.looseUnits += d;
        unitsAffected = Math.abs(d);
      } else if (st === 'blisters') {
        const d = dir * Math.round(qty);
        const key = specKey || String(input.blisterSize || 10);
        specKey = key;
        adjustDetail(base.blisterDetails, key, d, 'blisters');
        blisterDelta = d;
        unitsAffected = Math.abs(d) * (Number(key) || 10);
      } else if (st === 'jars') {
        const d = dir * Math.round(qty);
        const key = specKey || String(input.unitsPerJar || 30);
        specKey = key;
        adjustDetail(base.jarDetails, key, d, 'jars');
        jarDelta = d;
        unitsAffected = Math.abs(d) * (Number(key) || 30);
      } else {
        const d = dir * Math.round(qty);
        const key = specKey || `${input.blistersPerCarton || 2}x${input.blisterSize || 10}`;
        specKey = key;
        adjustDetail(base.cartonDetails, key, d, 'unit cartons');
        cartonDelta = d;
        const [pBpc, pBs] = key.split('x').map(Number);
        unitsAffected = Math.abs(d) * (pBpc || 1) * (pBs || 10);
      }
      break;
    }
  }

  base.lastMovementDate = moveDate;
  const nextSummary = recomputeStockTotals(base, dosageForm, unitWeightMg);

  const entry: StockLedgerEntry = {
    id: makeSafeId(`stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
    batchId: input.batchId,
    entryType: input.entryType,
    date: moveDate,
    userEmail: input.userEmail,
    userName: input.userName,
    quantity: qty,
    stockType: input.stockType,
    blisterSize: input.blisterSize,
    unitsPerJar: input.unitsPerJar,
    blistersPerCarton: input.blistersPerCarton,
    dispatchFormat: input.dispatchFormat,
    deltaDirection: input.deltaDirection,
    unitsAffected,
    bulkKgDelta,
    looseDelta,
    blisterDelta,
    jarDelta,
    cartonDelta,
    specKey,
    orderNote: (input.orderNote || '').trim(),
    reason: (input.reason || '').trim(),
    reversedEntryId: input.reversedEntryId,
  };

  return { nextSummary, entry };
}

export function reverseStockLedgerEntry(
  currentRaw: BatchStockSummary | undefined,
  original: StockLedgerEntry,
  params: { date?: string; userEmail: string; userName: string; reason: string },
  dosageForm: DosageForm,
  unitWeightMg = 500,
): { nextSummary: BatchStockSummary; entry: StockLedgerEntry } {
  if (!params.reason.trim()) {
    throw new Error('A reason is mandatory to reverse a stock entry.');
  }
  if (original.entryType === 'reversal') {
    throw new Error('Cannot reverse a reversal entry directly.');
  }

  const base: BatchStockSummary = currentRaw
    ? {
        ...currentRaw,
        blisterDetails: { ...(currentRaw.blisterDetails || {}) },
        jarDetails: { ...(currentRaw.jarDetails || {}) },
        cartonDetails: { ...(currentRaw.cartonDetails || {}) },
      }
    : createEmptyStockSummary();

  const revBulk = -(Number(original.bulkKgDelta) || 0);
  const revLoose = -(Number(original.looseDelta) || 0);
  const revBlister = -(Number(original.blisterDelta) || 0);
  const revJar = -(Number(original.jarDelta) || 0);
  const revCarton = -(Number(original.cartonDelta) || 0);

  if (base.bulkPowderKg + revBulk < -0.0001) {
    throw new Error(`Cannot reverse: bulk powder would fall below zero (available ${base.bulkPowderKg} kg).`);
  }
  if (base.looseUnits + revLoose < 0) {
    throw new Error(`Cannot reverse: loose units would fall below zero (available ${base.looseUnits.toLocaleString()}).`);
  }

  const applyMapDelta = (map: Record<string, number>, key: string | undefined, delta: number, label: string) => {
    if (!delta) return;
    const k = key || '';
    if (!k) throw new Error(`Missing ${label} specification for reversal.`);
    const prev = Number(map[k] || 0);
    const next = prev + delta;
    if (next < 0) {
      throw new Error(`Cannot reverse: ${label} (${k}) would fall below zero (available ${prev}).`);
    }
    if (next === 0) delete map[k];
    else map[k] = next;
  };

  if (original.entryType === 'pack_cartons_from_blisters' && original.specKey?.includes('x')) {
    const [, bs] = original.specKey.split('x');
    applyMapDelta(base.blisterDetails, bs, revBlister, 'blisters');
    applyMapDelta(base.cartonDetails, original.specKey, revCarton, 'unit cartons');
  } else {
    applyMapDelta(base.blisterDetails, original.specKey, revBlister, 'blisters');
    applyMapDelta(base.jarDetails, original.specKey, revJar, 'jars');
    applyMapDelta(base.cartonDetails, original.specKey, revCarton, 'unit cartons');
  }

  base.bulkPowderKg = Math.max(0, Number((base.bulkPowderKg + revBulk).toFixed(4)));
  base.looseUnits = Math.max(0, base.looseUnits + revLoose);

  const moveDate = params.date?.trim() || formatDateDdMmmYyyy(new Date());
  base.lastMovementDate = moveDate;
  const nextSummary = recomputeStockTotals(base, dosageForm, unitWeightMg);

  const entry: StockLedgerEntry = {
    id: makeSafeId(`stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
    batchId: original.batchId,
    entryType: 'reversal',
    date: moveDate,
    userEmail: params.userEmail,
    userName: params.userName,
    quantity: original.quantity,
    stockType: original.stockType,
    blisterSize: original.blisterSize,
    unitsPerJar: original.unitsPerJar,
    blistersPerCarton: original.blistersPerCarton,
    dispatchFormat: original.dispatchFormat,
    unitsAffected: original.unitsAffected,
    bulkKgDelta: revBulk,
    looseDelta: revLoose,
    blisterDelta: revBlister,
    jarDelta: revJar,
    cartonDelta: revCarton,
    specKey: original.specKey,
    orderNote: original.orderNote,
    reason: `Reversal of ${original.entryType} (${original.date}): ${params.reason.trim()}`,
    reversedEntryId: original.id,
  };

  return { nextSummary, entry };
}

export function formatDetailMapSummary(details: Record<string, number>, label: string): string {
  const parts = Object.entries(details || {})
    .filter(([, count]) => Number(count) > 0)
    .map(([spec, count]) => {
      if (spec.includes('x')) {
        const [bpc, bs] = spec.split('x');
        return `${Number(count).toLocaleString()} (${bpc} blisters of ${bs})`;
      }
      return `${Number(count).toLocaleString()} (of ${spec})`;
    });
  if (parts.length === 0) return `0 ${label}`;
  return parts.join(', ');
}
