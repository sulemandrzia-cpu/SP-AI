import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ClipboardList,
  Download,
  CheckCircle2,
  Ban,
  Search,
  Lock,
  Upload,
  X,
  Plus,
  Pencil,
  Trash2,
  ArrowRight,
  FlaskConical,
} from 'lucide-react';
import { useAppState } from '../contexts/AppStateContext';
import { useAuth } from '../contexts/AuthContext';
import type { BmrRegisterEntry, DosageForm } from '../types/spai';
import { isLegacyRegisterRow, parseRegisterDateToIso } from '../utils/batchCalculations';
import { exportBmrRegisterExcel } from '../utils/exporters';
import { formatDateDdMmmYyyy } from '../utils/formatters';

interface BmrRegisterViewProps {
  onOpenBatch?: (batchId: string) => void;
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

export const BmrRegisterView: React.FC<BmrRegisterViewProps> = ({ onOpenBatch }) => {
  const { canApproveBmrRegister, canEnterProductionData, isAdmin } = useAuth();
  const {
    bmrRegister,
    bmrCounter,
    nextRealBmrSlot,
    bmrTemplates,
    batches,
    settings,
    suggestNextBatchNo,
    createBatch,
    approveBmrRegisterRow,
    voidBmrRegisterRow,
    editBmrRegisterRow,
    deleteBmrRegisterRow,
    importBmrLogRows,
  } = useAppState();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OK' | 'IN_PROCESS' | 'VOID' | 'BLANK'>('ALL');
  const [page, setPage] = useState(1);
  const [voidTarget, setVoidTarget] = useState<BmrRegisterEntry | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [busyBmr, setBusyBmr] = useState<string | null>(null);
  const [legacyModalRow, setLegacyModalRow] = useState<BmrRegisterEntry | null>(null);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [uploadIsError, setUploadIsError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Add New Entry Modal (+ row -> creates Register Entry + Virtual BMR)
  const [showAddModal, setShowAddModal] = useState(false);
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
  const [batchNoInput, setBatchNoInput] = useState(() =>
    suggestNextBatchNo(bmrTemplates[0]?.productName || 'Kufsin Syrup 120 ml').suggested,
  );
  const [batchOverrideReason, setBatchOverrideReason] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{ bmrNo: string; batchId: string; productName: string } | null>(null);

  // Edit Register Row Modal
  const [editTarget, setEditTarget] = useState<BmrRegisterEntry | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editProduct, setEditProduct] = useState('');
  const [editBatchNo, setEditBatchNo] = useState('');
  const [editBatchSize, setEditBatchSize] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [editSpecialPrice, setEditSpecialPrice] = useState('');
  const [editReason, setEditReason] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Register Row Modal
  const [deleteTarget, setDeleteTarget] = useState<BmrRegisterEntry | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deletingRow, setDeletingRow] = useState(false);

  const pageSize = 50;
  const canAddEntry = isAdmin || canEnterProductionData || canApproveBmrRegister;
  const canEditOrDeleteRow = isAdmin || canApproveBmrRegister;

  const batchByBmr = useMemo(() => {
    const map = new Map<string, (typeof batches)[number]>();
    for (const b of batches) {
      if (!b.deleted) map.set(b.bmrNo.trim().toUpperCase(), b);
    }
    return map;
  }, [batches]);

