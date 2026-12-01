import React, { useMemo, useState } from 'react';
import {
  FlaskConical,
  Plus,
  Lock,
  ShieldCheck,
  CheckCircle2,
  Beaker,
  MessageSquare,
  ArrowLeft,
  Sparkles,
} from 'lucide-react';
import { useAppState } from '../contexts/AppStateContext';
import { useAuth } from '../contexts/AuthContext';
import type { DosageForm, RndTask } from '../types/spai';
import { formatDateDdMmmYyyy } from '../utils/formatters';
import { AiAssistantPanel } from './AiAssistantPanel';

export const RndView: React.FC = () => {
  const { canEditRnd } = useAuth();
  const { rndTasks, rndFormulations, settings, addRndTask, updateRndTask, saveRndFormulation } = useAppState();

  const [tab, setTab] = useState<'tasks' | 'formulations' | 'stability'>('tasks');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [projectChatHidden, setProjectChatHidden] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<RndTask['studyType']>('Formulation Trial');
  const [newProductLink, setNewProductLink] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newDue, setNewDue] = useState('2026-12-15');
  const [creatingProject, setCreatingProject] = useState(false);

  const [showNewFormModal, setShowNewFormModal] = useState(false);
  const [frmName, setFrmName] = useState('');
  const [frmDosage, setFrmDosage] = useState<DosageForm>('Syrup');
  const [frmVersion, setFrmVersion] = useState('Trial R&D-01');
  const [frmRef, setFrmRef] = useState('');
  const [frmNotes, setFrmNotes] = useState('');
  const [frmIngredientsText, setFrmIngredientsText] = useState('Active Extract | 100 mg / 10 ml | Active');

  const stabilityTasks = rndTasks.filter((t) => t.studyType === 'Stability Study');

  const activeProject = useMemo(
    () => (activeProjectId ? rndTasks.find((t) => t.id === activeProjectId) || null : null),
    [rndTasks, activeProjectId],
  );

  // Full-page Dedicated AI Chatbot view when an R&D Project is opened
  if (activeProject) {
    const projectChatKey = `rnd_${activeProject.id}`.slice(0, 40);
    const projectPrompts = [
      `Suggest key formulation & stability considerations for ${activeProject.title}`,
      `What excipients, preservatives, or stabilizers work best for ${activeProject.productLink || activeProject.title}?`,
      `Design a DRAP & ICH Q1A stability testing protocol for ${activeProject.title}`,
      `What common manufacturing defects or incompatibility risks should R&D test first?`,
    ];

    return (
      <div className="space-y-4">
        {/* Project Header Bar */}
        <div className="rounded-2xl bg-gradient-to-r from-[#0f172a] via-[#1e1b4b] to-[#6d28d9] text-white p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={() => setActiveProjectId(null)}
              className="mt-0.5 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              All R&amp;D Projects
            </button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-violet-500/30 border border-violet-300/30">
                  {activeProject.studyType}
                </span>
                {activeProject.productLink && (
                  <span className="text-[11px] font-mono text-violet-200">{activeProject.productLink}</span>
                )}
                <span className="text-[11px] font-mono text-violet-200/80">
                  Due: {formatDateDdMmmYyyy(activeProject.dueDate)}
                </span>
              </div>
              <h1 className="text-lg lg:text-xl font-bold mt-1">{activeProject.title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              disabled={!canEditRnd}
              value={activeProject.status}
              onChange={(e) => updateRndTask(activeProject, { status: e.target.value as RndTask['status'] })}
              className="text-xs px-3 py-2 rounded-xl bg-slate-900/90 border border-white/20 text-white font-semibold"
            >
              <option value="Open">Open</option>
              <option value="In Progress">In Progress</option>
              <option value="Done">Done</option>
            </select>
          </div>
        </div>

        {/* Project Topic Notes + Full AI Chatbot Page (with Hide option) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className={`${projectChatHidden ? 'xl:col-span-12' : 'xl:col-span-4'} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <Sparkles className="w-4 h-4 text-violet-600" />
                Project Topic &amp; Research Brief
              </div>
              {projectChatHidden && (
                <button
                  type="button"
                  onClick={() => setProjectChatHidden(false)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#7c3aed] text-white hover:bg-violet-700 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Show AI Chat
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              This dedicated AI Chatbot is open-ended like Gemini &amp; ChatGPT for your R&amp;D topic. Ask any chemistry, formulation, excipient, dosing, ICH stability, DRAP, or process question.
            </p>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Project Notes / Parameters
              </label>
              <textarea
                rows={5}
                disabled={!canEditRnd}
                defaultValue={activeProject.notes}
                onBlur={(e) => {
                  const nextNotes = e.target.value;
                  if (nextNotes !== activeProject.notes) {
                    updateRndTask(activeProject, { notes: nextNotes });
                  }
                }}
                placeholder="Write formulation goals, target pH, active ingredients, or trial notes..."
                className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
          </div>

          {!projectChatHidden && (
            <div className="xl:col-span-8">
              <AiAssistantPanel
                key={projectChatKey}
                department={projectChatKey}
                mode="rnd_open"
                projectContext={{
                  title: activeProject.title,
                  studyType: activeProject.studyType,
                  productLink: activeProject.productLink,
                  notes: activeProject.notes,
                }}
                headerTitle={`R&D AI Chat — ${activeProject.title}`}
                headerSubtitle={`${activeProject.studyType}${activeProject.productLink ? ` • ${activeProject.productLink}` : ''} • Ask anything freely`}
                welcomeText={`Welcome to your R&D AI Workspace for "${activeProject.title}". Ask anything on this topic—excipient selection, formulation design, taste masking, ICH/DRAP stability testing, incompatibilities, dosing, or manufacturing scale-up.`}
                inputPlaceholder={`Ask anything about "${activeProject.title}"...`}
                quickPrompts={projectPrompts}
                fullHeight
                onHide={() => setProjectChatHidden(true)}
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Dark Charcoal + Purple R&D Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0f172a] via-[#1e1b4b] to-[#7c3aed] text-white p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <FlaskConical className="w-6 h-6 text-violet-200" />
          </div>
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight">R&amp;D Innovation &amp; AI Project Workspace</h1>
            <p className="text-xs lg:text-sm text-violet-100/90 mt-0.5">
              Create &amp; Open Any R&amp;D Project for a Dedicated AI Chatbot &bull; Formulation Trials &bull; Stability Tracker
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-black/30 border border-white/15 text-xs font-semibold">
          {settings.aiReadFormulationData ? (
            <>
              <ShieldCheck className="w-4 h-4 text-amber-300" />
              <span>AI Formulation Reading: ON</span>
            </>
          ) : (
            <>
              <Lock className="w-4 h-4 text-violet-300" />
              <span>AI Formulation Reading: OFF (Protected)</span>
            </>
          )}
        </div>
      </div>

      <div className="space-y-4">
        {/* Full-Width R&D Workspace */}
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'tasks', label: `R&D Projects & Trials (${rndTasks.length})` },
              { id: 'formulations', label: `Formulations (${rndFormulations.length})` },
              { id: 'stability', label: `Pending Stability (${stabilityTasks.filter((t) => t.status !== 'Done').length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#7c3aed] text-white'
                    : 'bg-slate-900 text-slate-200 border border-slate-800 hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'tasks' && (
            <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">R&amp;D Projects &amp; Trial Studies</h2>
                <span className="text-[11px] text-violet-300">Click any project to open its AI Chatbot page</span>
              </div>

              {canEditRnd && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newTitle.trim() || creatingProject) return;
                    setCreatingProject(true);
                    try {
                      const created = await addRndTask({
                        title: newTitle.trim(),
                        notes: newNotes.trim(),
                        productLink: newProductLink.trim(),
                        dueDate: newDue,
                        status: 'Open',
                        studyType: newType,
                      });
                      setNewTitle('');
                      setNewNotes('');
                      setNewProductLink('');
                      setActiveProjectId(created.id);
                    } finally {
                      setCreatingProject(false);
                    }
                  }}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2"
                >
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="New R&D project or topic (e.g. Sugar-Free Zinc Syrup Trial)..."
                    className="sm:col-span-6 min-h-[42px] text-xs px-3 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as RndTask['studyType'])}
                    className="sm:col-span-3 min-h-[42px] text-xs px-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  >
                    <option value="Formulation Trial">Formulation Trial</option>
                    <option value="Stability Study">Stability Study</option>
                    <option value="Task">Task</option>
                  </select>
                  <input
                    type="date"
                    value={newDue}
                    onChange={(e) => setNewDue(e.target.value)}
                    className="sm:col-span-3 min-h-[42px] text-xs px-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                  <input
                    type="text"
                    value={newProductLink}
                    onChange={(e) => setNewProductLink(e.target.value)}
                    placeholder="Linked Product (optional)"
                    className="sm:col-span-5 min-h-[38px] text-xs px-3 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                  <input
                    type="text"
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    placeholder="Research goal / notes (optional)"
                    className="sm:col-span-7 min-h-[38px] text-xs px-3 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                  <button
                    type="submit"
                    disabled={creatingProject}
                    className="sm:col-span-12 min-h-[40px] rounded-xl bg-[#7c3aed] hover:bg-violet-600 text-white text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" />
                    {creatingProject ? 'Creating & Opening AI Chat...' : 'Create R&D Project & Open AI Chatbot'}
                  </button>
                </form>
              )}

              <div className="space-y-2.5">
                {rndTasks.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => setActiveProjectId(t.id)}
                    className="p-3.5 rounded-xl bg-slate-900 hover:bg-slate-800/90 border border-slate-800 hover:border-violet-600/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-violet-950 text-violet-300 border border-violet-800">
                          {t.studyType}
                        </span>
                        {t.productLink && (
                          <span className="text-[10px] font-mono text-slate-300 bg-slate-800 px-2 py-0.5 rounded">
                            {t.productLink}
                          </span>
                        )}
                        <span className="text-[11px] font-mono text-slate-400">{formatDateDdMmmYyyy(t.dueDate)}</span>
                      </div>
                      <p className="text-xs font-semibold text-white">{t.title}</p>
                      {t.notes && <p className="text-[11px] text-slate-400 mt-0.5">{t.notes}</p>}
                    </div>

                    <div
                      className="flex items-center gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveProjectId(t.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#7c3aed] hover:bg-violet-600 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Open AI Chat
                      </button>

                      <select
                        disabled={!canEditRnd}
                        value={t.status}
                        onChange={(e) => updateRndTask(t, { status: e.target.value as RndTask['status'] })}
                        className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white"
                      >
                        <option value="Open">Open</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Done">Done</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'formulations' && (
            <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">Formulations (Draft Trials vs DRAP Form 7 Master)</h2>
                {canEditRnd && (
                  <button
                    type="button"
                    onClick={() => setShowNewFormModal(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold bg-[#7c3aed] text-white px-3.5 py-2 rounded-xl cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> New Trial Formulation
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {rndFormulations.map((f) => (
                  <div key={f.id} className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white">{f.productName}</h3>
                        <p className="text-[11px] text-slate-400">
                          {f.dosageForm} &bull; {f.version} &bull; {f.form7Ref}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${
                          f.drapApproved
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                            : 'bg-violet-950 text-violet-300 border border-violet-700'
                        }`}
                      >
                        {f.drapApproved ? 'DRAP Form 7 Approved' : 'Draft / Trial'}
                      </span>
                    </div>

                    <div className="overflow-x-auto border border-slate-800 rounded-lg">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-800/80 text-slate-300">
                          <tr>
                            <th className="py-1.5 px-3">Ingredient</th>
                            <th className="py-1.5 px-3">Per-Unit Qty</th>
                            <th className="py-1.5 px-3">Role</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {f.perUnitFormula.map((row, idx) => (
                            <tr key={idx}>
                              <td className="py-1.5 px-3">{row.ingredient}</td>
                              <td className="py-1.5 px-3 font-mono text-violet-300">{row.quantity}</td>
                              <td className="py-1.5 px-3 text-slate-400">{row.role}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[11px] text-slate-400">{f.stabilityStatus} &mdash; {f.trialNotes}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'stability' && (
            <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Beaker className="w-4 h-4 text-violet-400" />
                Pending &amp; Ongoing Stability Studies
              </h2>
              {stabilityTasks.map((st) => (
                <div
                  key={st.id}
                  onClick={() => setActiveProjectId(st.id)}
                  className="p-4 rounded-xl bg-slate-900 hover:bg-slate-800/80 border border-slate-800 space-y-1 cursor-pointer"
                >
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-xs font-bold text-white">{st.title}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveProjectId(st.id);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#7c3aed] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <MessageSquare className="w-3 h-3" /> Open AI Chat
                    </button>
                  </div>
                  <p className="text-xs text-slate-400">{st.notes}</p>
                  <p className="text-[11px] text-slate-500">Product: {st.productLink} &bull; Due: {formatDateDdMmmYyyy(st.dueDate)} &bull; Status: {st.status}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showNewFormModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const parsedRows = frmIngredientsText
                .split('\n')
                .map((line) => line.split('|').map((s) => s.trim()))
                .filter((parts) => parts[0])
                .map((parts) => ({
                  ingredient: parts[0],
                  quantity: parts[1] || 'q.s.',
                  role: parts[2] || 'Excipient',
                }));
              await saveRndFormulation({
                productName: frmName,
                version: frmVersion,
                drapApproved: false,
                form7Ref: frmRef || 'Draft Trial',
                dosageForm: frmDosage,
                perUnitFormula: parsedRows,
                trialNotes: frmNotes,
                stabilityStatus: 'Pending Stability Study',
              });
              setShowNewFormModal(false);
              setFrmName('');
            }}
            className="bg-slate-900 text-white border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl text-xs"
          >
            <h3 className="text-base font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-violet-400" />
              Create Draft Trial Formulation
            </h3>
            <input type="text" required placeholder="Product Name *" value={frmName} onChange={(e) => setFrmName(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl bg-slate-800 border border-slate-700" />
            <div className="grid grid-cols-2 gap-2">
              <select value={frmDosage} onChange={(e) => setFrmDosage(e.target.value as DosageForm)} className="min-h-[40px] px-3 rounded-xl bg-slate-800 border border-slate-700">
                {(['Tablet', 'Capsule', 'Sachet', 'Syrup', 'Lotion', 'Drops', 'Balm'] as DosageForm[]).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <input type="text" placeholder="Trial Version" value={frmVersion} onChange={(e) => setFrmVersion(e.target.value)} className="min-h-[40px] px-3 rounded-xl bg-slate-800 border border-slate-700" />
            </div>
            <input type="text" placeholder="Linked Form 7 Ref" value={frmRef} onChange={(e) => setFrmRef(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl bg-slate-800 border border-slate-700" />
            <textarea rows={4} value={frmIngredientsText} onChange={(e) => setFrmIngredientsText(e.target.value)} placeholder="Ingredient | Qty | Role (one per line)" className="w-full p-3 rounded-xl bg-slate-800 border border-slate-700 font-mono" />
            <input type="text" placeholder="Trial Notes" value={frmNotes} onChange={(e) => setFrmNotes(e.target.value)} className="w-full min-h-[40px] px-3 rounded-xl bg-slate-800 border border-slate-700" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewFormModal(false)} className="px-4 py-2 rounded-xl border border-slate-700 font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#7c3aed] text-white font-semibold">Save Draft</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
