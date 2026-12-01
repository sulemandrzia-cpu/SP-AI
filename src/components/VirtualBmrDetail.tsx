import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Edit3,
  PackageCheck,
  Clock,
  Save,
  Boxes,
  RotateCcw,
  Check,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useAppState } from '../contexts/AppStateContext';
import { useAuth } from '../contexts/AuthContext';
import { isMaterialLotEnded } from '../utils/materialLotHelpers';
import type {
  BatchRecord,
  BatchStageRecord,
  BatchStatus,
  BatchStatusHistory,
  CapsuleFillRun,
  DispensingMaterialRow,
  DosageForm,
  StageCorrection,
  StageType,
  StockBalanceType,
  StockEntryType,
  StockLedgerEntry,
} from '../types/spai';
import {
  calcCapsuleFillRun,
  calcCoatingMetrics,
  calcCompressionMetrics,
  calcMixingMetrics,
  formatDetailMapSummary,
  isLiquidDosageForm,
  parseUnitWeightMg,
  supportsStockTracking,
} from '../utils/batchCalculations';
import { daysBetween, formatDateDdMmmYyyy } from '../utils/formatters';

interface VirtualBmrDetailProps {
  batch: BatchRecord;
  onBack: () => void;
}

function resolveStageType(stage: BatchStageRecord | null, dosageForm: DosageForm, configType?: StageType): StageType {
  if (stage?.stageType) return stage.stageType;
  if (configType) return configType;
  const n = (stage?.stageName || '').toLowerCase();
  if (n.includes('dispens')) return 'dispensing';
  if (n.includes('wet gran')) return 'wet_granulation';
  if (n.includes('dry gran')) return 'dry_granulation';
  if (n.includes('dry')) return 'drying';
  if (n.includes('mix')) return 'mixing';
  if (n.includes('compress')) return 'compression';
  if (n.includes('coat')) return 'coating';
  if (n.includes('fill') && dosageForm === 'Capsule') return 'capsule_filling';
  if (n.includes('fill')) return 'filling';
  if (n.includes('pack')) return 'packing';
  return 'process';
}

const ENTRY_TYPE_LABELS: Record<StockEntryType, string> = {
  initial_bulk: 'Bulk Powder Released from Mixing',
  initial_loose: 'Loose Units Released from Mfg',
  capsule_fill_run: 'Capsule Filling Run',
  pack_blisters_stock: '1. Pack Loose Units -> Blisters (Stock)',
  pack_jars_stock: '2. Pack Loose Units -> Jars (Stock)',
  pack_cartons_from_blisters: '3. Pack Blisters -> Unit Cartons (Stock)',
  pack_and_dispatch: '4. Pack Loose Units & Dispatch',
  dispatch_packed: '5. Dispatch Existing Stock',
  wastage: '6. Wastage / Rejection',
  correction: '7. Stock Correction',
  reversal: 'Reversal Entry',
};

