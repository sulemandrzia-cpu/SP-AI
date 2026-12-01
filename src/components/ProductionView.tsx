import React, { useMemo, useState } from 'react';
import {
  Factory,
  Plus,
  Download,
  CheckCircle2,
  AlertTriangle,
  Boxes,
  ArrowRight,
  CheckSquare,
  Square,
  FlaskConical,
} from 'lucide-react';
import { useAppState } from '../contexts/AppStateContext';
import { useAuth } from '../contexts/AuthContext';
import type { BatchRecord, DosageForm } from '../types/spai';
import { formatDetailMapSummary, hasRemainingStock } from '../utils/batchCalculations';
import { daysBetween, formatDateDdMmmYyyy } from '../utils/formatters';
import { exportMonthlyProductionExcel } from '../utils/exporters';
import { VirtualBmrDetail } from './VirtualBmrDetail';

interface ProductionViewProps {
  initialBatchId?: string | null;
}

const DOSAGE_FORMS: DosageForm[] = ['Tablet', 'Capsule', 'Sachet', 'Syrup', 'Lotion', 'Drops', 'Balm'];

function defaultUnitWeightForForm(df: DosageForm, productName: string): number {
  const lower = productName.toLowerCase();
  if (lower.includes('zamicare')) return 1000;
  if (lower.includes('hnd3')) return 500;
  if (df === 'Tablet') return 1000;
  if (df === 'Capsule') return 500;
  return 0;
}

