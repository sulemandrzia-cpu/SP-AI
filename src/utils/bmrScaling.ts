import type { BmrTemplate, TemplateIngredient } from '../types/spai';

export interface ScaledIngredientRow {
  name: string;
  role: TemplateIngredient['role'];
  scaledQty: number;
  unit: string;
  labelClaimPerUnit: string;
  reconciliationDiffPct: number;
}

export interface BmrScalingResult {
  targetBatchSize: number;
  targetBatchUnit: string;
  packSize: number;
  totalPrimaryUnits: number;
  packConfig: string;
  ingredients: ScaledIngredientRow[];
  totalScaledMassKg: number;
  reconciliationOk: boolean;
  reconciliationNote: string;
  manualReviewChecklist: string[];
}

export function scaleBmrFromTemplate(template: BmrTemplate, targetBatchSize: number): BmrScalingResult {
  const safeTarget = Number.isFinite(targetBatchSize) && targetBatchSize > 0 ? targetBatchSize : template.batchSize;
  const ratio = safeTarget / template.batchSize;

  let scaledRows: ScaledIngredientRow[] = [];

  if (template.scalingMode === 'liquid_10ml') {
    // Verified Sindhco liquid rule:
    // kg = (mg per 10 ml) * (liters) / 10000
    scaledRows = template.ingredients.map((ing) => {
      const kg =
        typeof ing.mgPer10ml === 'number' && ing.mgPer10ml > 0
          ? Number(((ing.mgPer10ml * safeTarget) / 10000).toFixed(3))
          : Number((ing.qtyPerBatch * ratio).toFixed(3));
      const proportional = Number((ing.qtyPerBatch * ratio).toFixed(3));
      const diffPct = proportional > 0 ? Math.abs(((kg - proportional) / proportional) * 100) : 0;
      return {
        name: ing.name,
        role: ing.role,
        scaledQty: kg,
        unit: ing.unit,
        labelClaimPerUnit: ing.labelClaimPerUnit || (ing.mgPer10ml ? `${ing.mgPer10ml} mg / 10 ml` : '—'),
        reconciliationDiffPct: Number(diffPct.toFixed(2)),
      };
    });
  } else if (template.scalingMode === 'per_unit') {
    // Solid unit formula: calculate total primary units from target batch size / unit size
    const unitSizeInGrams =
      template.unitSizeUnit.toLowerCase() === 'mg'
        ? template.unitSize / 1000
        : template.unitSizeUnit.toLowerCase() === 'g'
          ? template.unitSize
          : template.unitSize;
    const targetGrams =
      template.batchUnit.toLowerCase() === 'kg'
        ? safeTarget * 1000
        : safeTarget;
    const totalUnits = unitSizeInGrams > 0 ? Math.floor(targetGrams / unitSizeInGrams) : 0;

    scaledRows = template.ingredients.map((ing) => {
      let kg = Number((ing.qtyPerBatch * ratio).toFixed(3));
      if (typeof ing.perUnitQty === 'number' && ing.perUnitQty > 0 && totalUnits > 0) {
        const unitLabel = (ing.perUnitUnit || '').toLowerCase();
        if (unitLabel.includes('mg')) {
          kg = Number(((ing.perUnitQty * totalUnits) / 1_000_000).toFixed(3));
        } else if (unitLabel.includes('g')) {
          kg = Number(((ing.perUnitQty * totalUnits) / 1000).toFixed(3));
        }
      }
      const proportional = Number((ing.qtyPerBatch * ratio).toFixed(3));
      const diffPct = proportional > 0 ? Math.abs(((kg - proportional) / proportional) * 100) : 0;
      return {
        name: ing.name,
        role: ing.role,
        scaledQty: kg,
        unit: ing.unit,
        labelClaimPerUnit:
          ing.labelClaimPerUnit ||
          (typeof ing.perUnitQty === 'number' ? `${ing.perUnitQty} ${ing.perUnitUnit || 'mg/unit'}` : '—'),
        reconciliationDiffPct: Number(diffPct.toFixed(2)),
      };
    });
  } else {
    scaledRows = template.ingredients.map((ing) => ({
      name: ing.name,
      role: ing.role,
      scaledQty: Number((ing.qtyPerBatch * ratio).toFixed(3)),
      unit: ing.unit,
      labelClaimPerUnit: ing.labelClaimPerUnit || 'Proportional w/w',
      reconciliationDiffPct: 0,
    }));
  }

  // Pack calculation
  let totalPrimaryUnits = 0;
  let packSize = 0;
  let packConfig = template.packConfig;

  const batchUnitLower = template.batchUnit.toLowerCase();
  const unitLower = template.unitSizeUnit.toLowerCase();

  if (batchUnitLower.includes('liter') || batchUnitLower === 'l') {
    const totalMl = safeTarget * 1000;
    totalPrimaryUnits = template.unitSize > 0 ? Math.floor(totalMl / template.unitSize) : 0;
    packSize = totalPrimaryUnits;
    packConfig = `${packSize.toLocaleString()} bottles × ${template.unitSize} ${template.unitSizeUnit}`;
  } else {
    const targetGrams = batchUnitLower === 'kg' ? safeTarget * 1000 : safeTarget;
    const unitGrams = unitLower === 'mg' ? template.unitSize / 1000 : template.unitSize;
    totalPrimaryUnits = unitGrams > 0 ? Math.floor(targetGrams / unitGrams) : 0;

    if (template.dosageForm === 'Sachet') {
      packSize = Math.floor(totalPrimaryUnits / 10);
      packConfig = `${packSize.toLocaleString()} packs × 10 sachets (${totalPrimaryUnits.toLocaleString()} sachets)`;
    } else if (template.dosageForm === 'Capsule') {
      packSize = Math.floor(totalPrimaryUnits / 30);
      packConfig = `${packSize.toLocaleString()} jars × 30 capsules (${totalPrimaryUnits.toLocaleString()} caps)`;
    } else if (template.dosageForm === 'Tablet') {
      packSize = Math.floor(totalPrimaryUnits / 20);
      packConfig = `${packSize.toLocaleString()} packs × 20 tablets (${totalPrimaryUnits.toLocaleString()} tabs)`;
    } else {
      packSize = totalPrimaryUnits;
      packConfig = `${packSize.toLocaleString()} units × ${template.unitSize} ${template.unitSizeUnit}`;
    }
  }

  const totalScaledMassKg = Number(scaledRows.reduce((acc, r) => acc + r.scaledQty, 0).toFixed(3));
  const maxDiff = scaledRows.reduce((max, r) => Math.max(max, r.reconciliationDiffPct), 0);
  const reconciliationOk = maxDiff <= 1.5;

  const manualReviewChecklist = [
    ...template.manualReviewItems,
    ...(safeTarget !== template.batchSize
      ? [`Scaled from ${template.batchSize} ${template.batchUnit} to ${safeTarget} ${template.batchUnit} — verify vessel capacity and mixing duration.`]
      : []),
    ...(template.mismatches.some((m) => m.resolution === 'Pending' || !m.resolution)
      ? ['Unresolved template mismatch detected — confirm Form 7 vs BMR before QA sign-off.']
      : []),
  ];

  return {
    targetBatchSize: safeTarget,
    targetBatchUnit: template.batchUnit,
    packSize,
    totalPrimaryUnits,
    packConfig,
    ingredients: scaledRows,
    totalScaledMassKg,
    reconciliationOk,
    reconciliationNote: reconciliationOk
      ? `Sum = ${totalScaledMassKg.toFixed(3)} ${template.batchUnit === 'liters' ? 'kg (density adj. q.s.)' : 'kg'} — within reconciliation tolerance.`
      : `Max variance ${maxDiff}% between label claim and proportional ratio — review before production.`,
    manualReviewChecklist,
  };
}