  const getEffectiveStatusUpper = (row: BmrRegisterEntry) => {
    const hasLiveBatch = batchByBmr.has(row.bmrNo.trim().toUpperCase());
    if (!hasLiveBatch && isLegacyRegisterRow(row, settings.goLiveDate) && (row.status || '').toUpperCase() !== 'VOID') {
      return 'OK';
    }
    return (row.status || '').trim().toUpperCase();
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bmrRegister.filter((r) => {
      if (q) {
        const hit =
          r.bmrNo.toLowerCase().includes(q) ||
          r.productName.toLowerCase().includes(q) ||
          r.batchNo.toLowerCase().includes(q) ||
          r.dateDisplay.toLowerCase().includes(q);
        if (!hit) return false;
      }
      const st = getEffectiveStatusUpper(r);
      if (statusFilter === 'OK') return st === 'OK';
      if (statusFilter === 'VOID') return st === 'VOID';
      if (statusFilter === 'IN_PROCESS') return st === 'IN PROCESS';
      if (statusFilter === 'BLANK') return st === '';
      return true;
    });
  }, [bmrRegister, search, statusFilter, settings.goLiveDate, batchByBmr]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  const okCount = useMemo(
    () => bmrRegister.filter((r) => getEffectiveStatusUpper(r) === 'OK').length,
    [bmrRegister, settings.goLiveDate, batchByBmr],
  );
  const voidCount = useMemo(
    () => bmrRegister.filter((r) => getEffectiveStatusUpper(r) === 'VOID').length,
    [bmrRegister, settings.goLiveDate, batchByBmr],
  );
  const blankCount = useMemo(
    () => bmrRegister.filter((r) => getEffectiveStatusUpper(r) === '').length,
    [bmrRegister, settings.goLiveDate, batchByBmr],
  );

  const suggestedForProduct = suggestNextBatchNo(productName);
  const isBatchOverridden = batchNoInput.trim() !== suggestedForProduct.suggested;

  const openAddEntryModal = () => {
    const tpl = bmrTemplates[0];
    if (tpl) {
      setSelectedTemplateId(tpl.id);
      setProductName(tpl.productName);
      setDosageForm(tpl.dosageForm);
      setBatchSize(String(tpl.batchSize));
      setBatchUnit(tpl.batchUnit);
      setPackConfig(tpl.packConfig);
      setBatchNoInput(suggestNextBatchNo(tpl.productName).suggested);
      setUnitWeightMg(
        tpl.unitSizeUnit.toLowerCase() === 'mg' && tpl.unitSize > 0
          ? String(tpl.unitSize)
          : String(defaultUnitWeightForForm(tpl.dosageForm, tpl.productName)),
      );
    }
    setBatchOverrideReason('');
    setCreateError(null);
    setShowAddModal(true);
  };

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