export const ProductionView: React.FC<ProductionViewProps> = ({ initialBatchId }) => {
  const { canEnterProductionData } = useAuth();
  const {
    batches,
    nextRealBmrSlot,
    nextTrialBmrNo,
    bmrTemplates,
    productionTasks,
    settings,
    serverTimeOffsetMs,
    suggestNextBatchNo,
    createBatch,
    addProductionTask,
    toggleProductionTask,
  } = useAppState();

  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(initialBatchId || null);
  const [activeTab, setActiveTab] = useState<'in-process' | 'stock' | 'all' | 'tasks'>('in-process');
  const [showNewModal, setShowNewModal] = useState(false);

  // New Batch Modal State
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(bmrTemplates[0]?.id || '');
  const [productName, setProductName] = useState(bmrTemplates[0]?.productName || 'Kufsin Syrup 120 ml');
  const [dosageForm, setDosageForm] = useState<DosageForm>(bmrTemplates[0]?.dosageForm || 'Syrup');
  const [batchSize, setBatchSize] = useState(String(bmrTemplates[0]?.batchSize || 500));
  const [batchUnit, setBatchUnit] = useState(bmrTemplates[0]?.batchUnit || 'liters');
  const [unitWeightMg, setUnitWeightMg] = useState<string>(() => {
    const t = bmrTemplates[0];
    if (t && t.unitSizeUnit.toLowerCase() === 'mg') return String(t.unitSize);
    return String(defaultUnitWeightForForm(bmrTemplates[0]?.dosageForm || 'Syrup', bmrTemplates[0]?.productName || ''));
  });
  const [packConfig, setPackConfig] = useState(bmrTemplates[0]?.packConfig || '4,166 bottles × 120 ml');
  const [batchNoInput, setBatchNoInput] = useState(() => suggestNextBatchNo(bmrTemplates[0]?.productName || 'Kufsin Syrup 120 ml').suggested);
  const [batchOverrideReason, setBatchOverrideReason] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Daily Task Input
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskBatchId, setNewTaskBatchId] = useState('');

  const selectedBatch: BatchRecord | null = useMemo(
    () => (selectedBatchId ? batches.find((b) => b.id === selectedBatchId) || null : null),
    [batches, selectedBatchId],
  );

  const nextBmrDisplay = settings.trialMode ? nextTrialBmrNo : nextRealBmrSlot.bmrNo;
  const suggestedForProduct = suggestNextBatchNo(productName);
  const isBatchOverridden = batchNoInput.trim() !== suggestedForProduct.suggested;

  const now = new Date(Date.now() + serverTimeOffsetMs);

  const stockBatches = useMemo(
    () => batches.filter((b) => b.status === 'Manufactured' || hasRemainingStock(b)),
    [batches],
  );

  const filteredBatches = useMemo(() => {
    if (activeTab === 'in-process') {
      return batches.filter(
        (b) =>
          b.status === 'Active' ||
          b.status === 'Manufactured' ||
          b.status === 'Intermediate Stock' ||
          b.status === 'On Hold' ||
          b.status === 'Quarantine',
      );
    }
    if (activeTab === 'stock') {
      return stockBatches;
    }
    return batches;
  }, [batches, stockBatches, activeTab]);

  const handleSelectTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = bmrTemplates.find((t) => t.id === tplId);
    if (tpl) {
      setProductName(tpl.productName);
      setDosageForm(tpl.dosageForm);
      setBatchSize(String(tpl.batchSize));
      setBatchUnit(tpl.batchUnit);
      setPackConfig(tpl.packConfig);
      setBatchNoInput(suggestNextBatchNo(tpl.productName).suggested);
      if (tpl.unitSizeUnit.toLowerCase() === 'mg' && tpl.unitSize > 0) {
        setUnitWeightMg(String(tpl.unitSize));
      } else {
        setUnitWeightMg(String(defaultUnitWeightForForm(tpl.dosageForm, tpl.productName)));
      }
    }
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const numSize = Number(batchSize);
    if (!productName.trim() || !batchNoInput.trim() || !Number.isFinite(numSize) || numSize <= 0) {
      setCreateError('Please enter valid product name, batch size > 0, and batch number.');
      return;
    }
    if (isBatchOverridden && !batchOverrideReason.trim()) {
      setCreateError('Please provide a reason for overriding the suggested product batch number.');
      return;
    }
    setCreating(true);
    try {
      const tpl = bmrTemplates.find((t) => t.id === selectedTemplateId);
      const parsedMg = Number(unitWeightMg);
      const created = await createBatch({
        productName: productName.trim(),
        dosageForm,
        batchSize: numSize,
        batchUnit,
        unitSize: parsedMg > 0 ? `${parsedMg} mg` : tpl ? `${tpl.unitSize} ${tpl.unitSizeUnit}` : '',
        unitWeightMg: parsedMg > 0 ? parsedMg : undefined,
        packSize: tpl?.packSize,
        packConfig,
        batchNo: batchNoInput.trim(),
        batchOverrideReason: batchOverrideReason.trim() || undefined,
        template: tpl,
      });
      setShowNewModal(false);
      setSelectedBatchId(created.id);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create batch');
    } finally {
      setCreating(false);
    }
  };

  if (selectedBatch) {
    return <VirtualBmrDetail batch={selectedBatch} onBack={() => setSelectedBatchId(null)} />;
  }

  return (
    <div className="space-y-6">
      {/* Green Production Department Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#16a34a] to-[#0f766e] text-white p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <Factory className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl lg:text-2xl font-bold tracking-tight">Production Hall &amp; Virtual BMRs</h1>
              {settings.trialMode ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950">
                  <FlaskConical className="w-3 h-3" />
                  TRIAL MODE ON
                </span>
              ) : (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/20 text-white">
                  LIVE GO-LIVE ({settings.goLiveDate})
                </span>
              )}
            </div>
            <p className="text-xs lg:text-sm text-emerald-50/90 mt-0.5">
              {settings.trialMode
                ? `Trial batches use ${nextTrialBmrNo} and never advance the real BMR counter (${nextRealBmrSlot.bmrNo}).`
                : `Sequential BMR issuance (Next: ${nextRealBmrSlot.bmrNo}), Automatic Server Timestamps, Yield & Stock Ledger`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => exportMonthlyProductionExcel(batches.filter((b) => !b.isTrial))}
            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 text-white px-3.5 py-2.5 rounded-xl cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export Production Sheet (.xlsx)
          </button>
          {canEnterProductionData && (
            <button
              type="button"
              onClick={() => {
                setBatchNoInput(suggestNextBatchNo(productName).suggested);
                setShowNewModal(true);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-white text-emerald-900 hover:bg-emerald-50 px-4 py-2.5 rounded-xl shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Virtual BMR Batch
            </button>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Manufacturing Active</p>
          <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
            {batches.filter((b) => b.status === 'Active').length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Manufactured &amp; Stock</p>
          <p className="text-2xl font-bold font-mono text-teal-600 mt-1">
            {stockBatches.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Mfg Idle &gt; {settings.idleBatchDays} Days</p>
          <p className="text-2xl font-bold font-mono text-rose-600 mt-1">
            {batches.filter((b) => b.status === 'Active' && b.lastActivityIso && daysBetween(b.lastActivityIso, now) >= settings.idleBatchDays).length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Completed Batches</p>
          <p className="text-2xl font-bold font-mono text-emerald-600 mt-1">
            {batches.filter((b) => b.status === 'Completed').length}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { id: 'in-process', label: 'In-Process Hall' },
          { id: 'stock', label: `Manufactured & Stock (${stockBatches.length})` },
          { id: 'all', label: `All Batches (${batches.length})` },
          { id: 'tasks', label: `Daily Task Manager (${productionTasks.filter((t) => t.status === 'Pending').length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as typeof activeTab)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === t.id
                ? 'bg-[#16a34a] text-white'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'tasks' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Daily Shift Task Checklist</h3>
          {canEnterProductionData && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newTaskTitle.trim()) return;
                const linked = batches.find((b) => b.id === newTaskBatchId);
                await addProductionTask(
                  newTaskTitle.trim(),
                  linked?.id || '',
                  linked?.bmrNo || '',
                  formatDateDdMmmYyyy(now),
                );
                setNewTaskTitle('');
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Add shift task (e.g., Verify Zamicare compression weight)..."
                className="flex-1 min-h-[44px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <select
                value={newTaskBatchId}
                onChange={(e) => setNewTaskBatchId(e.target.value)}
                className="min-h-[44px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">Link batch (optional)</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bmrNo} — {b.productName}
                  </option>
                ))}
              </select>
              <button type="submit" className="min-h-[44px] px-4 rounded-xl bg-[#16a34a] text-white text-xs font-semibold cursor-pointer">
                Add Task
              </button>
            </form>
          )}

          <div className="space-y-2">
            {productionTasks.map((pt) => (
              <div
                key={pt.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700"
              >
                <button
                  type="button"
                  onClick={() => canEnterProductionData && toggleProductionTask(pt)}
                  className="flex items-center gap-3 text-left cursor-pointer"
                >
                  {pt.status === 'Done' ? (
                    <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <span className={`text-xs font-medium ${pt.status === 'Done' ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                    {pt.title}
                  </span>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  {pt.bmrNo && <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">{pt.bmrNo}</span>}
                  <span className="text-[11px] font-mono text-slate-500">{pt.dueDate}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : filteredBatches.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {activeTab === 'stock' ? 'No batches with remaining stock.' : 'No Virtual BMR batches in this view yet.'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {settings.trialMode
              ? 'Trial Mode is ON. Click "New Virtual BMR Batch" to practice safely with TRIAL-001 numbering.'
              : 'Click "New Virtual BMR Batch" to issue the next real BMR number from the register.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredBatches.map((b) => {
            const idleDays = b.lastActivityIso ? daysBetween(b.lastActivityIso, now) : 0;
            const isIdleAlert = b.status === 'Active' && idleDays >= settings.idleBatchDays && !b.idleReason;
            return (
              <div
                key={b.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4 hover:border-emerald-400 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-[#0b1740] text-white">
                        {b.bmrNo}
                      </span>
                      {b.isTrial && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800">
                          TRIAL
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                        b.status === 'Completed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : b.status === 'Manufactured'
                            ? 'bg-teal-100 text-teal-800'
                            : b.status === 'On Hold' || b.status === 'Quarantine'
                              ? 'bg-rose-100 text-rose-800'
                              : b.status === 'Intermediate Stock'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      {b.status}
                    </span>
                  </div>

                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{b.productName}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {b.dosageForm} &bull; Batch <span className="font-mono font-semibold">{b.batchNo}</span> &bull;{' '}
                    <span className="font-mono">
                      {b.batchSize} {b.batchUnit}
                    </span>
                    {b.unitWeightMg ? ` • ${b.unitWeightMg} mg` : ''}
                  </p>

                  {isIdleAlert && (
                    <div className="mt-2.5 p-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Mfg Idle {Math.floor(idleDays)}d — Reason Required
                    </div>
                  )}

                  {b.stockSummary && (
                    <div className="mt-2.5 p-2.5 rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 text-[11px] text-teal-900 dark:text-teal-200 space-y-0.5">
                      <div className="flex items-center justify-between font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <Boxes className="w-3.5 h-3.5" />
                          Stock Accounted
                        </span>
                        <span className="font-mono">{b.stockSummary.totalUnitsAccounted.toLocaleString()} units</span>
                      </div>
                      <p className="text-[10px] text-teal-800 dark:text-teal-300">
                        {b.dosageForm === 'Capsule' ? `Bulk: ${b.stockSummary.bulkPowderKg} kg • ` : ''}
                        Loose: {b.stockSummary.looseUnits.toLocaleString()} &bull; Blisters:{' '}
                        {formatDetailMapSummary(b.stockSummary.blisterDetails, '0')} &bull; Jars:{' '}
                        {formatDetailMapSummary(b.stockSummary.jarDetails, '0')}
                      </p>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-slate-500">
                        Stage {b.completedStages}/{b.totalStages}
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{b.progressPercent}%</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-[#16a34a] rounded-full" style={{ width: `${b.progressPercent}%` }} />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedBatchId(b.id)}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <span>Open Virtual BMR</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* New Batch Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateBatch}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {settings.trialMode ? 'Issue Trial Virtual BMR Batch' : 'Issue New Virtual BMR Batch'}
                </h3>
                <p className="text-xs text-slate-500">
                  {settings.trialMode ? (
                    <>
                      Trial Number: <span className="font-mono font-bold text-amber-700">{nextBmrDisplay}</span>{' '}
                      (Real counter stays at BMR-{nextRealBmrSlot.counterNumber})
                    </>
                  ) : (
                    <>
                      Next Sequential Register BMR No.: <span className="font-mono font-bold text-emerald-700">{nextBmrDisplay}</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {createError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{createError}</div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Load Confirmed BMR Template
              </label>
              <select
                value={selectedTemplateId}
                onChange={(e) => handleSelectTemplate(e.target.value)}
                className="w-full min-h-[44px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {bmrTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.productName} ({t.dosageForm} &bull; {t.batchSize} {t.batchUnit})
                  </option>
                ))}
                <option value="">Custom / Other Product</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Product Name *</label>
                <input
                  type="text"
                  value={productName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setProductName(val);
                    setBatchNoInput(suggestNextBatchNo(val).suggested);
                    if (dosageForm === 'Tablet' || dosageForm === 'Capsule') {
                      setUnitWeightMg(String(defaultUnitWeightForForm(dosageForm, val)));
                    }
                  }}
                  required
                  className="w-full min-h-[44px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Dosage Form *</label>
                <select
                  value={dosageForm}
                  onChange={(e) => {
                    const df = e.target.value as DosageForm;
                    setDosageForm(df);
                    if (df === 'Tablet' || df === 'Capsule') {
                      setBatchUnit('kg');
                      setUnitWeightMg(String(defaultUnitWeightForForm(df, productName)));
                    } else if (df === 'Syrup' || df === 'Lotion' || df === 'Drops') {
                      setBatchUnit('liters');
                      setUnitWeightMg('');
                    }
                  }}
                  className="w-full min-h-[44px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {DOSAGE_FORMS.map((df) => (
                    <option key={df} value={df}>
                      {df}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Suggested Batch No. ({suggestedForProduct.prefix}) *
                </label>
                <input
                  type="text"
                  value={batchNoInput}
                  onChange={(e) => setBatchNoInput(e.target.value)}
                  required
                  className="w-full min-h-[44px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Batch Size *</label>
                <input
                  type="number"
                  step="any"
                  value={batchSize}
                  onChange={(e) => setBatchSize(e.target.value)}
                  required
                  className="w-full min-h-[44px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Unit *</label>
                <select
                  value={batchUnit}
                  onChange={(e) => setBatchUnit(e.target.value)}
                  className="w-full min-h-[44px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="kg">kg</option>
                  <option value="liters">liters</option>
                  <option value="tablets">tablets</option>
                  <option value="capsules">capsules</option>
                  <option value="sachets">sachets</option>
                </select>
              </div>

              {(dosageForm === 'Tablet' || dosageForm === 'Capsule') && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {dosageForm === 'Tablet' ? 'Standard Tablet Weight (mg)' : 'Standard Capsule Fill Weight (mg)'} *
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={unitWeightMg}
                    onChange={(e) => setUnitWeightMg(e.target.value)}
                    placeholder={dosageForm === 'Tablet' ? 'e.g. 1000' : 'e.g. 500'}
                    className="w-full min-h-[44px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Pack Configuration</label>
                <input
                  type="text"
                  value={packConfig}
                  onChange={(e) => setPackConfig(e.target.value)}
                  className="w-full min-h-[44px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              {isBatchOverridden && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-amber-700 mb-1">
                    Batch No. Override Reason (Suggested: {suggestedForProduct.suggested}) *
                  </label>
                  <input
                    type="text"
                    value={batchOverrideReason}
                    onChange={(e) => setBatchOverrideReason(e.target.value)}
                    placeholder="Reason for manual batch number..."
                    required
                    className="w-full min-h-[44px] text-xs px-3 rounded-xl border border-amber-300 bg-amber-50/40"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2.5 rounded-xl bg-[#16a34a] text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {creating ? 'Issuing BMR...' : `Issue ${nextBmrDisplay} & Open`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
