import React, { useState } from 'react';
import {
  ShieldCheck,
  Plus,
  Download,
  Lock,
  Sparkles,
  Wrench,
  AlertOctagon,
  CheckCircle2,
} from 'lucide-react';
import { useAppState } from '../contexts/AppStateContext';
import { useAuth } from '../contexts/AuthContext';
import type { MachineItem, QaIssue, QaSop } from '../types/spai';
import { downloadDocxFromApi, downloadSopPdf } from '../utils/exporters';
import { formatDateDdMmmYyyy } from '../utils/formatters';
import { AiAssistantPanel } from './AiAssistantPanel';

export const QaView: React.FC = () => {
  const { canApproveQa, getIdToken } = useAuth();
  const {
    qaSops,
    qaIssues,
    machines,
    saveQaSop,
    approveQaSop,
    saveQaIssue,
    updateMachineStatus,
    generateSopWithAi,
    draftCapaWithAi,
  } = useAppState();

  const [tab, setTab] = useState<'sops' | 'machines' | 'issues' | 'ai'>('sops');

  // SOP Generator / Editor State
  const [showSopModal, setShowSopModal] = useState(false);
  const [editingSopId, setEditingSopId] = useState<string | undefined>(undefined);
  const [sopNum, setSopNum] = useState('');
  const [sopTitle, setSopTitle] = useState('');
  const [sopDept, setSopDept] = useState('Production');
  const [sopMachineId, setSopMachineId] = useState('');
  const [sopNotes, setSopNotes] = useState('');
  const [sopSections, setSopSections] = useState<QaSop['sections']>([
    { heading: '1. Purpose', content: '' },
    { heading: '2. Scope', content: '' },
    { heading: '3. Responsibilities', content: '' },
    { heading: '4. Procedure', content: '' },
  ]);
  const [generatingSop, setGeneratingSop] = useState(false);

  // Issue / CAPA State
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [issType, setIssType] = useState<QaIssue['issueType']>('Deviation');
  const [issTitle, setIssTitle] = useState('');
  const [issBatchRef, setIssBatchRef] = useState('');
  const [issDesc, setIssDesc] = useState('');
  const [draftingCapaId, setDraftingCapaId] = useState<string | null>(null);

  const nextSopNumber = `SN/SOP/QA/${String(qaSops.length + 10).padStart(3, '0')}`;

  const openNewSop = (machine?: MachineItem) => {
    setEditingSopId(undefined);
    setSopNum(nextSopNumber);
    setSopTitle(machine ? `Operation and Cleaning of ${machine.name}` : '');
    setSopDept(machine ? machine.department : 'Production');
    setSopMachineId(machine?.id || '');
    setSopNotes('');
    setSopSections([
      { heading: '1. Purpose', content: '' },
      { heading: '2. Scope', content: '' },
      { heading: '3. Responsibilities', content: '' },
      { heading: '4. Procedure', content: '' },
    ]);
    setShowSopModal(true);
  };

  const openRevisionFromApproved = (sop: QaSop) => {
    const verNum = Number(sop.version.replace(/[^0-9.]/g, '')) || 1;
    setEditingSopId(undefined);
    setSopNum(sop.sopNumber);
    setSopTitle(sop.title);
    setSopDept(sop.department);
    setSopMachineId(sop.machineId || '');
    setSopSections(sop.sections);
    setSopNotes(`New revision v${(verNum + 0.1).toFixed(1)} replacing ${sop.version}`);
    setShowSopModal(true);
  };

  const handleGenerateAiSections = async () => {
    if (!sopTitle.trim()) return;
    setGeneratingSop(true);
    try {
      const mName = machines.find((m) => m.id === sopMachineId)?.name || 'General Equipment';
      const generated = await generateSopWithAi({
        title: sopTitle,
        department: sopDept,
        machineName: mName,
        notes: sopNotes,
      });
      if (generated.length > 0) setSopSections(generated);
    } finally {
      setGeneratingSop(false);
    }
  };

  const handleDownloadSopWord = async (sop: QaSop) => {
    const token = await getIdToken();
    await downloadDocxFromApi('/api/docs/generate-sop-docx', sop, token, `${sop.sopNumber.replace(/\//g, '_')}.docx`);
  };

  return (
    <div className="space-y-6">
      {/* Crimson Red + Charcoal QA Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#dc2f3a] via-[#991b1b] to-[#111827] text-white p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight">Quality Assurance, SOPs &amp; CAPA</h1>
            <p className="text-xs lg:text-sm text-rose-100/90 mt-0.5">
              Controlled SOP Generator (.docx &amp; PDF), Equipment Calibration Links, and Deviation / OOS / CAPA Management
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canApproveQa && (
            <>
              <button
                type="button"
                onClick={() => openNewSop()}
                className="inline-flex items-center gap-1.5 text-xs font-bold bg-white text-rose-950 hover:bg-rose-50 px-4 py-2.5 rounded-xl cursor-pointer"
              >
                <Plus className="w-4 h-4" /> New SOP / AI Draft
              </button>
              <button
                type="button"
                onClick={() => setShowIssueModal(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 text-white px-3.5 py-2.5 rounded-xl cursor-pointer"
              >
                <AlertOctagon className="w-4 h-4" /> Log Deviation / CAPA
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { id: 'sops', label: `Controlled SOPs (${qaSops.length})` },
          { id: 'machines', label: `Machines & Calibration (${machines.length})` },
          { id: 'issues', label: `Deviations, OOS & CAPA (${qaIssues.length})` },
          { id: 'ai', label: 'QA / Machine AI Assistant' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === t.id
                ? 'bg-[#dc2f3a] text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'sops' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {qaSops.map((sop) => {
            const isApproved = sop.status === 'Approved';
            return (
              <div key={sop.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-slate-900 text-white">
                        {sop.sopNumber}
                      </span>
                      <span className="font-mono text-xs text-slate-500">{sop.version}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                          isApproved
                            ? 'bg-emerald-100 text-emerald-800'
                            : sop.status === 'Under review'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isApproved && <Lock className="w-2.5 h-2.5" />}
                        {sop.status}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">{sop.title}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {sop.department} {sop.machineName ? `• Machine: ${sop.machineName}` : ''} &bull; Effective: {sop.effectiveDate}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 max-h-36 overflow-y-auto bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl">
                  {sop.sections.map((sec, idx) => (
                    <div key={idx}>
                      <strong className="text-slate-900 dark:text-white">{sec.heading}: </strong>
                      <span>{sec.content}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDownloadSopWord(sop)}
                      className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> Word (.docx)
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadSopPdf(sop)}
                      className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                  </div>

                  {canApproveQa && (
                    <div className="flex items-center gap-2">
                      {!isApproved ? (
                        <button
                          type="button"
                          onClick={() => approveQaSop(sop)}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Lock
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openRevisionFromApproved(sop)}
                          className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                        >
                          Create New Revision
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'machines' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {machines.map((m) => {
            const linkedSop = qaSops.find((s) => s.machineId === m.id);
            return (
              <div key={m.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-xs">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="font-mono text-xs font-bold text-rose-700">{m.code}</span>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">{m.name}</h3>
                    <p className="text-xs text-slate-500">{m.department}</p>
                  </div>
                  <Wrench className="w-4 h-4 text-slate-400" />
                </div>

                <div className="text-xs font-mono text-slate-600 dark:text-slate-300 space-y-0.5">
                  <p>Last Cal: {m.lastCalibration}</p>
                  <p>Next Cal: {m.nextCalibration}</p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <select
                    disabled={!canApproveQa}
                    value={m.status}
                    onChange={(e) => updateMachineStatus(m, e.target.value as MachineItem['status'])}
                    className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="Operational">Operational</option>
                    <option value="Cleaning">Cleaning</option>
                    <option value="Maintenance">Maintenance</option>
                    <option value="Calibration Due">Calibration Due</option>
                  </select>

                  {linkedSop ? (
                    <span className="text-[11px] font-mono text-emerald-700 font-semibold">{linkedSop.sopNumber}</span>
                  ) : (
                    canApproveQa && (
                      <button
                        type="button"
                        onClick={() => openNewSop(m)}
                        className="text-[11px] font-semibold text-rose-700 hover:underline cursor-pointer"
                      >
                        + Draft SOP
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'issues' && (
        <div className="space-y-4">
          {qaIssues.map((iss) => (
            <div key={iss.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-rose-100 text-rose-800">
                      {iss.issueType}
                    </span>
                    <span className="font-mono text-xs text-slate-500">{iss.batchRef || 'General'}</span>
                    <span className="text-[11px] font-mono text-slate-400">{iss.dateDisplay}</span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{iss.title}</h3>
                </div>

                <select
                  disabled={!canApproveQa}
                  value={iss.status}
                  onChange={(e) => saveQaIssue({ ...iss, status: e.target.value as QaIssue['status'] }, iss.id)}
                  className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="Open">Open</option>
                  <option value="Under Investigation">Under Investigation</option>
                  <option value="CAPA Drafted">CAPA Drafted</option>
                  <option value="Closed">Closed</option>
                </select>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300">{iss.description}</p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-xl">
                <div>
                  <p className="font-bold text-slate-700 dark:text-slate-200">Impact</p>
                  <p className="text-slate-600 dark:text-slate-300 mt-0.5">{iss.impact || 'Pending'}</p>
                </div>
                <div>
                  <p className="font-bold text-slate-700 dark:text-slate-200">Root Cause</p>
                  <p className="text-slate-600 dark:text-slate-300 mt-0.5">{iss.rootCause || 'Under review'}</p>
                </div>
                <div>
                  <p className="font-bold text-slate-700 dark:text-slate-200">Corrective &amp; Preventive Action</p>
                  <p className="text-slate-600 dark:text-slate-300 mt-0.5">{iss.correctiveAction || iss.capaDraft || 'Pending CAPA'}</p>
                </div>
              </div>

              {canApproveQa && iss.status !== 'Closed' && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={draftingCapaId === iss.id}
                    onClick={async () => {
                      setDraftingCapaId(iss.id);
                      try {
                        const drafted = await draftCapaWithAi(iss);
                        await saveQaIssue(
                          {
                            ...iss,
                            impact: drafted.impact,
                            rootCause: drafted.rootCause,
                            correctiveAction: drafted.correctiveAction,
                            capaDraft: drafted.capaDraft,
                            status: 'CAPA Drafted',
                          },
                          iss.id,
                        );
                      } finally {
                        setDraftingCapaId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold bg-[#0b1740] text-white px-3.5 py-2 rounded-xl cursor-pointer disabled:opacity-60"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    {draftingCapaId === iss.id ? 'Drafting CAPA...' : 'Draft CAPA with SP AI'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'ai' && (
        <div className="max-w-3xl">
          <AiAssistantPanel department="QA" />
        </div>
      )}

      {/* SOP Modal */}
      {showSopModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const today = formatDateDdMmmYyyy(new Date());
              const nextYr = formatDateDdMmmYyyy(new Date(Date.now() + 364 * 24 * 60 * 60 * 1000));
              const mName = machines.find((m) => m.id === sopMachineId)?.name || '';
              await saveQaSop(
                {
                  sopNumber: sopNum,
                  title: sopTitle,
                  department: sopDept,
                  machineId: sopMachineId,
                  machineName: mName,
                  version: 'v1.0',
                  effectiveDate: today,
                  reviewDate: nextYr,
                  status: 'Draft',
                  sections: sopSections,
                },
                editingSopId,
              );
              setShowSopModal(false);
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Sindhco SOP Generator &amp; Editor</h3>
              <button
                type="button"
                disabled={generatingSop || !sopTitle.trim()}
                onClick={handleGenerateAiSections}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0b1740] text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                {generatingSop ? 'Drafting...' : 'Generate Draft Sections with AI'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input type="text" required value={sopNum} onChange={(e) => setSopNum(e.target.value)} placeholder="SOP No." className="min-h-[40px] px-3 font-mono rounded-xl border bg-slate-50 dark:bg-slate-800" />
              <input type="text" required value={sopDept} onChange={(e) => setSopDept(e.target.value)} placeholder="Department" className="min-h-[40px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
              <select value={sopMachineId} onChange={(e) => setSopMachineId(e.target.value)} className="min-h-[40px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800">
                <option value="">No specific machine</option>
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>{m.code} — {m.name}</option>
                ))}
              </select>
              <input type="text" required value={sopTitle} onChange={(e) => setSopTitle(e.target.value)} placeholder="SOP Title *" className="sm:col-span-3 min-h-[40px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
              <input type="text" value={sopNotes} onChange={(e) => setSopNotes(e.target.value)} placeholder="Instructions for AI SOP draft (optional)" className="sm:col-span-3 min-h-[40px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            </div>

            <div className="space-y-2.5">
              {sopSections.map((sec, idx) => (
                <div key={idx} className="space-y-1">
                  <input
                    type="text"
                    value={sec.heading}
                    onChange={(e) =>
                      setSopSections((prev) => prev.map((s, sIdx) => (sIdx === idx ? { ...s, heading: e.target.value } : s)))
                    }
                    className="w-full font-bold px-2.5 py-1 rounded border bg-slate-50 dark:bg-slate-800"
                  />
                  <textarea
                    rows={2}
                    value={sec.content}
                    onChange={(e) =>
                      setSopSections((prev) => prev.map((s, sIdx) => (sIdx === idx ? { ...s, content: e.target.value } : s)))
                    }
                    className="w-full p-2.5 rounded-xl border bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowSopModal(false)} className="px-4 py-2 rounded-xl border font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#dc2f3a] text-white font-semibold">Save Draft SOP</button>
            </div>
          </form>
        </div>
      )}

      {/* New QA Issue Modal */}
      {showIssueModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await saveQaIssue({
                issueType: issType,
                title: issTitle,
                dateDisplay: formatDateDdMmmYyyy(new Date()),
                description: issDesc,
                impact: '',
                rootCause: '',
                correctiveAction: '',
                capaDraft: '',
                owner: 'QA Officer',
                dueDate: '2026-12-15',
                status: 'Open',
                batchRef: issBatchRef,
              });
              setShowIssueModal(false);
              setIssTitle('');
              setIssDesc('');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl text-xs"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Log QA Deviation / Complaint / OOS</h3>
            <div className="grid grid-cols-2 gap-2">
              <select value={issType} onChange={(e) => setIssType(e.target.value as QaIssue['issueType'])} className="min-h-[40px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800">
                <option value="Deviation">Deviation</option>
                <option value="Complaint">Complaint</option>
                <option value="OOS">OOS</option>
                <option value="CAPA">CAPA</option>
              </select>
              <input type="text" placeholder="Batch / GRN Ref" value={issBatchRef} onChange={(e) => setIssBatchRef(e.target.value)} className="min-h-[40px] px-3 font-mono rounded-xl border bg-slate-50 dark:bg-slate-800" />
            </div>
            <input type="text" required placeholder="Issue Title *" value={issTitle} onChange={(e) => setIssTitle(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            <textarea rows={4} required placeholder="Full Description *" value={issDesc} onChange={(e) => setIssDesc(e.target.value)} className="w-full p-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowIssueModal(false)} className="px-4 py-2 rounded-xl border font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#dc2f3a] text-white font-semibold">Log Issue</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
