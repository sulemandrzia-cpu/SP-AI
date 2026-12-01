import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Package,
  Search,
  Plus,
  Upload,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  FileSpreadsheet,
  X,
  Pencil,
  RotateCcw,
  Calendar,
} from 'lucide-react';
import { useAppState } from '../contexts/AppStateContext';
import { useAuth } from '../contexts/AuthContext';
import type { MaterialCategory, MaterialLot, QcStatus } from '../types/spai';
import { daysUntil, formatDateDdMmmYyyy } from '../utils/formatters';
import {
  formatLotArrivalDisplay,
  getLotArrivalIso,
  isMaterialLotEnded,
  isMaterialLotPreOctober,
  parseRawMaterialDateToIso,
} from '../utils/materialLotHelpers';

type SortMode = 'fefo' | 'date-desc' | 'date-asc' | 'sheet';

export const RawMaterialsView: React.FC = () => {
  const { canEditRawMaterials, canApproveQa } = useAuth();
  const {
    materialLots,
    materialQuality,
    materialTransactions,
    settings,
    serverTimeOffsetMs,
    receiveMaterialLot,
    updateMaterialLot,
    updateMaterialQcStatus,
    toggleMaterialLotEnded,
    importRawMaterialsRows,
  } = useAppState();

  const now = new Date(Date.now() + serverTimeOffsetMs);
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | MaterialCategory>('ALL');
  const [qcFilter, setQcFilter] = useState<'ALL' | QcStatus | 'NEAR_EXPIRY' | 'ENDED' | 'AVAILABLE'>('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('fefo');
  const [page, setPage] = useState(1);
  const [showQualityModal, setShowQualityModal] = useState(false);
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [selectedLotTrace, setSelectedLotTrace] = useState<MaterialLot | null>(null);
  const [qcModalLot, setQcModalLot] = useState<MaterialLot | null>(null);
  const [qcModalStatus, setQcModalStatus] = useState<QcStatus>('Pass');
  const [qcModalNo, setQcModalNo] = useState('');
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [importIsError, setImportIsError] = useState(false);
  const [busyLotId, setBusyLotId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Receive Lot Form (+ Add New Entry)
  const [rcvName, setRcvName] = useState('');
  const [rcvCat, setRcvCat] = useState<MaterialCategory>('API');
  const [rcvGrn, setRcvGrn] = useState('');
  const [rcvBatch, setRcvBatch] = useState('');
  const [rcvMfr, setRcvMfr] = useState('');
  const [rcvSup, setRcvSup] = useState('');
  const [rcvOrigin, setRcvOrigin] = useState('Pakistan');
  const [rcvQty, setRcvQty] = useState('25');
  const [rcvUnit, setRcvUnit] = useState('kg');
  const [rcvArrivalDate, setRcvArrivalDate] = useState(todayIso);
  const [rcvMfg, setRcvMfg] = useState('01-Nov-2026');
  const [rcvExp, setRcvExp] = useState('2028-10-31');

  // Edit / Reset Lot Modal
  const [editModalLot, setEditModalLot] = useState<MaterialLot | null>(null);
  const [editName, setEditName] = useState('');
  const [editCat, setEditCat] = useState<MaterialCategory>('API');
  const [editGrn, setEditGrn] = useState('');
  const [editBatch, setEditBatch] = useState('');
  const [editMfr, setEditMfr] = useState('');
  const [editSup, setEditSup] = useState('');
  const [editOrigin, setEditOrigin] = useState('');
  const [editQtyRcv, setEditQtyRcv] = useState('0');
  const [editQtyBal, setEditQtyBal] = useState('0');
  const [editUnit, setEditUnit] = useState('kg');
  const [editArrivalDate, setEditArrivalDate] = useState('');
  const [editMfg, setEditMfg] = useState('');
  const [editExp, setEditExp] = useState('');
  const [editQcStatus, setEditQcStatus] = useState<QcStatus>('Pass');
  const [editQcNo, setEditQcNo] = useState('');
  const [editStockEnded, setEditStockEnded] = useState<boolean>(false);
  const [editReason, setEditReason] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const pageSize = 50;

  const openEditModal = (lot: MaterialLot) => {
    setEditModalLot(lot);
    setEditName(lot.materialName);
    setEditCat(lot.category);
    setEditGrn(lot.grn);
    setEditBatch(lot.mfrBatch || '');
    setEditMfr(lot.manufacturer || '');
    setEditSup(lot.supplier || '');
    setEditOrigin(lot.origin || '');
    setEditQtyRcv(String(lot.qtyReceived ?? 0));
    setEditQtyBal(String(lot.qtyBalance ?? 0));
    setEditUnit(lot.unit || 'kg');
    setEditArrivalDate(getLotArrivalIso(lot));
    setEditMfg(lot.mfgDisplay || '');
    setEditExp(parseRawMaterialDateToIso(lot.expDate) || lot.expDate || '');
    setEditQcStatus(lot.qcStatus);
    setEditQcNo(lot.qcNo || '');
    setEditStockEnded(isMaterialLotEnded(lot));
    setEditReason('');
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = materialLots.filter((l) => {
      if (catFilter !== 'ALL' && l.category !== catFilter) return false;
      if (qcFilter === 'NEAR_EXPIRY') {
        if (isMaterialLotEnded(l)) return false;
        const d = l.expDate ? daysUntil(l.expDate, now) : null;
        if (d === null || d > settings.expiryAlertDays) return false;
      } else if (qcFilter === 'ENDED') {
        if (!isMaterialLotEnded(l)) return false;
      } else if (qcFilter === 'AVAILABLE') {
        if (isMaterialLotEnded(l)) return false;
      } else if (qcFilter !== 'ALL' && l.qcStatus !== qcFilter) {
        return false;
      }
      if (q) {
        const arrivalText = formatLotArrivalDisplay(l).toLowerCase();
        const hit =
          l.materialName.toLowerCase().includes(q) ||
          l.grn.toLowerCase().includes(q) ||
          l.qcNo.toLowerCase().includes(q) ||
          l.mfrBatch.toLowerCase().includes(q) ||
          l.supplier.toLowerCase().includes(q) ||
          arrivalText.includes(q);
        if (!hit) return false;
      }
      return true;
    });

    if (sortMode === 'fefo') {
      return [...list].sort((a, b) => {
        const expA = parseRawMaterialDateToIso(a.expDate) || a.expDate || '';
        const expB = parseRawMaterialDateToIso(b.expDate) || b.expDate || '';
        if (!expA && !expB) return (a.rowNo || 0) - (b.rowNo || 0);
        if (!expA) return 1;
        if (!expB) return -1;
        const cmp = expA.localeCompare(expB);
        if (cmp !== 0) return cmp;
        return (a.rowNo || 0) - (b.rowNo || 0);
      });
    }

    if (sortMode === 'date-desc' || sortMode === 'date-asc') {
      return [...list].sort((a, b) => {
        const isoA = getLotArrivalIso(a);
        const isoB = getLotArrivalIso(b);
        if (!isoA && !isoB) return (b.rowNo || 0) - (a.rowNo || 0);
        if (!isoA) return 1;
        if (!isoB) return -1;
        const cmp = sortMode === 'date-desc' ? isoB.localeCompare(isoA) : isoA.localeCompare(isoB);
        if (cmp !== 0) return cmp;
        return sortMode === 'date-desc' ? (b.rowNo || 0) - (a.rowNo || 0) : (a.rowNo || 0) - (b.rowNo || 0);
      });
    }

    return [...list].sort((a, b) => (a.rowNo || 0) - (b.rowNo || 0));
  }, [materialLots, catFilter, qcFilter, search, sortMode, now, settings.expiryAlertDays]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  const traceTransactions = useMemo(
    () => (selectedLotTrace ? materialTransactions.filter((t) => t.lotId === selectedLotTrace.id || t.grn === selectedLotTrace.grn) : []),
    [selectedLotTrace, materialTransactions],
  );

  const handleImportSpreadsheet = async (file: File) => {
    setImporting(true);
    setImportProgress('Reading file...');
    setImportMsg(null);
    setImportIsError(false);
    try {
      await new Promise((resolve) => setTimeout(resolve, 20));
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) throw new Error('No worksheet found in uploaded file.');

      setImportProgress('Parsing rows...');
      await new Promise((resolve) => setTimeout(resolve, 10));

      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[firstSheet], { header: 1, defval: '' });
      const stringRows = rawMatrix
        .filter((row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== ''))
        .map((row) =>
          row.map((cell) => {
            if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
              return formatDateDdMmmYyyy(cell);
            }
            return String(cell ?? '').trim();
          }),
        );

      const res = await importRawMaterialsRows(stringRows, (status) => setImportProgress(status));
      setImportIsError(false);
      setImportMsg(
        `Raw Materials Excel/CSV import complete: ${res.addedCount} added, ${res.updatedCount} updated, ${res.unchangedCount} unchanged skipped.`,
      );
      setShowQualityModal(true);
    } catch (err) {
      setImportIsError(true);
      setImportMsg(err instanceof Error ? err.message : 'Failed to import Raw Materials spreadsheet.');
    } finally {
      setImporting(false);
      setImportProgress('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Steel Blue Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#2563b8] to-[#0b1740] text-white p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <Package className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight">Raw Materials Store &amp; FEFO Inventory</h1>
            <p className="text-xs lg:text-sm text-blue-100/90 mt-0.5">
              {materialLots.length.toLocaleString()} Cleaned Sindhco Lots &middot; Date of Arrival &amp; FEFO Sorting &middot; Pre-Oct Auto-Ended
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canEditRawMaterials && (
            <button
              type="button"
              onClick={() => {
                setRcvArrivalDate(todayIso);
                setShowReceiveModal(true);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-white text-blue-950 hover:bg-blue-50 px-4 py-2.5 rounded-xl cursor-pointer shadow-xs whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add New Entry
            </button>
          )}

          {canEditRawMaterials && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImportSpreadsheet(file);
                }}
              />
              <button
                type="button"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-600 text-white px-3.5 py-2.5 rounded-xl cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Upload className="w-4 h-4" />
                {importing ? importProgress || 'Importing...' : 'Import Excel / CSV'}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowQualityModal(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 text-white px-3.5 py-2.5 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Data Quality Report
          </button>
        </div>
      </div>

      {importMsg && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            importIsError
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
          }`}
        >
          <span>{importMsg}</span>
          <button
            type="button"
            onClick={() => {
              setImportMsg(null);
              setImportIsError(false);
            }}
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Category & Status Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">API Lots</p>
          <p className="text-xl font-bold font-mono tabular-nums mt-1">{materialQuality.categories.API.toLocaleString()}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Excipient Lots</p>
          <p className="text-xl font-bold font-mono tabular-nums mt-1">{materialQuality.categories.Excipient.toLocaleString()}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Packing Material</p>
          <p className="text-xl font-bold font-mono tabular-nums mt-1">{materialQuality.categories['Packing Material'].toLocaleString()}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Available Stock Lots</p>
          <p className="text-xl font-bold font-mono tabular-nums text-emerald-600 mt-1">
            {materialLots.filter((l) => !isMaterialLotEnded(l)).length.toLocaleString()}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Material Ended</p>
          <p className="text-xl font-bold font-mono tabular-nums text-rose-600 mt-1">
            {materialLots.filter((l) => isMaterialLotEnded(l)).length.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Filters & Arrange Options */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search material, GRN, QC No., arrival date, batch..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={catFilter}
              onChange={(e) => {
                setCatFilter(e.target.value as typeof catFilter);
                setPage(1);
              }}
              className="text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="ALL">All Categories</option>
              <option value="API">API</option>
              <option value="Excipient">Excipient</option>
              <option value="Packing Material">Packing Material</option>
              <option value="Uncategorized">Uncategorized</option>
            </select>

            <select
              value={qcFilter}
              onChange={(e) => {
                setQcFilter(e.target.value as typeof qcFilter);
                setPage(1);
              }}
              className="text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="ALL">All Statuses</option>
              <option value="AVAILABLE">Available Stock (Oct Onwards / Reset)</option>
              <option value="ENDED">Material Ended (incl. Pre-Oct)</option>
              <option value="Pass">QC Pass</option>
              <option value="Quarantine">Quarantine</option>
              <option value="Rejected">Rejected</option>
              <option value="Blank">Blank QC</option>
              <option value="NEAR_EXPIRY">Near Expiry (&le; {settings.expiryAlertDays}d)</option>
            </select>

            {/* Arrange By: FEFO or Arrival Date */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              {[
                { id: 'fefo' as SortMode, label: 'FEFO (Expiry)' },
                { id: 'date-desc' as SortMode, label: 'Date: Newest' },
                { id: 'date-asc' as SortMode, label: 'Date: Oldest' },
                { id: 'sheet' as SortMode, label: 'Sheet Order' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSortMode(opt.id);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sortMode === opt.id
                      ? 'bg-white dark:bg-slate-900 text-[#0b1740] dark:text-blue-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Rule: Materials with Date of Arrival before 01-Oct-2026 are automatically considered Ended. Use <strong>Reset</strong> or <strong>Edit</strong> on any row to reopen active stock or adjust balance/dates.
        </p>
      </div>

      {/* Lots Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="py-3 px-3">Material Name</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3 whitespace-nowrap">Date of Arrival</th>
                <th className="py-3 px-3">GRN No.</th>
                <th className="py-3 px-3">Mfr Batch</th>
                <th className="py-3 px-3">Balance</th>
                <th className="py-3 px-3">Expiry</th>
                <th className="py-3 px-3">QC Status &amp; No.</th>
                <th className="py-3 px-3 text-right">Actions</th>
                <th className="py-3 px-3 text-right">Material Ended?</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {currentRows.map((lot) => {
                const daysLeft = lot.expDate ? daysUntil(lot.expDate, now) : null;
                const isExpiring = daysLeft !== null && daysLeft <= settings.expiryAlertDays;
                const ended = isMaterialLotEnded(lot);
                const preOct = isMaterialLotPreOctober(lot);
                const arrivalDisplay = formatLotArrivalDisplay(lot);

                return (
                  <tr
                    key={lot.id}
                    className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${ended ? 'opacity-75 bg-rose-50/20 dark:bg-rose-950/10' : ''}`}
                  >
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{lot.materialName}</p>
                      <p className="text-[11px] text-slate-500">{lot.supplier || lot.manufacturer || '—'}</p>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">{lot.category}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-200">
                      <span>{arrivalDisplay}</span>
                      {preOct && lot.stockEnded !== false && (
                        <span className="block text-[10px] text-slate-400">Pre-Oct</span>
                      )}
                      {lot.stockEnded === false && preOct && (
                        <span className="block text-[10px] text-emerald-600 font-semibold">Reset Active</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#0b1740] dark:text-blue-300 whitespace-nowrap">
                      {lot.grn}
                      {lot.hasFormulaError && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">Cleaned</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">{lot.mfrBatch}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums font-bold whitespace-nowrap">
                      {lot.qtyBalance} {lot.unit}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                      <span className={isExpiring && !ended ? 'text-rose-600 font-bold' : ''}>
                        {lot.expDisplay || lot.rawDateNote || '—'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {lot.qcStatus === 'Pass' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]">
                          <CheckCircle2 className="w-3 h-3" /> Pass {lot.qcNo ? `· ${lot.qcNo}` : ''}
                        </span>
                      ) : lot.qcStatus === 'Rejected' ? (
                        <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-300 font-semibold text-[11px]">
                          <XCircle className="w-3 h-3" /> Rejected
                        </span>
                      ) : lot.qcStatus === 'Quarantine' ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold text-[11px]">
                          <Clock className="w-3 h-3" /> Quarantine
                        </span>
                      ) : (
                        <span className="text-slate-500 text-[11px]">
                          {lot.qcStatus}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedLotTrace(lot)}
                        className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        Trace
                      </button>
                      {(canApproveQa || canEditRawMaterials) && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setQcModalLot(lot);
                              setQcModalStatus(lot.qcStatus === 'Quarantine' || lot.qcStatus === 'Blank' ? 'Pass' : lot.qcStatus);
                              setQcModalNo(lot.qcNo || '');
                            }}
                            className="text-[11px] font-semibold px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            QC
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(lot)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                        </>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2 justify-end">
                        <span
                          className={`text-[11px] font-bold ${
                            ended
                              ? 'text-rose-700 dark:text-rose-300'
                              : 'text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {ended ? 'Ended' : 'Available'}
                        </span>
                        {(canEditRawMaterials || canApproveQa) && (
                          <button
                            type="button"
                            disabled={busyLotId === lot.id}
                            onClick={async () => {
                              setBusyLotId(lot.id);
                              try {
                                await toggleMaterialLotEnded(lot, !ended);
                              } finally {
                                setBusyLotId(null);
                              }
                            }}
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg border cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                              ended
                                ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/40'
                                : 'border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40'
                            }`}
                          >
                            {ended ? (
                              <>
                                <RotateCcw className="w-3 h-3" />
                                Reset
                              </>
                            ) : (
                              'Mark Ended'
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
          <span className="text-slate-500 tabular-nums">
            Showing {filtered.length === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)} of{' '}
            {filtered.length.toLocaleString()}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 rounded-lg border disabled:opacity-40 cursor-pointer">
              Prev
            </button>
            <span className="font-mono font-semibold tabular-nums">
              {page} / {totalPages}
            </span>
            <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 rounded-lg border disabled:opacity-40 cursor-pointer">
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Data Quality Modal */}
      {showQualityModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Raw Materials Import Quality Report</h3>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800">
                <p className="text-slate-500">Total Cleaned Rows</p>
                <p className="text-lg font-bold font-mono tabular-nums">{materialQuality.totalRows.toLocaleString()}</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800">
                <p className="text-slate-500">Duplicate GRNs Flagged</p>
                <p className="text-lg font-bold font-mono tabular-nums">{materialQuality.duplicateGrnCount}</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800">
                <p className="text-slate-500">Missing Mfr Batch No.</p>
                <p className="text-lg font-bold font-mono tabular-nums text-amber-600">{materialQuality.missingBatchNo.toLocaleString()}</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800">
                <p className="text-slate-500">Missing Mfg or Exp Date</p>
                <p className="text-lg font-bold font-mono tabular-nums text-amber-600">{materialQuality.missingMfgOrExp.toLocaleString()}</p>
              </div>
            </div>
            {materialQuality.formulaErrors.length > 0 && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" /> Spreadsheet Formula Errors Cleaned ({materialQuality.formulaErrors.length})
                </p>
                {materialQuality.formulaErrors.map((fe, idx) => (
                  <p key={idx} className="font-mono text-[11px]">
                    Row {fe.row} ({fe.grn} &bull; {fe.material}): {fe.errors.join(', ')}
                  </p>
                ))}
              </div>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowQualityModal(false)} className="px-4 py-2 rounded-xl bg-[#0b1740] text-white text-xs font-semibold cursor-pointer">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Receive New Lot / Add New Entry Modal */}
      {showReceiveModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await receiveMaterialLot({
                materialName: rcvName,
                category: rcvCat,
                mfrBatch: rcvBatch,
                manufacturer: rcvMfr,
                supplier: rcvSup,
                grn: rcvGrn,
                origin: rcvOrigin,
                qtyReceived: Number(rcvQty) || 0,
                unit: rcvUnit,
                receivedDate: rcvArrivalDate,
                mfgDisplay: rcvMfg,
                expDate: rcvExp,
              });
              setShowReceiveModal(false);
              setRcvName('');
              setRcvGrn('');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 space-y-3 shadow-xl max-h-[92vh] overflow-y-auto"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#2563b8]" />
              Add New Raw Material Entry (Quarantine)
            </h3>
            <p className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 p-2.5 rounded-lg">
              Per Schedule A &sect; 5.1, every incoming material automatically enters Quarantine until QA marks it QC Pass.
            </p>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Material Name *</label>
                <input type="text" required placeholder="Material Name" value={rcvName} onChange={(e) => setRcvName(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Category *</label>
                <select value={rcvCat} onChange={(e) => setRcvCat(e.target.value as MaterialCategory)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <option value="API">API</option>
                  <option value="Excipient">Excipient</option>
                  <option value="Packing Material">Packing Material</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">GRN No. *</label>
                <input type="text" required placeholder="e.g. R/API-261201" value={rcvGrn} onChange={(e) => setRcvGrn(e.target.value)} className="w-full min-h-[40px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  <Calendar className="w-3 h-3 inline mr-1" />Date of Arrival *
                </label>
                <input type="date" required value={rcvArrivalDate} onChange={(e) => setRcvArrivalDate(e.target.value)} className="w-full min-h-[40px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Manufacturer Batch</label>
                <input type="text" placeholder="Mfr Batch" value={rcvBatch} onChange={(e) => setRcvBatch(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Supplier</label>
                <input type="text" placeholder="Supplier" value={rcvSup} onChange={(e) => setRcvSup(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Manufacturer</label>
                <input type="text" placeholder="Manufacturer" value={rcvMfr} onChange={(e) => setRcvMfr(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Qty Received *</label>
                <input type="number" step="any" min="0" required placeholder="Qty Received" value={rcvQty} onChange={(e) => setRcvQty(e.target.value)} className="w-full min-h-[40px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Unit *</label>
                <input type="text" required placeholder="kg / pcs" value={rcvUnit} onChange={(e) => setRcvUnit(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Mfg Date (DD-MMM-YYYY)</label>
                <input type="text" placeholder="01-Nov-2026" value={rcvMfg} onChange={(e) => setRcvMfg(e.target.value)} className="w-full min-h-[40px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Expiry Date</label>
                <input type="date" value={rcvExp} onChange={(e) => setRcvExp(e.target.value)} className="w-full min-h-[40px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Origin</label>
                <input type="text" placeholder="Country of Origin" value={rcvOrigin} onChange={(e) => setRcvOrigin(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowReceiveModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#2563b8] text-white text-xs font-semibold cursor-pointer">Save Material Entry</button>
            </div>
          </form>
        </div>
      )}

      {/* Edit / Reset Material Lot Modal */}
      {editModalLot && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingEdit(true);
              try {
                await updateMaterialLot(
                  editModalLot,
                  {
                    materialName: editName.trim() || editModalLot.materialName,
                    category: editCat,
                    grn: editGrn.trim() || editModalLot.grn,
                    mfrBatch: editBatch.trim() || 'Missing',
                    manufacturer: editMfr.trim(),
                    supplier: editSup.trim(),
                    origin: editOrigin.trim(),
                    qtyReceived: Math.max(0, Number(editQtyRcv) || 0),
                    qtyBalance: Math.max(0, Number(editQtyBal) || 0),
                    unit: editUnit.trim() || 'kg',
                    receivedDate: editArrivalDate,
                    mfgDisplay: editMfg.trim(),
                    expDate: editExp.trim(),
                    qcStatus: editQcStatus,
                    qcNo: editQcNo.trim(),
                    stockEnded: editStockEnded,
                  },
                  editReason.trim() || undefined,
                );
                setEditModalLot(null);
              } finally {
                setSavingEdit(false);
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full p-5 space-y-3 shadow-xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Pencil className="w-4 h-4 text-[#2563b8]" />
                Edit / Reset Raw Material Lot
              </h3>
              <button
                type="button"
                onClick={() => setEditModalLot(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Reset / Stock Status Selector */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">Stock Availability Status</p>
                <p className="text-[11px] text-slate-500">
                  {editStockEnded
                    ? 'Currently marked Ended (excluded from active FEFO).'
                    : 'Active & Available for production dispensing.'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditStockEnded(false)}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                    !editStockEnded
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset / Available
                </button>
                <button
                  type="button"
                  onClick={() => setEditStockEnded(true)}
                  className={`px-3 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                    editStockEnded
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Ended
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Material Name *</label>
                <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Category</label>
                <select value={editCat} onChange={(e) => setEditCat(e.target.value as MaterialCategory)} className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <option value="API">API</option>
                  <option value="Excipient">Excipient</option>
                  <option value="Packing Material">Packing Material</option>
                  <option value="Uncategorized">Uncategorized</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">GRN No. *</label>
                <input type="text" required value={editGrn} onChange={(e) => setEditGrn(e.target.value)} className="w-full min-h-[38px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Date of Arrival</label>
                <input type="date" value={editArrivalDate} onChange={(e) => setEditArrivalDate(e.target.value)} className="w-full min-h-[38px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Mfr Batch</label>
                <input type="text" value={editBatch} onChange={(e) => setEditBatch(e.target.value)} className="w-full min-h-[38px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Qty Received</label>
                <input type="number" step="any" min="0" value={editQtyRcv} onChange={(e) => setEditQtyRcv(e.target.value)} className="w-full min-h-[38px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Qty Balance</label>
                <input type="number" step="any" min="0" value={editQtyBal} onChange={(e) => setEditQtyBal(e.target.value)} className="w-full min-h-[38px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Unit</label>
                <input type="text" value={editUnit} onChange={(e) => setEditUnit(e.target.value)} className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Expiry Date</label>
                <input type="date" value={editExp} onChange={(e) => setEditExp(e.target.value)} className="w-full min-h-[38px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Mfg Date</label>
                <input type="text" value={editMfg} onChange={(e) => setEditMfg(e.target.value)} className="w-full min-h-[38px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Supplier</label>
                <input type="text" value={editSup} onChange={(e) => setEditSup(e.target.value)} className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Manufacturer</label>
                <input type="text" value={editMfr} onChange={(e) => setEditMfr(e.target.value)} className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Origin</label>
                <input type="text" value={editOrigin} onChange={(e) => setEditOrigin(e.target.value)} className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">QC Status</label>
                <select value={editQcStatus} onChange={(e) => setEditQcStatus(e.target.value as QcStatus)} className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <option value="Pass">Pass</option>
                  <option value="Quarantine">Quarantine</option>
                  <option value="Rejected">Rejected</option>
                  <option value="Blank">Blank</option>
                  <option value="Not Required">Not Required</option>
                  <option value="Sample Not Sent">Sample Not Sent</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">QC No.</label>
                <input type="text" value={editQcNo} onChange={(e) => setEditQcNo(e.target.value)} className="w-full min-h-[38px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Edit / Reset Note (Audit Trail)</label>
                <input type="text" placeholder="e.g. Stock still available in store / arrival date corrected" value={editReason} onChange={(e) => setEditReason(e.target.value)} className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditModalLot(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={savingEdit} className="px-4 py-2 rounded-xl bg-[#2563b8] text-white text-xs font-semibold cursor-pointer disabled:opacity-60">
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QC Status Update Modal */}
      {qcModalLot && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await updateMaterialQcStatus(qcModalLot, qcModalStatus, qcModalNo.trim());
              setQcModalLot(null);
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">QC Release Decision ({qcModalLot.grn})</h3>
            <p className="text-xs text-slate-500">{qcModalLot.materialName}</p>
            <select
              value={qcModalStatus}
              onChange={(e) => setQcModalStatus(e.target.value as QcStatus)}
              className="w-full min-h-[42px] text-xs px-3 rounded-xl border bg-slate-50 dark:bg-slate-800"
            >
              <option value="Pass">Pass (Release for FEFO Dispensing)</option>
              <option value="Quarantine">Quarantine (Hold)</option>
              <option value="Rejected">Rejected (Lock from Production)</option>
              <option value="Sample Not Sent">Sample Not Sent</option>
            </select>
            <input
              type="text"
              placeholder="QC Analysis / Lab Report No."
              value={qcModalNo}
              onChange={(e) => setQcModalNo(e.target.value)}
              className="w-full min-h-[42px] text-xs font-mono px-3 rounded-xl border bg-slate-50 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setQcModalLot(null)} className="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer">Save QC Decision</button>
            </div>
          </form>
        </div>
      )}

      {/* Traceability Drawer */}
      {selectedLotTrace && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Material &harr; Batch Traceability ({selectedLotTrace.grn})
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {selectedLotTrace.materialName} &middot; Arrival: <strong className="font-mono">{formatLotArrivalDisplay(selectedLotTrace)}</strong> &middot; Balance: <strong className="font-mono">{selectedLotTrace.qtyBalance} {selectedLotTrace.unit}</strong> &middot; QC: {selectedLotTrace.qcStatus}
            </p>
            {traceTransactions.length === 0 ? (
              <p className="text-xs text-slate-500 p-3 bg-slate-50 dark:bg-slate-800 rounded-xl">
                No Virtual BMR dispensing transactions recorded yet for this GRN lot.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {traceTransactions.map((tx) => (
                  <div key={tx.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs flex justify-between">
                    <div>
                      <p className="font-bold font-mono">{tx.bmrNo} &middot; {tx.batchNo}</p>
                      <p className="text-slate-500">{tx.productName}</p>
                    </div>
                    <span className="font-mono font-bold text-rose-600">-{tx.quantity} {tx.unit}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={() => setSelectedLotTrace(null)} className="px-4 py-2 rounded-xl bg-[#0b1740] text-white text-xs font-semibold cursor-pointer">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