export const VirtualBmrDetail: React.FC<VirtualBmrDetailProps> = ({ batch, onBack }) => {
  const { canEnterProductionData, isAdmin } = useAuth();
  const {
    stageConfigs,
    materialLots,
    settings,
    serverTimeOffsetMs,
    fetchBatchDetails,
    saveBatchStage,
    markStageNotRequired,
    recordCapsuleFillRun,
    addStockEntry,
    reverseStockEntry,
    closeBatchManually,
    correctLockedStageField,
    changeBatchStatus,
    recordBatchIdleReason,
  } = useAppState();

  const [stages, setStages] = useState<BatchStageRecord[]>([]);
  const [corrections, setCorrections] = useState<StageCorrection[]>([]);
  const [statusHistory, setStatusHistory] = useState<BatchStatusHistory[]>([]);
  const [stockEntries, setStockEntries] = useState<StockLedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Stage Draft State (NO date or time inputs)
  const [stageDataDraft, setStageDataDraft] = useState<Record<string, unknown>>({});
  const [dispensingRows, setDispensingRows] = useState<DispensingMaterialRow[]>([]);
  const [showFefoPicker, setShowFefoPicker] = useState(false);

  // Capsule Filling Run Inputs
  const [fillWeightMgInput, setFillWeightMgInput] = useState<string>(
    String(batch.unitWeightMg || parseUnitWeightMg(batch.unitSize, 500)),
  );
  const [powderUsedInput, setPowderUsedInput] = useState<string>('');
  const [capsulesFilledInput, setCapsulesFilledInput] = useState<string>('');
  const [fillRunNote, setFillRunNote] = useState<string>('');

  // Stock & Packing Form State
  const now = new Date(Date.now() + serverTimeOffsetMs);
  const defaultDateStr = formatDateDdMmmYyyy(now);
  const [stockAction, setStockAction] = useState<StockEntryType>('pack_blisters_stock');
  const [stockDate, setStockDate] = useState<string>(defaultDateStr);
  const [stockQty, setStockQty] = useState<string>('');
  const [stockBlisterSize, setStockBlisterSize] = useState<number>(10);
  const [stockUnitsPerJar, setStockUnitsPerJar] = useState<string>('30');
  const [stockBlistersPerCarton, setStockBlistersPerCarton] = useState<string>('2');
  const [stockDispatchFormat, setStockDispatchFormat] = useState<'jars' | 'blisters' | 'unitCartons' | 'looseUnits'>('jars');
  const [stockTargetType, setStockTargetType] = useState<StockBalanceType>('looseUnits');
  const [stockDeltaDir, setStockDeltaDir] = useState<1 | -1>(1);
  const [stockSpecKey, setStockSpecKey] = useState<string>('');
  const [stockOrderNote, setStockOrderNote] = useState<string>('');
  const [stockReason, setStockReason] = useState<string>('');
  const [stockError, setStockError] = useState<string | null>(null);

  // Modals
  const [idleInput, setIdleInput] = useState(batch.idleReason || '');
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [targetStatus, setTargetStatus] = useState<BatchStatus>(batch.status);
  const [statusReason, setStatusReason] = useState('');

  const [reverseTarget, setReverseTarget] = useState<StockLedgerEntry | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const [showManualCloseModal, setShowManualCloseModal] = useState(false);
  const [manualCloseReason, setManualCloseReason] = useState('');

  const [correctionTarget, setCorrectionTarget] = useState<{
    stage: BatchStageRecord;
    fieldKey: string;
    fieldLabel: string;
    oldValue: string;
  } | null>(null);
  const [corrNewValue, setCorrNewValue] = useState('');
  const [corrReason, setCorrReason] = useState('');

  const loadDetails = useCallback(async () => {
    setLoading(true);
    try {
      const details = await fetchBatchDetails(batch.id);
      setStages(details.stages);
      setCorrections(details.corrections);
      setStatusHistory(details.statusHistory);
      setStockEntries(details.stockEntries);
      setSelectedStageId((prev) => {
        if (prev && details.stages.some((s) => s.id === prev)) return prev;
        const current =
          details.stages.find((s) => s.status === 'In Progress') ||
          details.stages.find((s) => s.status === 'Pending') ||
          details.stages[0];
        return current ? current.id : null;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Virtual BMR stages');
    } finally {
      setLoading(false);
    }
  }, [batch.id, fetchBatchDetails]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  const selectedStage = useMemo(
    () => stages.find((s) => s.id === selectedStageId) || stages[0] || null,
    [stages, selectedStageId],
  );

  const stageDef = useMemo(() => {
    if (!selectedStage) return null;
    const defs = stageConfigs[batch.dosageForm] || [];
    return defs.find((d) => d.order === selectedStage.stageOrder || d.name === selectedStage.stageName) || null;
  }, [selectedStage, stageConfigs, batch.dosageForm]);

  const sType = resolveStageType(selectedStage, batch.dosageForm, stageDef?.stageType);

  useEffect(() => {
    if (!selectedStage) return;
    const sd = { ...(selectedStage.stageData || {}) };
    if (sType === 'compression' && sd.tabletWeightMg === undefined) {
      sd.tabletWeightMg = batch.unitWeightMg || parseUnitWeightMg(batch.unitSize, 1000);
    }
    setStageDataDraft(sd);
    const savedRows = Array.isArray(sd.dispensingRows) ? (sd.dispensingRows as DispensingMaterialRow[]) : [];
    setDispensingRows(
      savedRows.length > 0
        ? savedRows
        : [{ materialName: '', grn: '', qcNo: '', lotId: '', requiredQty: 0, issuedQty: 0, unit: 'kg' }],
    );
    setShowFefoPicker(savedRows.length > 0);
  }, [selectedStage, sType, batch.unitWeightMg, batch.unitSize]);

  // Available FEFO QC-Pass lots (excludes ended and pre-October lots unless reopened)
  const fefoApprovedLots = useMemo(() => {
    return materialLots
      .filter((l) => l.qcStatus === 'Pass' && l.qtyBalance > 0 && !isMaterialLotEnded(l))
      .sort((a, b) => {
        if (!a.expDate && !b.expDate) return 0;
        if (!a.expDate) return 1;
        if (!b.expDate) return -1;
        return a.expDate.localeCompare(b.expDate);
      });
  }, [materialLots]);

  const idleDays = batch.lastActivityIso ? daysBetween(batch.lastActivityIso, now) : 0;
  // Idle alert ONLY for active manufacturing stages ('Active'), NOT Manufactured stock
  const requiresIdleReason = batch.status === 'Active' && idleDays >= settings.idleBatchDays && !batch.idleReason?.trim();

  // Stage Reference Lookup for Live Calculations
  const mixingStage = useMemo(
    () => stages.find((s) => resolveStageType(s, batch.dosageForm) === 'mixing'),
    [stages, batch.dosageForm],
  );
  const compressionStage = useMemo(
    () => stages.find((s) => resolveStageType(s, batch.dosageForm) === 'compression'),
    [stages, batch.dosageForm],
  );

  const liveMixingMetrics = useMemo(() => {
    if (sType !== 'mixing') return null;
    const rawOut = isLiquidDosageForm(batch.dosageForm)
      ? Number(stageDataDraft.volumeAfterMixing ?? 0)
      : Number(stageDataDraft.weightAfterMixing ?? 0);
    if (!Number.isFinite(rawOut) || rawOut <= 0) return null;
    return calcMixingMetrics(batch.batchSize, rawOut);
  }, [sType, batch.dosageForm, batch.batchSize, stageDataDraft]);

  const liveCompressionMetrics = useMemo(() => {
    if (sType !== 'compression') return null;
    const weightBeforeKg =
      Number(mixingStage?.stageData?.weightAfterMixing ?? stageDataDraft.weightBeforeKg ?? batch.batchSize) ||
      batch.batchSize;
    const tabletWeightMg = Number(
      stageDataDraft.tabletWeightMg || batch.unitWeightMg || parseUnitWeightMg(batch.unitSize, 1000),
    );
    const compressedWeightKg = Number(stageDataDraft.compressedWeightKg || 0);
    if (compressedWeightKg <= 0 || tabletWeightMg <= 0) return null;
    return {
      weightBeforeKg,
      tabletWeightMg,
      ...calcCompressionMetrics({
        batchSizeKg: batch.batchSize,
        weightBeforeKg,
        tabletWeightMg,
        compressedWeightKg,
      }),
    };
  }, [sType, mixingStage, batch.batchSize, batch.unitWeightMg, batch.unitSize, stageDataDraft]);

  const liveCoatingMetrics = useMemo(() => {
    if (sType !== 'coating') return null;
    const compressionWeightKg =
      Number(compressionStage?.stageData?.compressedWeightKg ?? stageDataDraft.compressionWeightKg ?? batch.batchSize) ||
      batch.batchSize;
    const compressionTabletWeightMg = Number(
      compressionStage?.stageData?.tabletWeightMg ?? batch.unitWeightMg ?? parseUnitWeightMg(batch.unitSize, 1000),
    );
    const coatedWeightKg = Number(stageDataDraft.coatedWeightKg || 0);
    if (coatedWeightKg <= 0) return null;
    return {
      compressionWeightKg,
      ...calcCoatingMetrics({
        batchSizeKg: batch.batchSize,
        compressionWeightKg,
        compressionTabletWeightMg,
        coatedWeightKg,
        coatedTabletWeightMg: Number(stageDataDraft.coatedTabletWeightMg || 0) || undefined,
        coatedTabletCount: Number(stageDataDraft.coatedTabletCount || 0) || undefined,
      }),
    };
  }, [sType, compressionStage, batch.batchSize, batch.unitWeightMg, batch.unitSize, stageDataDraft]);

  const handleSaveStage = async (completeStage: boolean) => {
    if (!selectedStage || selectedStage.locked) return;
    setErrorMsg(null);
    setFeedback(null);

    if (requiresIdleReason) {
      setErrorMsg(`Batch has been idle in manufacturing for ${Math.floor(idleDays)} days. Please record an idle reason first.`);
      return;
    }

    const pickedDispensing = dispensingRows.filter((r) => r.lotId && r.issuedQty > 0);
    if (completeStage) {
      if (sType === 'dispensing' && pickedDispensing.length > 0) {
        for (const r of pickedDispensing) {
          const lot = materialLots.find((l) => l.id === r.lotId);
          if (!lot || lot.qcStatus !== 'Pass') {
            setErrorMsg(`Lot ${r.grn} is not QC-Pass and cannot be dispensed.`);
            return;
          }
          if (r.issuedQty > lot.qtyBalance) {
            setErrorMsg(`Issued qty (${r.issuedQty} ${r.unit}) exceeds balance (${lot.qtyBalance} ${lot.unit}) for ${lot.grn}.`);
            return;
          }
        }
      }
      if (sType === 'mixing') {
        const outVal = isLiquidDosageForm(batch.dosageForm)
          ? Number(stageDataDraft.volumeAfterMixing ?? 0)
          : Number(stageDataDraft.weightAfterMixing ?? 0);
        if (!Number.isFinite(outVal) || outVal <= 0) {
          setErrorMsg(
            isLiquidDosageForm(batch.dosageForm)
              ? 'Please enter Volume after mixing (liters).'
              : 'Please enter Weight after mixing (kg).',
          );
          return;
        }
      }
      if (sType === 'compression') {
        const tw = Number(stageDataDraft.tabletWeightMg || 0);
        const cw = Number(stageDataDraft.compressedWeightKg || 0);
        if (!Number.isFinite(tw) || tw <= 0 || !Number.isFinite(cw) || cw <= 0) {
          setErrorMsg('Please enter both Tablet weight (mg) and Weight of compressed tablets (kg).');
          return;
        }
      }
      if (sType === 'coating') {
        const cw = Number(stageDataDraft.coatedWeightKg || 0);
        if (!Number.isFinite(cw) || cw <= 0) {
          setErrorMsg('Please enter Weight after coating (kg).');
          return;
        }
      }
    }

    setSaving(true);
    try {
      const updatedStage: BatchStageRecord = {
        ...selectedStage,
        stageType: sType,
        stageData: { ...stageDataDraft },
      };
      await saveBatchStage({
        batch,
        stage: updatedStage,
        completeStage,
        dispensingRows: sType === 'dispensing' ? pickedDispensing : undefined,
      });
      await loadDetails();
      setFeedback(
        completeStage
          ? `Stage "${selectedStage.stageName}" completed & timestamped automatically.`
          : `Progress saved for "${selectedStage.stageName}".`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save stage');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkOptionalNotRequired = async () => {
    if (!selectedStage || selectedStage.locked) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await markStageNotRequired(batch, selectedStage, 'Not required for this batch');
      await loadDetails();
      setFeedback(`Marked "${selectedStage.stageName}" as Not Required.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to mark stage not required');
    } finally {
      setSaving(false);
    }
  };

  const handleRecordFillRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStage) return;
    setErrorMsg(null);
    setFeedback(null);
    const fillMg = Number(fillWeightMgInput) || batch.unitWeightMg || 500;
    const pKg = Number(powderUsedInput || 0);
    const cCount = Number(capsulesFilledInput || 0);
    if (pKg <= 0 && cCount <= 0) {
      setErrorMsg('Enter either Powder used (kg) or Capsules filled.');
      return;
    }
    setSaving(true);
    try {
      const res = await recordCapsuleFillRun({
        batch,
        stage: selectedStage,
        powderUsedKg: pKg > 0 ? pKg : undefined,
        capsulesFilled: pKg <= 0 && cCount > 0 ? cCount : undefined,
        capsuleFillWeightMg: fillMg,
        note: fillRunNote.trim() || undefined,
      });
      setPowderUsedInput('');
      setCapsulesFilledInput('');
      setFillRunNote('');
      await loadDetails();
      setFeedback(
        `Recorded Filling Run #${res.run.runNumber}: ${res.run.powderUsedKg} kg -> ${res.run.capsulesFilled.toLocaleString()} capsules.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record filling run');
    } finally {
      setSaving(false);
    }
  };

  const handleStockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStockError(null);
    setFeedback(null);
    const qty = Number(stockQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setStockError('Enter a valid quantity > 0.');
      return;
    }
    setSaving(true);
    try {
      await addStockEntry(batch, {
        entryType: stockAction,
        date: stockDate.trim() || defaultDateStr,
        quantity: qty,
        blisterSize: stockBlisterSize,
        unitsPerJar: Number(stockUnitsPerJar) || 30,
        blistersPerCarton: Number(stockBlistersPerCarton) || 2,
        dispatchFormat: stockDispatchFormat,
        stockType: stockTargetType,
        deltaDirection: stockDeltaDir,
        specKey: stockSpecKey.trim() || undefined,
        orderNote: stockOrderNote.trim() || undefined,
        reason: stockReason.trim() || undefined,
      });
      setStockQty('');
      setStockOrderNote('');
      setStockReason('');
      await loadDetails();
      setFeedback(`Stock movement recorded (${ENTRY_TYPE_LABELS[stockAction]}).`);
    } catch (err) {
      setStockError(err instanceof Error ? err.message : 'Stock entry failed');
    } finally {
      setSaving(false);
    }
  };

  const handleReverseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget || !reverseReason.trim()) return;
    setSaving(true);
    setStockError(null);
    try {
      await reverseStockEntry(batch, reverseTarget, reverseReason.trim(), stockDate.trim() || defaultDateStr);
      setReverseTarget(null);
      setReverseReason('');
      await loadDetails();
      setFeedback('Stock entry reversed with audit trail.');
    } catch (err) {
      setStockError(err instanceof Error ? err.message : 'Reversal failed');
    } finally {
      setSaving(false);
    }
  };

  const handleManualCloseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCloseReason.trim()) return;
    setSaving(true);
    try {
      await closeBatchManually(batch, manualCloseReason.trim());
      setShowManualCloseModal(false);
      setManualCloseReason('');
      await loadDetails();
      setFeedback('Batch manually closed and marked Completed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to close batch');
    } finally {
      setSaving(false);
    }
  };

  const handleIdleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idleInput.trim()) return;
    setSaving(true);
    try {
      await recordBatchIdleReason(batch, idleInput.trim());
      setFeedback('Idle reason recorded and audit-logged.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to log idle reason');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusReason.trim()) return;
    setSaving(true);
    try {
      await changeBatchStatus(batch, targetStatus, statusReason.trim());
      setShowStatusModal(false);
      setStatusReason('');
      await loadDetails();
      setFeedback(`Batch status updated to ${targetStatus}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Status update failed');
    } finally {
      setSaving(false);
    }
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionTarget || !corrNewValue.trim() || !corrReason.trim()) return;
    setSaving(true);
    try {
      await correctLockedStageField({
        batch,
        stage: correctionTarget.stage,
        fieldKey: correctionTarget.fieldKey,
        fieldLabel: correctionTarget.fieldLabel,
        oldValue: correctionTarget.oldValue,
        newValue: corrNewValue.trim(),
        reason: corrReason.trim(),
      });
      setCorrectionTarget(null);
      setCorrNewValue('');
      setCorrReason('');
      await loadDetails();
      setFeedback('GMP correction recorded (original data preserved).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record correction');
    } finally {
      setSaving(false);
    }
  };

  // Capsule unfilled calculations
  const capsuleFillMg = Number(fillWeightMgInput) || batch.unitWeightMg || 500;
  const remainingBulkKg =
    batch.stockSummary?.bulkPowderKg ??
    (Number(mixingStage?.stageData?.weightAfterMixing ?? batch.batchSize) || batch.batchSize);
  const remainingCapsuleEq =
    capsuleFillMg > 0 ? Math.round((remainingBulkKg * 1_000_000) / capsuleFillMg) : 0;
  const fillRuns: CapsuleFillRun[] = Array.isArray(selectedStage?.stageData?.fillRuns)
    ? (selectedStage!.stageData.fillRuns as CapsuleFillRun[])
    : [];
  const fillRunPreview = useMemo(() => {
    const p = Number(powderUsedInput || 0);
    const c = Number(capsulesFilledInput || 0);
    if (p <= 0 && c <= 0) return null;
    return calcCapsuleFillRun({
      capsuleFillWeightMg: capsuleFillMg,
      powderUsedKg: p > 0 ? p : undefined,
      capsulesFilled: p <= 0 && c > 0 ? c : undefined,
    });
  }, [capsuleFillMg, powderUsedInput, capsulesFilledInput]);

  const showStockAndPackingPanel =
    supportsStockTracking(batch.dosageForm) &&
    (batch.status === 'Manufactured' || batch.status === 'Completed' || Boolean(batch.stockSummary));

  const stockSummary = batch.stockSummary;

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 rounded-xl hover:bg-slate-50 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Production Hall
        </button>

        {canEnterProductionData && (
          <div className="flex items-center gap-2">
            {isAdmin && batch.status === 'Manufactured' && (
              <button
                type="button"
                onClick={() => setShowManualCloseModal(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 px-3.5 py-2.5 rounded-xl cursor-pointer"
              >
                Close Batch Manually
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setTargetStatus(batch.status);
                setShowStatusModal(true);
              }}
              className="inline-flex items-center gap-2 text-xs font-semibold text-white bg-[#16a34a] hover:bg-emerald-700 px-4 py-2.5 rounded-xl cursor-pointer"
            >
              Change Status
            </button>
          </div>
        )}
      </div>

      {/* Batch Header Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-[#0b1740] text-white">
              {batch.bmrNo}
            </span>
            {batch.isTrial && (
              <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800">
                TRIAL
              </span>
            )}
            <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              Batch: {batch.batchNo}
            </span>
            <span
              className={`text-xs font-bold px-2.5 py-1 rounded-lg ${
                batch.status === 'Completed'
                  ? 'bg-emerald-100 text-emerald-800'
                  : batch.status === 'Manufactured'
                    ? 'bg-teal-100 text-teal-800'
                    : batch.status === 'On Hold' || batch.status === 'Quarantine'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-blue-100 text-blue-800'
              }`}
            >
              {batch.status}
            </span>
          </div>
          <h2 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-white">{batch.productName}</h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {batch.dosageForm} &bull; Batch Size:{' '}
            <span className="font-mono font-semibold">
              {batch.batchSize} {batch.batchUnit}
            </span>
            {batch.unitWeightMg ? ` • Unit Wt: ${batch.unitWeightMg} mg` : ''}
            {batch.packConfig ? ` • Pack: ${batch.packConfig}` : ''}
          </p>
        </div>

        {/* Circular Progress */}
        <div className="flex items-center gap-4 shrink-0">
          <div className="text-right">
            <p className="text-xs text-slate-500 dark:text-slate-400">Stages Completed</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {batch.completedStages} / {batch.totalStages}
            </p>
          </div>
          <div className="relative w-16 h-16">
            <svg viewBox="0 0 64 64" className="w-full h-full -rotate-90">
              <circle cx="32" cy="32" r="26" fill="none" stroke="#e2e8f0" strokeWidth="6" className="dark:stroke-slate-800" />
              <circle
                cx="32"
                cy="32"
                r="26"
                fill="none"
                stroke="#16a34a"
                strokeWidth="6"
                strokeDasharray={`${(batch.progressPercent / 100) * 163.36} 163.36`}
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center text-xs font-bold font-mono text-slate-900 dark:text-white">
              {batch.progressPercent}%
            </div>
          </div>
        </div>
      </div>

      {/* Idle > 2 Days Mandatory Reason Banner (Manufacturing stages only) */}
      {(requiresIdleReason || batch.idleReason) && (
        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-2xl p-4">
          <div className="flex items-start gap-3">
            <Clock className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-bold text-rose-900 dark:text-rose-200">
                {requiresIdleReason
                  ? `Manufacturing Idle Alert: No activity for ${Math.floor(idleDays)} days (Threshold: ${settings.idleBatchDays} days)`
                  : 'Recorded Idle / Hold Reason'}
              </p>
              {batch.idleReason && (
                <p className="text-xs text-rose-800 dark:text-rose-300 mt-1">Logged Reason: {batch.idleReason}</p>
              )}
              {requiresIdleReason && canEnterProductionData && (
                <form onSubmit={handleIdleSubmit} className="mt-3 flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={idleInput}
                    onChange={(e) => setIdleInput(e.target.value)}
                    placeholder="Enter mandatory reason for >2-day manufacturing delay..."
                    className="flex-1 min-h-[44px] text-xs px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    required
                  />
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Log Idle Reason
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {!canEnterProductionData && (
        <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
          Read-only view: Only Administrator and Production roles can enter manufacturing stages or stock movements.
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-800 dark:text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Split: Left Stage Stepper + Right Stage Form + Stock Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Stage Stepper */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1 mb-2">
            Manufacturing Stages ({batch.dosageForm})
          </h3>
          {loading ? (
            <p className="text-xs text-slate-500 p-2">Loading Virtual BMR stages...</p>
          ) : (
            stages.map((st) => {
              const active = st.id === selectedStage?.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedStageId(st.id)}
                  className={`w-full text-left px-3.5 py-3 rounded-xl border transition-all flex items-center justify-between gap-2 cursor-pointer min-h-[44px] ${
                    active
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-slate-900 dark:text-white'
                      : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-xs font-bold w-5 text-slate-500">{st.stageOrder}.</span>
                    <span className="text-xs font-semibold truncate">{st.stageName}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {st.locked && <Lock className="w-3.5 h-3.5 text-slate-400" />}
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        st.status === 'Completed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : st.status === 'In Progress'
                            ? 'bg-amber-100 text-amber-800'
                            : st.status === 'Not Required'
                              ? 'bg-slate-200 text-slate-600'
                              : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {st.status}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Column: Simplified Stage Form + Stock & Packing + Logs */}
        <div className="lg:col-span-8 space-y-5">
          {selectedStage && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-5">
              {/* Big Stage Question Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Stage {selectedStage.stageOrder} of {batch.totalStages}
                  </p>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                    {selectedStage.locked
                      ? `${selectedStage.stageName} — ${selectedStage.status}`
                      : `Is ${selectedStage.stageName} done?`}
                  </h3>
                  {selectedStage.locked && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 font-mono">
                      Completed on: <strong>{selectedStage.completedAtDisplay || 'Recorded automatically'}</strong> &bull; By:{' '}
                      <strong>{selectedStage.completedBy || '—'}</strong>
                    </p>
                  )}
                </div>

                {!selectedStage.locked && stageDef?.optional && canEnterProductionData && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleMarkOptionalNotRequired}
                    className="min-h-[40px] text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 px-3.5 py-2 rounded-xl cursor-pointer"
                  >
                    Not required
                  </button>
                )}
              </div>

              {/* STAGE-SPECIFIC BODY */}
              {sType === 'dispensing' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setShowFefoPicker((v) => !v)}
                      className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {showFefoPicker ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      Optional: Issue QC-Pass FEFO Raw Material Lots ({dispensingRows.filter((r) => r.lotId).length} linked)
                    </button>
                    {showFefoPicker && !selectedStage.locked && canEnterProductionData && (
                      <button
                        type="button"
                        onClick={() =>
                          setDispensingRows((prev) => [
                            ...prev,
                            { materialName: '', grn: '', qcNo: '', lotId: '', requiredQty: 0, issuedQty: 0, unit: 'kg' },
                          ])
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Row
                      </button>
                    )}
                  </div>

                  {showFefoPicker && (
                    <div className="space-y-2.5">
                      {dispensingRows.map((row, idx) => (
                        <div
                          key={idx}
                          className="grid grid-cols-1 md:grid-cols-12 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700"
                        >
                          <div className="md:col-span-6">
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                              QC-Pass FEFO Lot (GRN &bull; Material &bull; Bal)
                            </label>
                            <select
                              value={row.lotId}
                              disabled={selectedStage.locked || !canEnterProductionData}
                              onChange={(e) => {
                                const picked = fefoApprovedLots.find((l) => l.id === e.target.value);
                                setDispensingRows((prev) =>
                                  prev.map((item, rIdx) =>
                                    rIdx === idx
                                      ? picked
                                        ? {
                                            ...item,
                                            lotId: picked.id,
                                            materialName: picked.materialName,
                                            grn: picked.grn,
                                            qcNo: picked.qcNo || 'QC-PASS',
                                            unit: picked.unit || 'kg',
                                          }
                                        : { ...item, lotId: '', materialName: '', grn: '', qcNo: '' }
                                      : item,
                                  ),
                                );
                              }}
                              className="w-full min-h-[40px] text-xs px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                            >
                              <option value="">Select lot (optional)...</option>
                              {fefoApprovedLots.slice(0, 120).map((lot) => (
                                <option key={lot.id} value={lot.id}>
                                  {lot.grn} | {lot.materialName} | Bal: {lot.qtyBalance} {lot.unit}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="md:col-span-3">
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">Issued ({row.unit})</label>
                            <input
                              type="number"
                              step="0.001"
                              disabled={selectedStage.locked || !canEnterProductionData}
                              value={row.issuedQty}
                              onChange={(e) =>
                                setDispensingRows((prev) =>
                                  prev.map((item, rIdx) => (rIdx === idx ? { ...item, issuedQty: Number(e.target.value) } : item)),
                                )
                              }
                              className="w-full min-h-[40px] text-xs font-mono px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                          </div>
                          <div className="md:col-span-3 flex items-end pb-2">
                            <span className="text-[11px] font-mono text-slate-500 truncate">QC: {row.qcNo || '—'}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {sType === 'mixing' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      {isLiquidDosageForm(batch.dosageForm) ? 'Volume after mixing (liters) *' : 'Weight after mixing (kg) *'}
                    </label>
                    <input
                      type="number"
                      step="any"
                      disabled={selectedStage.locked || !canEnterProductionData}
                      value={String(
                        isLiquidDosageForm(batch.dosageForm)
                          ? stageDataDraft.volumeAfterMixing ?? ''
                          : stageDataDraft.weightAfterMixing ?? '',
                      )}
                      onChange={(e) => {
                        const key = isLiquidDosageForm(batch.dosageForm) ? 'volumeAfterMixing' : 'weightAfterMixing';
                        setStageDataDraft((prev) => ({ ...prev, [key]: e.target.value }));
                      }}
                      placeholder={`Batch size: ${batch.batchSize} ${batch.batchUnit}`}
                      className="w-full max-w-sm min-h-[44px] text-sm font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>

                  {liveMixingMetrics && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs">
                      <div>
                        <p className="text-slate-500">Output After Mixing</p>
                        <p className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                          {liveMixingMetrics.outputQty} {batch.batchUnit}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Mixing Loss</p>
                        <p className="font-mono font-bold text-amber-700 text-sm">
                          {liveMixingMetrics.lossQty} {batch.batchUnit} ({liveMixingMetrics.lossPct}%)
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Mixing Yield</p>
                        <p className="font-mono font-bold text-emerald-700 text-sm">{liveMixingMetrics.yieldPct}%</p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {sType === 'compression' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Tablet weight (mg) *
                        </label>
                        {selectedStage.locked && canEnterProductionData && (
                          <button
                            type="button"
                            onClick={() =>
                              setCorrectionTarget({
                                stage: selectedStage,
                                fieldKey: 'tabletWeightMg',
                                fieldLabel: 'Tablet weight (mg)',
                                oldValue: String(stageDataDraft.tabletWeightMg || '—'),
                              })
                            }
                            className="text-[10px] font-semibold text-blue-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <Edit3 className="w-2.5 h-2.5" /> Correct
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="any"
                        disabled={selectedStage.locked || !canEnterProductionData}
                        value={String(stageDataDraft.tabletWeightMg ?? '')}
                        onChange={(e) => setStageDataDraft((prev) => ({ ...prev, tabletWeightMg: e.target.value }))}
                        className="w-full min-h-[44px] text-sm font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Weight of compressed tablets (kg) *
                        </label>
                        {selectedStage.locked && canEnterProductionData && (
                          <button
                            type="button"
                            onClick={() =>
                              setCorrectionTarget({
                                stage: selectedStage,
                                fieldKey: 'compressedWeightKg',
                                fieldLabel: 'Weight of compressed tablets (kg)',
                                oldValue: String(stageDataDraft.compressedWeightKg || '—'),
                              })
                            }
                            className="text-[10px] font-semibold text-blue-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <Edit3 className="w-2.5 h-2.5" /> Correct
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="any"
                        disabled={selectedStage.locked || !canEnterProductionData}
                        value={String(stageDataDraft.compressedWeightKg ?? '')}
                        onChange={(e) => setStageDataDraft((prev) => ({ ...prev, compressedWeightKg: e.target.value }))}
                        placeholder="e.g. 68.5"
                        className="w-full min-h-[44px] text-sm font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>
                  </div>

                  {liveCompressionMetrics && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs">
                      <div>
                        <p className="text-slate-500">Tablets Produced</p>
                        <p className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                          {liveCompressionMetrics.tabletsProduced.toLocaleString()}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Stage Yield (vs {liveCompressionMetrics.weightBeforeKg} kg)</p>
                        <p className="font-mono font-bold text-emerald-700 text-sm">{liveCompressionMetrics.stageYieldPct}%</p>
                      </div>
                      <div>
                        <p className="text-slate-500">Compression Loss</p>
                        <p className="font-mono font-bold text-amber-700 text-sm">
                          {liveCompressionMetrics.lossKg} kg ({liveCompressionMetrics.lossPct}%)
                        </p>
                        <p className="text-[10px] text-slate-500">
                          Wastage: {liveCompressionMetrics.wastageTablets.toLocaleString()} tablets
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Overall Yield (vs {batch.batchSize} kg)</p>
                        <p className="font-mono font-bold text-blue-700 dark:text-blue-300 text-sm">
                          {liveCompressionMetrics.overallYieldPct}%
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {sType === 'coating' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Weight after coating (kg) *
                      </label>
                      <input
                        type="number"
                        step="any"
                        disabled={selectedStage.locked || !canEnterProductionData}
                        value={String(stageDataDraft.coatedWeightKg ?? '')}
                        onChange={(e) => setStageDataDraft((prev) => ({ ...prev, coatedWeightKg: e.target.value }))}
                        placeholder="e.g. 68"
                        className="w-full min-h-[44px] text-sm font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Coated tablet weight (mg, optional)
                      </label>
                      <input
                        type="number"
                        step="any"
                        disabled={selectedStage.locked || !canEnterProductionData}
                        value={String(stageDataDraft.coatedTabletWeightMg ?? '')}
                        onChange={(e) => setStageDataDraft((prev) => ({ ...prev, coatedTabletWeightMg: e.target.value }))}
                        placeholder={`Default: ${compressionStage?.stageData?.tabletWeightMg ?? batch.unitWeightMg ?? 1000}`}
                        className="w-full min-h-[44px] text-sm font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Tablet count (optional)
                      </label>
                      <input
                        type="number"
                        step="1"
                        disabled={selectedStage.locked || !canEnterProductionData}
                        value={String(stageDataDraft.coatedTabletCount ?? '')}
                        onChange={(e) => setStageDataDraft((prev) => ({ ...prev, coatedTabletCount: e.target.value }))}
                        placeholder="If counted directly"
                        className="w-full min-h-[44px] text-sm font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>
                  </div>

                  {liveCoatingMetrics && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs">
                      <div>
                        <p className="text-slate-500">Coating Yield (vs {liveCoatingMetrics.compressionWeightKg} kg)</p>
                        <p className="font-mono font-bold text-emerald-700 text-sm">{liveCoatingMetrics.coatingYieldPct}%</p>
                      </div>
                      <div>
                        <p className="text-slate-500">Coating Loss / Gain</p>
                        <p className="font-mono font-bold text-amber-700 text-sm">
                          {liveCoatingMetrics.lossKg} kg ({liveCoatingMetrics.lossPct}%)
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Coated Tablets</p>
                        <p className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                          {liveCoatingMetrics.coatedTablets.toLocaleString()}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Overall Yield (vs {batch.batchSize} kg)</p>
                        <p className="font-mono font-bold text-blue-700 dark:text-blue-300 text-sm">
                          {liveCoatingMetrics.overallYieldPct}%
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {sType === 'capsule_filling' && (
                <div className="space-y-4">
                  {/* Live Powder Unfilled Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs">
                    <div>
                      <p className="text-slate-500">Powder Still Unfilled</p>
                      <p className="font-mono font-bold text-teal-800 dark:text-teal-300 text-sm">
                        {remainingBulkKg} kg
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Capsule Equivalent Remaining</p>
                      <p className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                        {remainingCapsuleEq.toLocaleString()} capsules ({capsuleFillMg} mg)
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Total Filled Across {fillRuns.length} Run(s)</p>
                      <p className="font-mono font-bold text-emerald-700 text-sm">
                        {fillRuns.reduce((s, r) => s + r.capsulesFilled, 0).toLocaleString()} capsules
                      </p>
                    </div>
                  </div>

                  {!selectedStage.locked && canEnterProductionData && (
                    <form onSubmit={handleRecordFillRun} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                      <p className="text-xs font-bold text-slate-900 dark:text-white">Record Capsule Filling Run</p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            Capsule fill weight (mg)
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={fillWeightMgInput}
                            onChange={(e) => setFillWeightMgInput(e.target.value)}
                            className="w-full min-h-[42px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            Powder used (kg)
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={powderUsedInput}
                            onChange={(e) => {
                              setPowderUsedInput(e.target.value);
                              if (e.target.value) setCapsulesFilledInput('');
                            }}
                            placeholder="e.g. 7.5"
                            className="w-full min-h-[42px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            OR Capsules filled (count)
                          </label>
                          <input
                            type="number"
                            step="1"
                            value={capsulesFilledInput}
                            onChange={(e) => {
                              setCapsulesFilledInput(e.target.value);
                              if (e.target.value) setPowderUsedInput('');
                            }}
                            placeholder="e.g. 15000"
                            className="w-full min-h-[42px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                        <input
                          type="text"
                          value={fillRunNote}
                          onChange={(e) => setFillRunNote(e.target.value)}
                          placeholder="Optional run note..."
                          className="flex-1 min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <button
                          type="submit"
                          disabled={saving}
                          className="min-h-[42px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          Record Filling Run
                        </button>
                      </div>
                      {fillRunPreview && (
                        <p className="text-xs font-mono text-teal-800 dark:text-teal-300">
                          Preview: {fillRunPreview.powderUsedKg} kg ={' '}
                          <strong>{fillRunPreview.capsulesFilled.toLocaleString()} capsules</strong> (Remaining unfilled:{' '}
                          {Math.max(0, Number((remainingBulkKg - fillRunPreview.powderUsedKg).toFixed(4)))} kg)
                        </p>
                      )}
                    </form>
                  )}

                  {fillRuns.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Filling Runs Log</p>
                      {fillRuns.map((run) => (
                        <div
                          key={run.id}
                          className="text-xs px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2"
                        >
                          <span>
                            <strong>Run #{run.runNumber}</strong> &bull; {run.powderUsedKg} kg &rarr;{' '}
                            <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                              {run.capsulesFilled.toLocaleString()} capsules
                            </strong>{' '}
                            ({run.fillWeightMg} mg)
                            {run.note ? ` • ${run.note}` : ''}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {run.recordedAtDisplay} ({run.recordedBy})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Optional Note for every stage */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Optional Note
                </label>
                <input
                  type="text"
                  disabled={selectedStage.locked || !canEnterProductionData}
                  value={String(stageDataDraft.note ?? '')}
                  onChange={(e) => setStageDataDraft((prev) => ({ ...prev, note: e.target.value }))}
                  placeholder="Add any operator observation or remark (optional)..."
                  className="w-full min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              {/* Action Buttons */}
              {!selectedStage.locked && canEnterProductionData && (
                <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveStage(false)}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveStage(true)}
                    className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#16a34a] hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    Yes, proceed
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STOCK AND PACKING LEDGER (Tablets & Capsules) */}
          {showStockAndPackingPanel && stockSummary && (
            <div className="bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800 rounded-2xl p-5 shadow-xs space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center">
                    <Boxes className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-slate-900 dark:text-white">Stock and Packing Ledger</h4>
                    <p className="text-xs text-slate-500">
                      Last movement: <span className="font-mono font-semibold">{stockSummary.lastMovementDate || '—'}</span>
                      {stockSummary.closedManually && ` • Closed manually (${stockSummary.closedReason})`}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-slate-500">Total Units Accounted</p>
                  <p className="text-lg font-mono font-bold text-teal-700 dark:text-teal-300">
                    {stockSummary.totalUnitsAccounted.toLocaleString()} units
                  </p>
                </div>
              </div>

              {/* Balances Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                {batch.dosageForm === 'Capsule' && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <p className="text-slate-500">Bulk Powder</p>
                    <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                      {stockSummary.bulkPowderKg} kg
                    </p>
                  </div>
                )}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <p className="text-slate-500">Loose Units</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {stockSummary.looseUnits.toLocaleString()}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <p className="text-slate-500">Blisters</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {formatDetailMapSummary(stockSummary.blisterDetails, 'blisters')}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <p className="text-slate-500">Jars</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {formatDetailMapSummary(stockSummary.jarDetails, 'jars')}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <p className="text-slate-500">Unit Cartons</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {formatDetailMapSummary(stockSummary.cartonDetails, 'cartons')}
                  </p>
                </div>
              </div>

              {/* New Stock Entry Form (Admin & Production only) */}
              {canEnterProductionData && !stockSummary.closedManually && (
                <form onSubmit={handleStockSubmit} className="p-4 rounded-xl bg-teal-50/50 dark:bg-teal-950/25 border border-teal-200/80 dark:border-teal-800 space-y-3">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">Record Stock / Packing Entry</p>
                  {stockError && (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
                      {stockError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Action Type</label>
                      <select
                        value={stockAction}
                        onChange={(e) => {
                          setStockAction(e.target.value as StockEntryType);
                          setStockError(null);
                        }}
                        className="w-full min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="pack_blisters_stock">1. Pack loose units into blisters kept in stock</option>
                        <option value="pack_jars_stock">2. Pack loose units into jars kept in stock</option>
                        <option value="pack_cartons_from_blisters">3. Put blisters into unit cartons</option>
                        <option value="pack_and_dispatch">4. Pack for an order &amp; dispatch in one step</option>
                        <option value="dispatch_packed">5. Dispatch stock already packed</option>
                        <option value="wastage">6. Wastage or rejection</option>
                        <option value="correction">7. Stock correction</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Date</label>
                      <input
                        type="text"
                        value={stockDate}
                        onChange={(e) => setStockDate(e.target.value)}
                        className="w-full min-h-[42px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>

                  {/* Dynamic fields per action */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    {(stockAction === 'pack_blisters_stock' ||
                      stockAction === 'pack_cartons_from_blisters' ||
                      ((stockAction === 'pack_and_dispatch' || stockAction === 'dispatch_packed') &&
                        (stockDispatchFormat === 'blisters' || stockDispatchFormat === 'unitCartons'))) && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Blister Size</label>
                        <select
                          value={stockBlisterSize}
                          onChange={(e) => setStockBlisterSize(Number(e.target.value))}
                          className="w-full min-h-[42px] text-xs font-mono px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          <option value={10}>10 units / blister</option>
                          <option value={20}>20 units / blister</option>
                          <option value={30}>30 units / blister</option>
                        </select>
                      </div>
                    )}

                    {(stockAction === 'pack_jars_stock' ||
                      ((stockAction === 'pack_and_dispatch' || stockAction === 'dispatch_packed') &&
                        stockDispatchFormat === 'jars')) && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Units per Jar</label>
                        <input
                          type="number"
                          step="1"
                          value={stockUnitsPerJar}
                          onChange={(e) => setStockUnitsPerJar(e.target.value)}
                          className="w-full min-h-[42px] text-xs font-mono px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                    )}

                    {(stockAction === 'pack_cartons_from_blisters' ||
                      ((stockAction === 'pack_and_dispatch' || stockAction === 'dispatch_packed') &&
                        stockDispatchFormat === 'unitCartons')) && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Blisters per Carton</label>
                        <input
                          type="number"
                          step="1"
                          value={stockBlistersPerCarton}
                          onChange={(e) => setStockBlistersPerCarton(e.target.value)}
                          className="w-full min-h-[42px] text-xs font-mono px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                    )}

                    {(stockAction === 'pack_and_dispatch' || stockAction === 'dispatch_packed') && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Format</label>
                        <select
                          value={stockDispatchFormat}
                          onChange={(e) => setStockDispatchFormat(e.target.value as typeof stockDispatchFormat)}
                          className="w-full min-h-[42px] text-xs px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          <option value="jars">Jars</option>
                          <option value="blisters">Blisters</option>
                          <option value="unitCartons">Unit Cartons</option>
                          {stockAction === 'dispatch_packed' && <option value="looseUnits">Loose Units</option>}
                        </select>
                      </div>
                    )}

                    {(stockAction === 'wastage' || stockAction === 'correction') && (
                      <>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Stock Type</label>
                          <select
                            value={stockTargetType}
                            onChange={(e) => setStockTargetType(e.target.value as StockBalanceType)}
                            className="w-full min-h-[42px] text-xs px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          >
                            {batch.dosageForm === 'Capsule' && <option value="bulkPowderKg">Bulk Powder (kg)</option>}
                            <option value="looseUnits">Loose Units</option>
                            <option value="blisters">Blisters</option>
                            <option value="jars">Jars</option>
                            <option value="unitCartons">Unit Cartons</option>
                          </select>
                        </div>
                        {stockAction === 'correction' && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Adjustment</label>
                            <select
                              value={stockDeltaDir}
                              onChange={(e) => setStockDeltaDir(Number(e.target.value) as 1 | -1)}
                              className="w-full min-h-[42px] text-xs px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                            >
                              <option value={1}>+ Add</option>
                              <option value={-1}>- Deduct</option>
                            </select>
                          </div>
                        )}
                        {(stockTargetType === 'blisters' || stockTargetType === 'jars' || stockTargetType === 'unitCartons') && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Pack Spec (e.g. 10, 30, 2x10)</label>
                            <input
                              type="text"
                              value={stockSpecKey}
                              onChange={(e) => setStockSpecKey(e.target.value)}
                              placeholder="10 or 30 or 2x10"
                              className="w-full min-h-[42px] text-xs font-mono px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                          </div>
                        )}
                      </>
                    )}

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Quantity *</label>
                      <input
                        type="number"
                        step="any"
                        value={stockQty}
                        onChange={(e) => setStockQty(e.target.value)}
                        required
                        placeholder="Qty"
                        className="w-full min-h-[42px] text-xs font-mono px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={stockOrderNote}
                      onChange={(e) => setStockOrderNote(e.target.value)}
                      placeholder="Optional order or customer note..."
                      className="min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    {(stockAction === 'wastage' || stockAction === 'correction') ? (
                      <input
                        type="text"
                        value={stockReason}
                        onChange={(e) => setStockReason(e.target.value)}
                        required
                        placeholder="Mandatory reason for wastage / correction *"
                        className="min-h-[42px] text-xs px-3 rounded-xl border border-rose-300 bg-white dark:bg-slate-900"
                      />
                    ) : (
                      <div />
                    )}
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={saving}
                      className="min-h-[42px] px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
                    >
                      Record Entry
                    </button>
                  </div>
                </form>
              )}

              {/* Immutable Stock Ledger History */}
              <div className="space-y-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Stock Ledger History ({stockEntries.length} entries &bull; Immutable)
                </h5>
                {stockEntries.length === 0 ? (
                  <p className="text-xs text-slate-500">No ledger movements yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto">
                    {stockEntries.map((entry) => (
                      <div
                        key={entry.id}
                        className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {ENTRY_TYPE_LABELS[entry.entryType] || entry.entryType}{' '}
                            <span className="font-mono text-teal-700 dark:text-teal-300">
                              ({entry.quantity}
                              {entry.specKey ? ` × ${entry.specKey}` : ''})
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {entry.date} &bull; {entry.userName} ({entry.unitsAffected.toLocaleString()} units affected)
                            {entry.orderNote ? ` • Note: ${entry.orderNote}` : ''}
                            {entry.reason ? ` • Reason: ${entry.reason}` : ''}
                          </p>
                        </div>
                        {canEnterProductionData && entry.entryType !== 'reversal' && !stockSummary.closedManually && (
                          <button
                            type="button"
                            onClick={() => setReverseTarget(entry)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:underline shrink-0 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" /> Reverse
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Corrections & Status History Log */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                GMP Corrections Log ({corrections.length})
              </h4>
              {corrections.length === 0 ? (
                <p className="text-xs text-slate-500">No post-lock corrections recorded.</p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {corrections.map((c) => (
                    <div key={c.id} className="text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {c.stageName} &rarr; {c.field}
                      </p>
                      <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                        Old: &ldquo;{c.oldValue}&rdquo; &rarr; New: &ldquo;{c.newValue}&rdquo;
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">Reason: {c.reason} ({c.userEmail})</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                Batch Status History ({statusHistory.length})
              </h4>
              {statusHistory.length === 0 ? (
                <p className="text-xs text-slate-500">Initial status: {batch.status}.</p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {statusHistory.map((h) => (
                    <div key={h.id} className="text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {h.fromStatus} &rarr; {h.toStatus}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">Reason: {h.reason} ({h.userEmail})</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Reverse Stock Entry Modal */}
      {reverseTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleReverseSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Reverse Stock Ledger Entry</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Original entries are never deleted. A compensating reversal entry will be added for{' '}
              <strong>{ENTRY_TYPE_LABELS[reverseTarget.entryType]}</strong> ({reverseTarget.quantity}).
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Reversal Reason *</label>
              <textarea
                rows={3}
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                required
                placeholder="Explain why this movement is being reversed..."
                className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setReverseTarget(null);
                  setReverseReason('');
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer">
                Record Reversal
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Admin Manual Close Modal */}
      {showManualCloseModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleManualCloseSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Close Batch Manually (Admin)</h3>
            <p className="text-xs text-slate-500">
              Closes remaining stock tracking and transitions {batch.bmrNo} to Completed.
            </p>
            <textarea
              rows={3}
              value={manualCloseReason}
              onChange={(e) => setManualCloseReason(e.target.value)}
              required
              placeholder="Mandatory reason for closing batch manually..."
              className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowManualCloseModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#16a34a] text-white text-xs font-semibold">
                Confirm Close
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Status Change Modal */}
      {showStatusModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleStatusChange}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center gap-2">
              <PackageCheck className="w-5 h-5 text-emerald-600" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Update Batch Status</h3>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">New Status</label>
              <select
                value={targetStatus}
                onChange={(e) => setTargetStatus(e.target.value as BatchStatus)}
                className="w-full min-h-[44px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="Active">Active</option>
                <option value="Manufactured">Manufactured (In Stock)</option>
                <option value="On Hold">On Hold</option>
                <option value="Quarantine">Quarantine</option>
                <option value="Completed">Completed</option>
                <option value="Void">Void (Retire BMR)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Reason (Audit-Logged) *</label>
              <textarea
                rows={3}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                required
                placeholder="Enter justification for status transition..."
                className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowStatusModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[#16a34a] text-white text-xs font-semibold cursor-pointer"
              >
                Save Status
              </button>
            </div>
          </form>
        </div>
      )}

      {/* GMP Correction Modal */}
      {correctionTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCorrectionSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">GMP Locked Stage Correction</h3>
            <p className="text-xs text-slate-500">
              Original value for <strong>{correctionTarget.fieldLabel}</strong> ({correctionTarget.oldValue}) will be preserved permanently.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Corrected Value *</label>
              <input
                type="text"
                value={corrNewValue}
                onChange={(e) => setCorrNewValue(e.target.value)}
                required
                className="w-full min-h-[44px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Reason for Correction *</label>
              <textarea
                rows={3}
                value={corrReason}
                onChange={(e) => setCorrReason(e.target.value)}
                required
                className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCorrectionTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold">
                Append Correction
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