  const handleCreateEntryAndVirtualBmr = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const numSize = Number(batchSize);
    if (!productName.trim() || !batchNoInput.trim() || !Number.isFinite(numSize) || numSize <= 0) {
      setCreateError('Please enter valid product name, batch size > 0, and batch number.');
      return;
    }
    if (isBatchOverridden && !batchOverrideReason.trim()) {
      setCreateError('Please provide a reason for overriding the suggested batch number.');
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
        batchOverrideReason: batchOverrideReason.trim() || 'Added directly via Master BMR Register',
        template: tpl,
        forceRegisterSeries: true,
      });
      setShowAddModal(false);
      setCreatedBanner({ bmrNo: created.bmrNo, batchId: created.id, productName: created.productName });
      setPage(1);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create BMR entry & Virtual BMR.');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (row: BmrRegisterEntry) => {
    setEditTarget(row);
    setEditDate(row.dateDisplay || '');
    setEditProduct(row.productName || '');
    setEditBatchNo(row.batchNo || '');
    setEditBatchSize(row.batchSize || '');
    setEditStatus(row.status || '');
    setEditSpecialPrice(row.specialPrice || '');
    setEditReason('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      const parsedIso = parseRegisterDateToIso({ dateDisplay: editDate, dateIso: '' }) || editTarget.dateIso || '';
      await editBmrRegisterRow(
        editTarget,
        {
          dateDisplay: editDate,
          dateIso: parsedIso,
          productName: editProduct,
          batchNo: editBatchNo,
          batchSize: editBatchSize,
          status: editStatus,
          specialPrice: editSpecialPrice,
        },
        editReason.trim() || undefined,
      );
      setEditTarget(null);
      setUploadMsg(`Updated BMR row ${editTarget.bmrNo}.`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleUploadBmrLog = async (file: File) => {
    setUploading(true);
    setUploadMsg(null);
    setUploadIsError(false);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) throw new Error('No worksheet found in uploaded file.');

      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[firstSheet], { header: 1, defval: '' });
      const nonEmptyRows = rawMatrix.filter(
        (row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== ''),
      );
      if (nonEmptyRows.length < 2) {
        throw new Error('Spreadsheet must include a header row and at least one BMR row.');
      }

      const normCell = (val: unknown) => String(val ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
      let headerIdx = nonEmptyRows.slice(0, 15).findIndex((row) => {
        const norms = row.map(normCell);
        return norms.some((n) => n === 'bmrno' || n === 'bmrnumber' || n === 'bmr') &&
          norms.some((n) => n === 'productname' || n === 'product' || n === 'batchno' || n === 'date' || n === 'sr' || n === 'sno');
      });
      if (headerIdx === -1) headerIdx = 0;

      const headers = nonEmptyRows[headerIdx].map(normCell);
      const findColIdx = (exactKeys: string[], partialKeys: string[] = [], excludeKeys: string[] = []): number => {
        const exactIdx = headers.findIndex((h) => exactKeys.includes(h));
        if (exactIdx !== -1) return exactIdx;
        if (partialKeys.length === 0) return -1;
        return headers.findIndex(
          (h) => partialKeys.some((p) => h.includes(p)) && !excludeKeys.some((ex) => h.includes(ex)),
        );
      };

      const colMap = {
        sr: findColIdx(['sr', 'srno', 'sno', 'serial', 'serialno'], ['serial']),
        date: findColIdx(['date', 'bmrdate', 'issuedate'], ['date'], ['approved', 'expiry', 'exp']),
        bmrNo: findColIdx(['bmrno', 'bmrnumber', 'bmr'], ['bmr'], ['date', 'status', 'remark', 'type', 'size']),
        productName: findColIdx(['productname', 'product', 'itemname'], ['product', 'item']),
        batchNo: findColIdx(['batchno', 'batchnumber', 'batch'], ['batchno', 'batch'], ['size']),
        batchSize: findColIdx(['batchsize', 'size', 'qty', 'quantity'], ['size']),
        status: findColIdx(['status', 'bmrstatus', 'remarks', 'remark'], ['status', 'remark']),
        specialPrice: findColIdx(['specialprice', 'price', 'rate'], ['price']),
      };

      if (colMap.bmrNo === -1) {
        throw new Error('Could not find a "BMR No" column in the uploaded Excel/CSV sheet.');
      }

      const sanitizeBmrId = (raw: string): string => {
        const upper = raw.trim().toUpperCase();
        if (!upper || ['BMR', 'BMR NO', 'BMR NO.', 'BMR NO:', 'BMR NUMBER', 'TOTAL', 'N/A', 'NA', '-'].includes(upper)) {
          return '';
        }
        let formatted = upper.replace(/^BMR[\s.:/\\_-]+/, 'BMR-');
        if (!formatted.startsWith('BMR-')) {
          formatted = `BMR-${formatted}`;
        }
        const safe = formatted.replace(/[^A-Z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
        if (!safe || safe === 'BMR' || safe.length > 120) return '';
        return safe;
      };

      const parsed: Array<Partial<BmrRegisterEntry> & { bmrNo: string }> = [];
      for (let i = headerIdx + 1; i < nonEmptyRows.length; i += 1) {
        const row = nonEmptyRows[i];
        const getCell = (idx: number) => (idx >= 0 && idx < row.length ? row[idx] : '');

        const rawBmr = String(getCell(colMap.bmrNo) ?? '').trim();
        const normalizedBmr = sanitizeBmrId(rawBmr);
        if (!normalizedBmr) continue;

        const rawDate = getCell(colMap.date);
        let dateDisplay = '';
        let dateIso = '';
        if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
          dateDisplay = formatDateDdMmmYyyy(rawDate);
          dateIso = rawDate.toISOString().slice(0, 10);
        } else if (typeof rawDate === 'number' && rawDate > 20000) {
          const excelEpoch = new Date(Math.round((rawDate - 25569) * 86400 * 1000));
          dateDisplay = formatDateDdMmmYyyy(excelEpoch);
          dateIso = excelEpoch.toISOString().slice(0, 10);
        } else if (String(rawDate ?? '').trim()) {
          dateDisplay = String(rawDate).trim();
          dateIso = parseRegisterDateToIso({ dateDisplay, dateIso: '' });
        }

        const srNum = Number(String(getCell(colMap.sr) ?? '').replace(/[^0-9]/g, ''));
        parsed.push({
          sr: Number.isFinite(srNum) && srNum > 0 ? srNum : undefined,
          dateDisplay,
          dateIso,
          bmrNo: normalizedBmr,
          productName: String(getCell(colMap.productName) ?? '').trim(),
          batchNo: String(getCell(colMap.batchNo) ?? '').trim(),
          batchSize: String(getCell(colMap.batchSize) ?? '').trim(),
          status: String(getCell(colMap.status) ?? '').trim(),
          specialPrice: String(getCell(colMap.specialPrice) ?? '').trim(),
        });
      }

      if (parsed.length === 0) {
        throw new Error('No valid BMR rows were found in the uploaded file.');
      }

      const res = await importBmrLogRows(parsed);
      setUploadIsError(false);
      setUploadMsg(
        `Excel/CSV Import complete: ${res.addedCount} new row(s) added, ${res.skippedCount} existing/duplicate row(s) skipped. Counter: ${bmrCounter.prefix}${res.newCounter}.`,
      );
    } catch (err) {
      setUploadIsError(true);
      setUploadMsg(err instanceof Error ? err.message : 'Failed to parse or import BMR log file.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0e7490] to-[#0b1740] text-white p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <ClipboardList className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight">Master BMR Register</h1>
            <p className="text-xs lg:text-sm text-cyan-100/90 mt-0.5">
              Permanent sequential log ({bmrRegister.length.toLocaleString()} entries &bull; Counter:{' '}
              <span className="font-mono font-bold">
                {bmrCounter.prefix}
                {bmrCounter.lastNumber}
              </span>{' '}
              &bull; Next:{' '}
              <span className="font-mono font-bold">{nextRealBmrSlot.bmrNo}</span>) &bull; Click any Virtual BMR row to open production stages
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canAddEntry && (
            <button
              type="button"
              onClick={openAddEntryModal}
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-white text-[#0b1740] hover:bg-cyan-50 px-4 py-2.5 rounded-xl shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add New Entry
            </button>
          )}

          {(canApproveBmrRegister || canEnterProductionData || isAdmin) && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadBmrLog(file);
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-600 text-white px-4 py-2.5 rounded-xl cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                {uploading ? 'Importing...' : 'Import Excel / CSV'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => exportBmrRegisterExcel(filtered, 'xlsx')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 text-white px-3.5 py-2.5 rounded-xl cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => exportBmrRegisterExcel(filtered, 'csv')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 text-white px-3.5 py-2.5 rounded-xl cursor-pointer"
          >
            Export CSV
          </button>
        </div>
      </div>

      {createdBanner && (
        <div className="p-4 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-cyan-900 dark:text-cyan-100">
            <span className="font-bold font-mono">{createdBanner.bmrNo}</span> ({createdBanner.productName}) added to Master BMR Register and its{' '}
            <strong>Virtual BMR</strong> is ready. Click the row below or press Open Virtual BMR.
          </div>
          {onOpenBatch && (
            <button
              type="button"
              onClick={() => onOpenBatch(createdBanner.batchId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0e7490] hover:bg-cyan-800 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Open Virtual BMR <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {uploadMsg && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            uploadIsError
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          <span>{uploadMsg}</span>
          <button
            type="button"
            onClick={() => {
              setUploadMsg(null);
              setUploadIsError(false);
            }}
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Total Assigned BMRs</p>
          <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">{bmrRegister.length.toLocaleString()}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Completed (OK)</p>
          <p className="text-2xl font-bold font-mono text-emerald-600 mt-1">{okCount.toLocaleString()}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Open / Blank / Planned</p>
          <p className="text-2xl font-bold font-mono text-amber-600 mt-1">{blankCount.toLocaleString()}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Voided (Retired)</p>
          <p className="text-2xl font-bold font-mono text-rose-600 mt-1">{voidCount}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by BMR No., Product Name, Batch No., or Date..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'ALL', label: 'All' },
            { id: 'OK', label: 'Completed (OK)' },
            { id: 'IN_PROCESS', label: 'In Process' },
            { id: 'BLANK', label: 'Open / Blank' },
            { id: 'VOID', label: 'Void' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setStatusFilter(f.id as typeof statusFilter);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-[#0e7490] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Exact Sindhco Excel Columns Grid */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="py-3 px-3 font-bold">Sr.</th>
                <th className="py-3 px-3 font-bold">Date</th>
                <th className="py-3 px-3 font-bold">BMR No:</th>
                <th className="py-3 px-3 font-bold">Product Name</th>
                <th className="py-3 px-3 font-bold">Batch No.</th>
                <th className="py-3 px-3 font-bold">Batch Size</th>
                <th className="py-3 px-3 font-bold">Status</th>
                <th className="py-3 px-3 font-bold">Special Price</th>
                <th className="py-3 px-3 font-bold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {currentRows.map((row) => {
                const matchingBatch = batchByBmr.get(row.bmrNo.trim().toUpperCase());
                const isLegacy = !matchingBatch && isLegacyRegisterRow(row, settings.goLiveDate);
                const stUpper = getEffectiveStatusUpper(row);
                const isLocked = isLegacy || row.locked || stUpper === 'OK' || stUpper === 'VOID';
                const isClickable = Boolean(matchingBatch) || isLegacy;

                return (
                  <tr
                    key={row.bmrNo}
                    onClick={() => {
                      if (matchingBatch && onOpenBatch) {
                        onOpenBatch(matchingBatch.id);
                      } else if (isLegacy) {
                        setLegacyModalRow(row);
                      }
                    }}
                    className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                      isClickable ? 'cursor-pointer' : ''
                    } ${matchingBatch ? 'bg-cyan-50/20 dark:bg-cyan-950/10' : ''}`}
                  >
                    <td className="py-2.5 px-3 font-mono text-slate-500">{row.sr}</td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">{row.dateDisplay || '—'}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-[#0b1740] dark:text-cyan-300 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <span>{row.bmrNo}</span>
                        {matchingBatch && (
                          <span className="text-[10px] font-sans font-bold px-1.5 py-0.5 rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200">
                            Virtual BMR
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{row.productName || '—'}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">{row.batchNo || '—'}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">{row.batchSize || '—'}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {stUpper === 'VOID' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-[11px]">
                          Void
                        </span>
                      ) : stUpper === 'OK' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                          <Lock className="w-2.5 h-2.5" /> Completed (OK)
                        </span>
                      ) : row.status ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold text-[11px]">
                          {row.status}
                        </span>
                      ) : (
                        <span className="text-slate-400">Open</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">{row.specialPrice || '—'}</td>
                    <td
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {matchingBatch && onOpenBatch && (
                          <button
                            type="button"
                            onClick={() => onOpenBatch(matchingBatch.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0e7490] hover:bg-cyan-800 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Open BMR <ArrowRight className="w-3 h-3" />
                          </button>
                        )}

                        {isLegacy && (
                          <button
                            type="button"
                            onClick={() => setLegacyModalRow(row)}
                            className="text-[11px] font-semibold text-slate-500 hover:text-cyan-700 underline cursor-pointer mr-1"
                          >
                            Legacy
                          </button>
                        )}

                        {!isLegacy && !isLocked && canApproveBmrRegister && (
                          <>
                            <button
                              type="button"
                              disabled={busyBmr === row.bmrNo}
                              onClick={async () => {
                                setBusyBmr(row.bmrNo);
                                try {
                                  await approveBmrRegisterRow(row);
                                } finally {
                                  setBusyBmr(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Mark OK
                            </button>
                            <button
                              type="button"
                              onClick={() => setVoidTarget(row)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                            >
                              <Ban className="w-3 h-3" /> Void
                            </button>
                          </>
                        )}

                        {canEditOrDeleteRow && (
                          <>
                            <button
                              type="button"
                              title={`Edit ${row.bmrNo}`}
                              onClick={() => openEditModal(row)}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title={`Delete ${row.bmrNo}`}
                              onClick={() => {
                                setDeleteTarget(row);
                                setDeleteReason('');
                              }}
                              className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
          <span className="text-slate-500">
            Showing {filtered.length === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)} of{' '}
            {filtered.length.toLocaleString()}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <span className="font-mono font-semibold">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Add New Entry Modal (Auto-assigns next BMR No + Creates Virtual BMR) */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateEntryAndVirtualBmr}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Plus className="w-4 h-4 text-[#0e7490]" />
                  Add New BMR Register Entry
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automatically assigns sequential BMR number{' '}
                  <strong className="font-mono text-[#0e7490] dark:text-cyan-300">{nextRealBmrSlot.bmrNo}</strong> and creates its live Virtual BMR.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{createError}</div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Next Assigned BMR No. (Auto)</label>
                <input
                  type="text"
                  readOnly
                  value={nextRealBmrSlot.bmrNo}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 font-mono font-bold text-[#0e7490] dark:text-cyan-300"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">BMR Template Reference</label>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => handleSelectTemplate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {bmrTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.productName} ({t.dosageForm} • {t.batchSize} {t.batchUnit})
                    </option>
                  ))}
                  <option value="">Custom / New Product</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Product Name *</label>
                <input
                  type="text"
                  required
                  value={productName}
                  onChange={(e) => {
                    setProductName(e.target.value);
                    setBatchNoInput(suggestNextBatchNo(e.target.value).suggested);
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Dosage Form *</label>
                <select
                  value={dosageForm}
                  onChange={(e) => {
                    const nextForm = e.target.value as DosageForm;
                    setDosageForm(nextForm);
                    setUnitWeightMg(String(defaultUnitWeightForForm(nextForm, productName)));
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {DOSAGE_FORMS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  Batch No. * <span className="text-slate-400 font-normal">(Auto: {suggestedForProduct.suggested})</span>
                </label>
                <input
                  type="text"
                  required
                  value={batchNoInput}
                  onChange={(e) => setBatchNoInput(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Batch Size *</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="any"
                    required
                    value={batchSize}
                    onChange={(e) => setBatchSize(e.target.value)}
                    className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                  <input
                    type="text"
                    required
                    value={batchUnit}
                    onChange={(e) => setBatchUnit(e.target.value)}
                    className="w-24 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>

              {(dosageForm === 'Tablet' || dosageForm === 'Capsule') && (
                <div>
                  <label className="block font-semibold mb-1">Unit Weight (mg)</label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    value={unitWeightMg}
                    onChange={(e) => setUnitWeightMg(e.target.value)}
                    placeholder="e.g. 1000 or 500"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
              )}

              <div className={dosageForm === 'Tablet' || dosageForm === 'Capsule' ? 'sm:col-span-2' : ''}>
                <label className="block font-semibold mb-1">Pack Config</label>
                <input
                  type="text"
                  value={packConfig}
                  onChange={(e) => setPackConfig(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              {isBatchOverridden && (
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-amber-700 mb-1">
                    Batch No. Override Reason *
                  </label>
                  <input
                    type="text"
                    required
                    value={batchOverrideReason}
                    onChange={(e) => setBatchOverrideReason(e.target.value)}
                    placeholder="Explain why suggested sequence was overridden..."
                    className="w-full min-h-[40px] px-3 rounded-xl border border-amber-300 bg-amber-50/50"
                  />
                </div>
              )}
            </div>

            {settings.trialMode && (
              <div className="p-2.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 text-[11px] text-cyan-800 dark:text-cyan-200 flex items-center gap-2">
                <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                Adding directly from Master BMR Register always issues the next official sequential BMR number ({nextRealBmrSlot.bmrNo}).
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-xl bg-[#0e7490] hover:bg-cyan-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {creating ? 'Creating...' : `Add Entry (${nextRealBmrSlot.bmrNo}) & Create Virtual BMR`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Register Row Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white font-mono">
                Edit Register Entry ({editTarget.bmrNo})
              </h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Date (DD-MMM-YYYY)</label>
                <input
                  type="text"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  placeholder="e.g. 01-Dec-2026"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="OK">Completed (OK)</option>
                  <option value="In Process">In Process</option>
                  <option value="">Open / Blank</option>
                  <option value="Void">Void</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block font-semibold mb-1">Product Name</label>
                <input
                  type="text"
                  value={editProduct}
                  onChange={(e) => setEditProduct(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Batch No.</label>
                <input
                  type="text"
                  value={editBatchNo}
                  onChange={(e) => setEditBatchNo(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Batch Size</label>
                <input
                  type="text"
                  value={editBatchSize}
                  onChange={(e) => setEditBatchSize(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-semibold mb-1">Special Price / Note</label>
                <input
                  type="text"
                  value={editSpecialPrice}
                  onChange={(e) => setEditSpecialPrice(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-semibold mb-1">Edit Reason (Audit Trail)</label>
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="Optional reason for editing this register row..."
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 rounded-xl bg-[#0e7490] hover:bg-cyan-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Register Row Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!deleteReason.trim()) return;
              setDeletingRow(true);
              try {
                await deleteBmrRegisterRow(deleteTarget, deleteReason.trim());
                setUploadMsg(`Removed ${deleteTarget.bmrNo} from Master BMR Register.`);
                setDeleteTarget(null);
                setDeleteReason('');
              } finally {
                setDeletingRow(false);
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Delete Register Row ({deleteTarget.bmrNo})
            </h3>
            <p className="text-xs text-slate-500">
              This will remove <strong>{deleteTarget.bmrNo}</strong> ({deleteTarget.productName || 'Blank row'}) from the visible Master BMR Register while keeping the GxP audit log record.
            </p>
            <textarea
              rows={3}
              required
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="Enter mandatory reason for deleting this BMR register row..."
              className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deletingRow}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {deletingRow ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Legacy Register Details Modal */}
      {legacyModalRow && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white font-mono">
                {legacyModalRow.bmrNo}
              </h3>
              <button
                type="button"
                onClick={() => setLegacyModalRow(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Completed (legacy record)
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-slate-500">Sr.</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-white">{legacyModalRow.sr}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Date</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-white">{legacyModalRow.dateDisplay || '—'}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-slate-500">Product Name</dt>
                <dd className="font-semibold text-slate-900 dark:text-white">{legacyModalRow.productName || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Batch No.</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-white">{legacyModalRow.batchNo || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Batch Size</dt>
                <dd className="font-mono font-semibold text-slate-900 dark:text-white">{legacyModalRow.batchSize || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Status</dt>
                <dd className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {(legacyModalRow.status || '').toUpperCase() === 'VOID' ? 'Void' : 'Completed (OK)'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Special Price</dt>
                <dd className="font-mono text-slate-700 dark:text-slate-300">{legacyModalRow.specialPrice || '—'}</dd>
              </div>
            </dl>

            <div className="flex justify-between gap-2">
              {canEditOrDeleteRow ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = legacyModalRow;
                    setLegacyModalRow(null);
                    openEditModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit Record
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setLegacyModalRow(null)}
                className="px-4 py-2 rounded-xl bg-[#0b1740] text-white text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Void Reason Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!voidReason.trim()) return;
              await voidBmrRegisterRow(voidTarget, voidReason.trim());
              setVoidTarget(null);
              setVoidReason('');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Void Register Entry ({voidTarget.bmrNo})
            </h3>
            <p className="text-xs text-slate-500">
              Voiding retires {voidTarget.bmrNo} permanently so the sequential BMR number is never reused.
            </p>
            <textarea
              rows={3}
              required
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Enter mandatory reason for voiding this BMR..."
              className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setVoidTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold">
                Confirm Void
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
