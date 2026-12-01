import React, { useMemo, useState } from 'react';
import {
  FileText,
  Download,
  CheckCircle2,
  AlertTriangle,
  Play,
  Upload,
  Search,
  Layers,
} from 'lucide-react';
import { useAppState } from '../contexts/AppStateContext';
import { useAuth } from '../contexts/AuthContext';
import type { BmrTemplate, DosageForm, NavSection, UploadedDocument } from '../types/spai';
import { DRAP_DOC_META, DRAP_PASSAGES } from '../data/drapRulesSeed';
import { scaleBmrFromTemplate } from '../utils/bmrScaling';
import { downloadBmrPdf, downloadDocxFromApi } from '../utils/exporters';
import { formatDateDdMmmYyyy, makeSafeId } from '../utils/formatters';

interface BmrDocumentsViewProps {
  onNavigate: (section: NavSection, targetId?: string) => void;
}

export const BmrDocumentsView: React.FC<BmrDocumentsViewProps> = ({ onNavigate }) => {
  const { getIdToken, canEditProduction, canApproveQa } = useAuth();
  const {
    bmrTemplates,
    bmrCounter,
    stageConfigs,
    uploadedDocuments,
    suggestNextBatchNo,
    saveBmrTemplate,
    createBatch,
    addUploadedDocument,
  } = useAppState();

  const [activeTab, setActiveTab] = useState<'generator' | 'onboarding' | 'library'>('generator');

  // BMR Generator State
  const [selectedTplId, setSelectedTplId] = useState<string>(bmrTemplates[0]?.id || '');
  const selectedTemplate = useMemo(
    () => bmrTemplates.find((t) => t.id === selectedTplId) || bmrTemplates[0],
    [bmrTemplates, selectedTplId],
  );
  const [targetSizeInput, setTargetSizeInput] = useState<string>(String(selectedTemplate?.batchSize || 500));
  const [batchNoInput, setBatchNoInput] = useState<string>(
    () => suggestNextBatchNo(selectedTemplate?.productName || 'Kufsin Syrup 120 ml').suggested,
  );
  const [downloadingDocx, setDownloadingDocx] = useState(false);
  const [genMessage, setGenMessage] = useState<string | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  // Onboarding New Template Modal
  const [showAddTplModal, setShowAddTplModal] = useState(false);
  const [newTplName, setNewTplName] = useState('');
  const [newTplForm, setNewTplForm] = useState<DosageForm>('Syrup');
  const [newTplSize, setNewTplSize] = useState('500');
  const [newTplUnit, setNewTplUnit] = useState('liters');
  const [newTplUnitSize, setNewTplUnitSize] = useState('120');
  const [newTplUnitSizeUnit, setNewTplUnitSizeUnit] = useState('ml');
  const [newTplForm7, setNewTplForm7] = useState('');

  // Library Search & Upload
  const [docSearch, setDocSearch] = useState('');
  const [showUploadDoc, setShowUploadDoc] = useState(false);
  const [upDocType, setUpDocType] = useState<UploadedDocument['docType']>('Guideline');
  const [upTitle, setUpTitle] = useState('');
  const [upVersion, setUpVersion] = useState('v1.0');
  const [upFileName, setUpFileName] = useState('');
  const [upText, setUpText] = useState('');

  const scaledResult = useMemo(() => {
    if (!selectedTemplate) return null;
    const sizeNum = Number(targetSizeInput) || selectedTemplate.batchSize;
    return scaleBmrFromTemplate(selectedTemplate, sizeNum);
  }, [selectedTemplate, targetSizeInput]);

  const nextBmrNo = `${bmrCounter.prefix}${String(bmrCounter.lastNumber + 1).padStart(bmrCounter.digits, '0')}`;

  const handleTemplateSelect = (id: string) => {
    setSelectedTplId(id);
    const t = bmrTemplates.find((tpl) => tpl.id === id);
    if (t) {
      setTargetSizeInput(String(t.batchSize));
      setBatchNoInput(suggestNextBatchNo(t.productName).suggested);
    }
  };

  const handleDownloadWordBmr = async () => {
    if (!selectedTemplate || !scaledResult) return;
    setDownloadingDocx(true);
    setGenError(null);
    setGenMessage(null);
    try {
      const token = await getIdToken();
      const stageNames = (stageConfigs[selectedTemplate.dosageForm] || []).map((s) => s.name);
      await downloadDocxFromApi(
        '/api/docs/generate-bmr-docx',
        {
          productName: selectedTemplate.productName,
          dosageForm: selectedTemplate.dosageForm,
          bmrNo: `${nextBmrNo} (PREVIEW)`,
          batchNo: batchNoInput || 'TBD',
          batchSize: scaledResult.targetBatchSize,
          batchUnit: scaledResult.targetBatchUnit,
          packSize: scaledResult.packSize,
          packConfig: scaledResult.packConfig,
          shelfLifeMonths: selectedTemplate.shelfLifeMonths,
          revision: selectedTemplate.revision,
          effectiveDate: selectedTemplate.effectiveDate,
          form7Ref: selectedTemplate.form7Ref,
          ingredients: scaledResult.ingredients.map((i) => ({
            name: i.name,
            role: i.role,
            scaledQty: i.scaledQty,
            unit: i.unit,
            labelClaimPerUnit: i.labelClaimPerUnit,
          })),
          manualReviewItems: scaledResult.manualReviewChecklist,
          stages: stageNames,
        },
        token,
        `BMR_${selectedTemplate.productName.replace(/\s+/g, '_')}_DRAFT.docx`,
      );
      setGenMessage('Word (.docx) Draft BMR downloaded with synchronized Formula & RMS tables.');
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Word export failed');
    } finally {
      setDownloadingDocx(false);
    }
  };

  const handleDownloadPdfBmr = () => {
    if (!selectedTemplate || !scaledResult) return;
    const stageNames = (stageConfigs[selectedTemplate.dosageForm] || []).map((s) => s.name);
    downloadBmrPdf({
      template: selectedTemplate,
      scaled: scaledResult,
      bmrNo: `${nextBmrNo} (DRAFT)`,
      batchNo: batchNoInput || 'TBD',
      stages: stageNames,
    });
    setGenMessage('Draft BMR PDF downloaded.');
  };

  const handleOpenAsVirtualBmr = async () => {
    if (!selectedTemplate || !scaledResult) return;
    setGenError(null);
    try {
      const created = await createBatch({
        productName: selectedTemplate.productName,
        dosageForm: selectedTemplate.dosageForm,
        batchSize: scaledResult.targetBatchSize,
        batchUnit: scaledResult.targetBatchUnit,
        unitSize: `${selectedTemplate.unitSize} ${selectedTemplate.unitSizeUnit}`,
        packSize: scaledResult.packSize,
        packConfig: scaledResult.packConfig,
        batchNo: batchNoInput.trim() || suggestNextBatchNo(selectedTemplate.productName).suggested,
        template: selectedTemplate,
      });
      onNavigate('production', created.id);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Failed to create Virtual BMR');
    }
  };

  const filteredDrap = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return DRAP_PASSAGES;
    return DRAP_PASSAGES.filter(
      (p) =>
        p.part.toLowerCase().includes(q) ||
        p.ruleRef.toLowerCase().includes(q) ||
        p.text.toLowerCase().includes(q),
    );
  }, [docSearch]);

  return (
    <div className="space-y-6">
      {/* Amber Gold Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#c58a1b] to-[#92400e] text-white p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <FileText className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight">BMR Templates, Scaling Generator &amp; Document Library</h1>
            <p className="text-xs lg:text-sm text-amber-50/90 mt-0.5">
              Onboard BMRs with Form 7 vs RMS comparison, generate scaled Word (.docx) &amp; PDF drafts, and manage controlled DRAP 2026 documents
            </p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { id: 'generator', label: 'BMR Scaling Generator (.docx / PDF)' },
          { id: 'onboarding', label: `BMR Template Library & Mismatches (${bmrTemplates.length})` },
          { id: 'library', label: 'Controlled Document Library' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as typeof activeTab)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              activeTab === t.id
                ? 'bg-[#c58a1b] text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'generator' && selectedTemplate && scaledResult && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Controls */}
          <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-xs">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Configure Batch Scaling</h2>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Confirmed Product Template</label>
              <select
                value={selectedTemplate.id}
                onChange={(e) => handleTemplateSelect(e.target.value)}
                className="w-full min-h-[44px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {bmrTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.productName} ({t.dosageForm} &bull; Base {t.batchSize} {t.batchUnit})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Target Batch Size ({selectedTemplate.batchUnit})
                </label>
                <input
                  type="number"
                  step="any"
                  value={targetSizeInput}
                  onChange={(e) => setTargetSizeInput(e.target.value)}
                  className="w-full min-h-[44px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Batch No.</label>
                <input
                  type="text"
                  value={batchNoInput}
                  onChange={(e) => setBatchNoInput(e.target.value)}
                  className="w-full min-h-[44px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {[150, 300, 500, 60, 40, 15].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTargetSizeInput(String(preset))}
                  className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {preset} {selectedTemplate.batchUnit}
                </button>
              ))}
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs space-y-1">
              <p className="font-bold text-amber-900 dark:text-amber-200">Calculated Pack Size</p>
              <p className="font-mono font-semibold text-slate-900 dark:text-white">{scaledResult.packConfig}</p>
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                Form 7 Ref: {selectedTemplate.form7Ref} &bull; {selectedTemplate.revision}
              </p>
            </div>

            {genMessage && <p className="text-xs text-emerald-700 bg-emerald-50 p-2.5 rounded-lg">{genMessage}</p>}
            {genError && <p className="text-xs text-rose-700 bg-rose-50 p-2.5 rounded-lg">{genError}</p>}

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleDownloadWordBmr}
                disabled={downloadingDocx}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#0b1740] hover:bg-[#142766] text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {downloadingDocx ? 'Building Word (.docx)...' : 'Download Word (.docx) — DRAFT'}
              </button>
              <button
                type="button"
                onClick={handleDownloadPdfBmr}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Printable PDF — DRAFT
              </button>
              {canEditProduction && (
                <button
                  type="button"
                  onClick={handleOpenAsVirtualBmr}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#16a34a] hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  Issue {nextBmrNo} &amp; Open Virtual BMR
                </button>
              )}
            </div>
          </div>

          {/* Synchronized Preview */}
          <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-rose-100 text-rose-800">
                  DRAFT &mdash; NOT FOR PRODUCTION UNTIL QA APPROVED
                </span>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-1.5">
                  {selectedTemplate.productName} &mdash; {scaledResult.targetBatchSize} {scaledResult.targetBatchUnit}
                </h3>
              </div>
              <div className="text-right text-xs">
                <p className="font-mono font-bold text-slate-900 dark:text-white">{scaledResult.packConfig}</p>
                <p className="text-slate-500">Scaling mode: {selectedTemplate.scalingMode}</p>
              </div>
            </div>

            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                scaledResult.reconciliationOk
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{scaledResult.reconciliationNote}</span>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Synchronized Master Formula, RMS Requisition &amp; Dispensing Slip
              </h4>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Sr.</th>
                      <th className="py-2.5 px-3">Ingredient</th>
                      <th className="py-2.5 px-3">Role</th>
                      <th className="py-2.5 px-3">Label Claim / Basis</th>
                      <th className="py-2.5 px-3 text-right">Scaled Batch Qty (Master = RMS = Slip)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {scaledResult.ingredients.map((ing, idx) => (
                      <tr key={ing.name}>
                        <td className="py-2.5 px-3 font-mono text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">{ing.name}</td>
                        <td className="py-2.5 px-3">{ing.role}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">{ing.labelClaimPerUnit}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-[#0b1740] dark:text-amber-300">
                          {ing.scaledQty.toFixed(3)} {ing.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Manual Review Items Before QA Release
              </h4>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                {scaledResult.manualReviewChecklist.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'onboarding' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Side-by-side Form 7 Master vs BMR Table vs RMS Requisition comparison with explicit QA confirmation gate.
            </p>
            {canApproveQa && (
              <button
                type="button"
                onClick={() => setShowAddTplModal(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold bg-[#c58a1b] text-white px-4 py-2 rounded-xl cursor-pointer"
              >
                <Layers className="w-4 h-4" />
                Onboard New BMR Template
              </button>
            )}
          </div>

          <div className="space-y-4">
            {bmrTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">{tpl.productName}</h3>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          tpl.confirmed ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {tpl.confirmed ? 'Confirmed Master' : 'Needs Review'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {tpl.dosageForm} &bull; {tpl.batchSize} {tpl.batchUnit} &bull; {tpl.packConfig} &bull; {tpl.form7Ref} ({tpl.fileName})
                    </p>
                  </div>

                  {!tpl.confirmed && canApproveQa && (
                    <button
                      type="button"
                      onClick={() => saveBmrTemplate({ ...tpl, confirmed: true })}
                      className="text-xs font-semibold bg-emerald-600 text-white px-3.5 py-2 rounded-xl cursor-pointer"
                    >
                      Confirm &amp; Lock Template
                    </button>
                  )}
                </div>

                {tpl.mismatches.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                      Detected File / RMS / Form 7 Mismatches ({tpl.mismatches.length})
                    </p>
                    <div className="overflow-x-auto border border-amber-200 dark:border-amber-800/60 rounded-xl">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200">
                          <tr>
                            <th className="py-2 px-3">Field</th>
                            <th className="py-2 px-3">BMR Value</th>
                            <th className="py-2 px-3">RMS / File Value</th>
                            <th className="py-2 px-3">Form 7 Reference</th>
                            <th className="py-2 px-3">Resolution</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-amber-100 dark:divide-amber-900/40">
                          {tpl.mismatches.map((mm, mIdx) => (
                            <tr key={mIdx}>
                              <td className="py-2 px-3 font-semibold">{mm.field}</td>
                              <td className="py-2 px-3">{mm.bmrValue}</td>
                              <td className="py-2 px-3">{mm.rmsOrFileValue}</td>
                              <td className="py-2 px-3 font-semibold text-emerald-700">{mm.form7Reference}</td>
                              <td className="py-2 px-3">
                                <select
                                  value={mm.resolution || 'Pending'}
                                  disabled={!canApproveQa}
                                  onChange={(e) => {
                                    const nextRes = e.target.value as typeof mm.resolution;
                                    const nextMismatches = tpl.mismatches.map((x, idx) =>
                                      idx === mIdx ? { ...x, resolution: nextRes } : x,
                                    );
                                    saveBmrTemplate({ ...tpl, mismatches: nextMismatches });
                                  }}
                                  className="text-xs px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                                >
                                  <option value="Pending">Pending</option>
                                  <option value="Use Form 7 Reference">Use Form 7 Reference</option>
                                  <option value="Use BMR Value">Use BMR Value</option>
                                  <option value="Use RMS/File Value">Use RMS/File Value</option>
                                </select>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'library' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="Search DRAP AMHP Rules 2026 & controlled documents..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowUploadDoc(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold bg-[#0b1740] text-white px-4 py-2.5 rounded-xl cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Upload Controlled Document
            </button>
          </div>

          {/* Indexed DRAP Document Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                  DRAP Rule &bull; Indexed ({DRAP_DOC_META.totalPdfPages} PDF pages)
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">{DRAP_DOC_META.title}</h3>
                <p className="text-xs text-slate-500">
                  File: {DRAP_DOC_META.fileName} &bull; Notified: {DRAP_DOC_META.notificationDate}
                </p>
              </div>
              <a
                href="/assets/aistudio/DRAP_AMHP_Rules_2026_Nutraceutical_Extract_e0a00a85.pdf"
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-blue-600 hover:underline"
              >
                Open Source PDF
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pr-1">
              {filteredDrap.map((p) => (
                <div key={p.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#a86b2d] dark:text-amber-300">{p.ruleRef}</span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {p.originalPage} ({p.pdfPage})
                    </span>
                  </div>
                  <p className="font-semibold text-slate-900 dark:text-white">{p.part}</p>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{p.text}</p>
                </div>
              ))}
            </div>
          </div>

          {uploadedDocuments.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Additional Uploaded Sindhco Documents ({uploadedDocuments.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {uploadedDocuments.map((d) => (
                  <div key={d.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-900 dark:text-white">{d.title}</span>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{d.docType}</span>
                    </div>
                    <p className="text-slate-500">
                      {d.fileName} &bull; {d.version} &bull; {d.dateDisplay}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Upload Document Modal */}
      {showUploadDoc && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!upTitle.trim() || !upText.trim()) return;
              await addUploadedDocument({
                docType: upDocType,
                title: upTitle.trim(),
                version: upVersion.trim() || 'v1.0',
                dateDisplay: formatDateDdMmmYyyy(new Date()),
                fileName: upFileName.trim() || `${upTitle.trim().replace(/\s+/g, '_')}.txt`,
                passages: [{ page: '1', text: upText.trim().slice(0, 6000) }],
              });
              setShowUploadDoc(false);
              setUpTitle('');
              setUpText('');
              setUpFileName('');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Upload Controlled Document for AI Grounding</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
                <select
                  value={upDocType}
                  onChange={(e) => setUpDocType(e.target.value as UploadedDocument['docType'])}
                  className="w-full min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="Form 7">Form 7</option>
                  <option value="DRAP Rule">DRAP Rule</option>
                  <option value="SOP Format">SOP Format</option>
                  <option value="Pharmacopoeia">Pharmacopoeia</option>
                  <option value="Guideline">Guideline</option>
                  <option value="Production History">Production History</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Version</label>
                <input
                  type="text"
                  value={upVersion}
                  onChange={(e) => setUpVersion(e.target.value)}
                  className="w-full min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Document Title *</label>
              <input
                type="text"
                required
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                placeholder="e.g., Form 7 Approved Specification — Gripy Syrup"
                className="w-full min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Load Text File (Optional) or Paste Excerpt *</label>
              <input
                type="file"
                accept=".txt,.csv,.md,.json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setUpFileName(file.name);
                  if (!upTitle) setUpTitle(file.name);
                  setUpText(await file.text());
                }}
                className="text-xs mb-2 block"
              />
              <textarea
                rows={5}
                required
                value={upText}
                onChange={(e) => setUpText(e.target.value)}
                placeholder="Paste document text or specification excerpt..."
                className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowUploadDoc(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#0b1740] text-white text-xs font-semibold">
                Index Document
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Onboard New Template Modal */}
      {showAddTplModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newTplName.trim()) return;
              const tpl: BmrTemplate = {
                id: makeSafeId(`tpl_${newTplName}`),
                productName: newTplName.trim(),
                dosageForm: newTplForm,
                batchSize: Number(newTplSize) || 100,
                batchUnit: newTplUnit,
                unitSize: Number(newTplUnitSize) || 100,
                unitSizeUnit: newTplUnitSizeUnit,
                packSize: 1000,
                packConfig: `${newTplUnitSize} ${newTplUnitSizeUnit} pack`,
                shelfLifeMonths: 24,
                revision: 'Rev-01',
                effectiveDate: formatDateDdMmmYyyy(new Date()),
                form7Ref: newTplForm7 || 'DRAP-F7-NEW',
                fileName: `${newTplName.trim().replace(/\s+/g, '_')}.docx`,
                confirmed: false,
                scalingMode: newTplUnit === 'liters' ? 'liquid_10ml' : 'per_unit',
                ingredients: [
                  { name: 'Primary Active Extract', role: 'Active', qtyPerBatch: 5, unit: 'kg', labelClaimPerUnit: '100 mg / unit' },
                  { name: 'Pharmaceutical Base / Vehicle', role: 'Excipient', qtyPerBatch: 95, unit: 'kg', labelClaimPerUnit: 'q.s.' },
                ],
                mismatches: [],
                manualReviewItems: ['Verify Form 7 master quantities and equipment capacities before QA approval.'],
              };
              await saveBmrTemplate(tpl);
              setShowAddTplModal(false);
              setNewTplName('');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Onboard New BMR Template</h3>
            <input
              type="text"
              required
              placeholder="Product Name"
              value={newTplName}
              onChange={(e) => setNewTplName(e.target.value)}
              className="w-full min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newTplForm}
                onChange={(e) => setNewTplForm(e.target.value as DosageForm)}
                className="min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {(['Tablet', 'Capsule', 'Sachet', 'Syrup', 'Lotion', 'Drops', 'Balm'] as DosageForm[]).map((df) => (
                  <option key={df} value={df}>{df}</option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Form 7 Ref"
                value={newTplForm7}
                onChange={(e) => setNewTplForm7(e.target.value)}
                className="min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <input
                type="number"
                placeholder="Batch Size"
                value={newTplSize}
                onChange={(e) => setNewTplSize(e.target.value)}
                className="min-h-[42px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <input
                type="text"
                placeholder="Batch Unit (liters/kg)"
                value={newTplUnit}
                onChange={(e) => setNewTplUnit(e.target.value)}
                className="min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <input
                type="number"
                placeholder="Unit Size"
                value={newTplUnitSize}
                onChange={(e) => setNewTplUnitSize(e.target.value)}
                className="min-h-[42px] text-xs font-mono px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <input
                type="text"
                placeholder="Unit (ml/mg/g)"
                value={newTplUnitSizeUnit}
                onChange={(e) => setNewTplUnitSizeUnit(e.target.value)}
                className="min-h-[42px] text-xs px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddTplModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#c58a1b] text-white text-xs font-semibold">
                Save for QA Review
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
