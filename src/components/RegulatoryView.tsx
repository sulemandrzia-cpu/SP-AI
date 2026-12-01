import React, { useMemo, useState } from 'react';
import {
  Scale,
  Calendar,
  CheckCircle2,
  XCircle,
  Sparkles,
  Search,
  AlertTriangle,
  Plus,
} from 'lucide-react';
import { useAppState } from '../contexts/AppStateContext';
import { useAuth } from '../contexts/AuthContext';
import { DRAP_PASSAGES } from '../data/drapRulesSeed';
import type { RegTask } from '../types/spai';
import { daysUntil, formatDateDdMmmYyyy } from '../utils/formatters';

export const RegulatoryView: React.FC = () => {
  const { canEditRegulatory } = useAuth();
  const {
    regTasks,
    rndFormulations,
    settings,
    serverTimeOffsetMs,
    updateSettings,
    addRegTask,
    updateRegTask,
    suggestDrapTasksWithAi,
  } = useAppState();

  const [tab, setTab] = useState<'tasks' | 'drap' | 'form7'>('tasks');
  const [taskFilter, setTaskFilter] = useState<'ALL' | 'Suggested' | 'Accepted' | 'Overdue' | 'Next7'>('ALL');
  const [drapQuery, setDrapQuery] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [focusTopic, setFocusTopic] = useState('Schedule A GMP, Label Rule 29 & Technical Staff');
  const [showNewTaskModal, setShowNewTaskModal] = useState(false);

  const [ntTitle, setNtTitle] = useState('');
  const [ntRule, setNtRule] = useState('Schedule A');
  const [ntPage, setNtPage] = useState('PDF p. 30');
  const [ntEvidence, setNtEvidence] = useState('');
  const [ntDue, setNtDue] = useState(settings.inspectionDate);
  const [ntOwner, setNtOwner] = useState('Regulatory / QA');

  const now = new Date(Date.now() + serverTimeOffsetMs);
  const inspectionDaysLeft = daysUntil(settings.inspectionDate, now);

  const acceptedTasks = useMemo(() => regTasks.filter((t) => t.acceptanceState === 'Accepted'), [regTasks]);
  const doneAccepted = useMemo(() => acceptedTasks.filter((t) => t.status === 'Done'), [acceptedTasks]);
  const completionPct = acceptedTasks.length > 0 ? Math.round((doneAccepted.length / acceptedTasks.length) * 100) : 0;

  const filteredTasks = useMemo(() => {
    return regTasks.filter((t) => {
      if (t.acceptanceState === 'Rejected' && taskFilter !== 'ALL') return false;
      if (taskFilter === 'Suggested') return t.acceptanceState === 'Suggested';
      if (taskFilter === 'Accepted') return t.acceptanceState === 'Accepted';
      if (taskFilter === 'Overdue') {
        const d = daysUntil(t.dueDate, now);
        return t.acceptanceState === 'Accepted' && t.status !== 'Done' && d !== null && d < 0;
      }
      if (taskFilter === 'Next7') {
        const d = daysUntil(t.dueDate, now);
        return t.acceptanceState === 'Accepted' && t.status !== 'Done' && d !== null && d >= 0 && d <= 7;
      }
      return true;
    });
  }, [regTasks, taskFilter, now]);

  const filteredPassages = useMemo(() => {
    const q = drapQuery.trim().toLowerCase();
    if (!q) return DRAP_PASSAGES;
    return DRAP_PASSAGES.filter(
      (p) => p.part.toLowerCase().includes(q) || p.ruleRef.toLowerCase().includes(q) || p.text.toLowerCase().includes(q),
    );
  }, [drapQuery]);

  const handleExtractAiTasks = async () => {
    setExtracting(true);
    try {
      await suggestDrapTasksWithAi(focusTopic);
    } finally {
      setExtracting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Warm Brown Regulatory Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#a86b2d] to-[#6b3e14] text-white p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <Scale className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight">Regulatory &amp; DRAP AMHP Rules 2026</h1>
            <p className="text-xs lg:text-sm text-amber-50/90 mt-0.5">
              S.R.O. 2117(I)/2026 (16-Nov-2026) Compliance Tracker &bull; Form 7 Master Link &bull; Inspection Readiness
            </p>
          </div>
        </div>

        <div className="bg-white/15 rounded-xl px-4 py-2.5 text-xs space-y-1">
          <div className="flex items-center justify-between gap-3">
            <span className="text-amber-100">Target DRAP Inspection:</span>
            <input
              type="date"
              disabled={!canEditRegulatory}
              value={settings.inspectionDate}
              onChange={(e) => updateSettings({ inspectionDate: e.target.value })}
              className="bg-white/20 text-white rounded px-2 py-0.5 font-mono text-xs"
            />
          </div>
          <p className="font-mono font-bold text-right">
            {inspectionDaysLeft !== null
              ? inspectionDaysLeft >= 0
                ? `${inspectionDaysLeft} days remaining (${formatDateDdMmmYyyy(settings.inspectionDate)})`
                : `${Math.abs(inspectionDaysLeft)} days past target date`
              : 'Set inspection date'}
          </p>
        </div>
      </div>

      {/* Disclaimer */}
      <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[#a86b2d] shrink-0" />
        <span>
          <strong>Regulatory Disclaimer:</strong> AI assists in mapping DRAP AMHP Rules 2026 clauses; qualified human review and acceptance are mandatory before compliance sign-off.
        </span>
      </div>

      {/* Completion Bar + KPIs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Accepted DRAP Checklist Readiness: <span className="font-mono text-[#a86b2d]">{completionPct}%</span>
            </h2>
            <p className="text-xs text-slate-500">
              {doneAccepted.length} of {acceptedTasks.length} accepted compliance actions completed ({regTasks.filter((t) => t.acceptanceState === 'Suggested').length} suggested awaiting decision)
            </p>
          </div>
          {canEditRegulatory && (
            <button
              type="button"
              onClick={() => setShowNewTaskModal(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold bg-[#a86b2d] text-white px-3.5 py-2 rounded-xl cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Regulatory Task
            </button>
          )}
        </div>
        <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
          <div className="h-full bg-[#a86b2d] rounded-full transition-all" style={{ width: `${completionPct}%` }} />
        </div>
      </div>

      {/* Main Full-Width Content */}
      <div className="space-y-4">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'tasks', label: `Compliance Tasks (${regTasks.length})` },
              { id: 'drap', label: 'DRAP AMHP Rules 2026 Reference' },
              { id: 'form7', label: `Form 7 Product Masters (${rndFormulations.filter((f) => f.drapApproved).length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#a86b2d] text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'tasks' && (
            <div className="space-y-4">
              {/* AI Task Extractor + Task Filters */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
                {canEditRegulatory && (
                  <div className="flex flex-col sm:flex-row gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <input
                      type="text"
                      value={focusTopic}
                      onChange={(e) => setFocusTopic(e.target.value)}
                      placeholder="Topic to extract DRAP tasks from..."
                      className="flex-1 text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      disabled={extracting}
                      onClick={handleExtractAiTasks}
                      className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold bg-[#0b1740] text-white px-4 py-2 rounded-xl cursor-pointer disabled:opacity-60"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      {extracting ? 'Extracting from DRAP 2026...' : 'Suggest Tasks via SP AI'}
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'ALL', label: 'All' },
                    { id: 'Suggested', label: 'Suggested (Review)' },
                    { id: 'Accepted', label: 'Accepted' },
                    { id: 'Overdue', label: 'Overdue' },
                    { id: 'Next7', label: 'Next 7 Days' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTaskFilter(f.id as typeof taskFilter)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        taskFilter === f.id
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                {filteredTasks.map((task) => (
                  <div
                    key={task.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5 shadow-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                            {task.ruleRef}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {task.pageRef}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              task.acceptanceState === 'Accepted'
                                ? 'bg-emerald-100 text-emerald-800'
                                : task.acceptanceState === 'Rejected'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {task.acceptanceState}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{task.title}</h3>
                      </div>

                      <span className="text-[11px] font-mono text-slate-500 flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> {formatDateDdMmmYyyy(task.dueDate)}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      <strong>Evidence Needed:</strong> {task.evidenceNeeded} &bull; <strong>Owner:</strong> {task.owner}
                    </p>

                    {canEditRegulatory && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        {task.acceptanceState === 'Suggested' ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateRegTask(task, { acceptanceState: 'Accepted' })}
                              className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Accept Task
                            </button>
                            <button
                              type="button"
                              onClick={() => updateRegTask(task, { acceptanceState: 'Rejected' })}
                              className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <select
                              value={task.status}
                              onChange={(e) => updateRegTask(task, { status: e.target.value as RegTask['status'] })}
                              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                            >
                              <option value="Pending">Pending</option>
                              <option value="In Progress">In Progress</option>
                              <option value="Done">Done</option>
                            </select>
                            <input
                              type="text"
                              defaultValue={task.evidenceNotes}
                              onBlur={(e) => {
                                if (e.target.value !== task.evidenceNotes) {
                                  updateRegTask(task, { evidenceNotes: e.target.value });
                                }
                              }}
                              placeholder="Log evidence reference..."
                              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 w-52"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'drap' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={drapQuery}
                  onChange={(e) => setDrapQuery(e.target.value)}
                  placeholder="Search Schedule A, Rule 29, Form 7, stability, water..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                {filteredPassages.map((p) => (
                  <div key={p.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#a86b2d] dark:text-amber-300">{p.ruleRef} &mdash; {p.part}</span>
                      <span className="font-mono text-[10px] text-slate-500">{p.originalPage} ({p.pdfPage})</span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{p.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'form7' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">DRAP Approved Form 7 Product Master Links</h3>
              {rndFormulations
                .filter((f) => f.drapApproved)
                .map((f) => (
                  <div key={f.id} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-900 dark:text-white">{f.productName}</span>
                      <span className="font-mono px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">{f.form7Ref}</span>
                    </div>
                    <p className="text-slate-500">{f.dosageForm} &bull; {f.version} &bull; {f.stabilityStatus}</p>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      {showNewTaskModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await addRegTask({
                title: ntTitle,
                ruleRef: ntRule,
                pageRef: ntPage,
                evidenceNeeded: ntEvidence,
                dueDate: ntDue,
                owner: ntOwner,
                status: 'Pending',
                acceptanceState: 'Accepted',
                evidenceNotes: '',
              });
              setShowNewTaskModal(false);
              setNtTitle('');
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl text-xs"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Add Regulatory Compliance Task</h3>
            <input type="text" required placeholder="Task Title *" value={ntTitle} onChange={(e) => setNtTitle(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            <div className="grid grid-cols-2 gap-2">
              <input type="text" required placeholder="Rule Ref" value={ntRule} onChange={(e) => setNtRule(e.target.value)} className="min-h-[42px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
              <input type="text" required placeholder="Page Ref" value={ntPage} onChange={(e) => setNtPage(e.target.value)} className="min-h-[42px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
              <input type="date" required value={ntDue} onChange={(e) => setNtDue(e.target.value)} className="min-h-[42px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
              <input type="text" placeholder="Owner" value={ntOwner} onChange={(e) => setNtOwner(e.target.value)} className="min-h-[42px] px-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            </div>
            <textarea rows={3} required placeholder="Evidence Required *" value={ntEvidence} onChange={(e) => setNtEvidence(e.target.value)} className="w-full p-3 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewTaskModal(false)} className="px-4 py-2 rounded-xl border font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#a86b2d] text-white font-semibold">Save Task</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
