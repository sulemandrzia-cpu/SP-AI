import React, { useState } from 'react';
import {
  Settings,
  Shield,
  Download,
  Lock,
  Unlock,
  Users,
  History,
  Sliders,
  Plus,
  FlaskConical,
  Trash2,
  RotateCcw,
  AlertTriangle,
  Archive,
  Loader2,
  CheckCircle2,
  FolderArchive,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAppState } from '../contexts/AppStateContext';
import { DEFAULT_STAGE_CONFIGS } from '../data/bmrTemplatesSeed';
import { daysBetween } from '../utils/formatters';
import type { DosageForm, UserRole } from '../types/spai';

const ROLES: UserRole[] = ['Administrator', 'Production', 'QA', 'Regulatory', 'R&D', 'Store', 'Viewer'];
const DOSAGE_FORMS: DosageForm[] = ['Tablet', 'Capsule', 'Sachet', 'Syrup', 'Lotion', 'Drops', 'Balm'];

export const SettingsView: React.FC = () => {
  const { isAdmin, allProfiles, updateStaffRole, previewRole, setPreviewRole } = useAuth();
  const {
    settings,
    stageConfigs,
    auditLogs,
    batches,
    bmrRegister,
    materialLots,
    qaSops,
    serverTimeOffsetMs,
    updateSettings,
    updateStageConfig,
    deleteAllTrialData,
    exportFullJsonBackup,
    exportWeeklyZipBackup,
  } = useAppState();

  const [tab, setTab] = useState<'general' | 'users' | 'stages' | 'audit'>('general');
  const [selectedForm, setSelectedForm] = useState<DosageForm>('Tablet');
  const [newStageName, setNewStageName] = useState('');
  const [showDeleteTrialModal, setShowDeleteTrialModal] = useState(false);
  const [deletingTrial, setDeletingTrial] = useState(false);
  const [buildingZip, setBuildingZip] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const currentStages = stageConfigs[selectedForm] || [];
  const trialBatchCount = batches.filter((b) => b.isTrial).length;
  const nowDate = new Date(Date.now() + serverTimeOffsetMs);
  const backupAgeDays = settings.lastBackupIso ? daysBetween(settings.lastBackupIso, nowDate) : null;
  const backupOverdue = backupAgeDays === null || backupAgeDays >= 7;

  const handleWeeklyZipDownload = async () => {
    setBackupError(null);
    setBuildingZip(true);
    try {
      const res = await exportWeeklyZipBackup();
      setStatusNote(
        `Weekly Cumulative Backup downloaded: ${res.fileName} (${res.registerCount.toLocaleString()} BMR Register rows, ${res.lotCount.toLocaleString()} Raw Material lots, ${res.batchCount} Virtual BMRs, ${res.sopCount} SOPs).`,
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Failed to build weekly backup ZIP archive.');
    } finally {
      setBuildingZip(false);
    }
  };

  const handleRenameStage = async (order: number, nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed) return;
    const updated = currentStages.map((s) => (s.order === order ? { ...s, name: trimmed } : s));
    await updateStageConfig(selectedForm, updated);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-[#0b1740] text-white p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <Settings className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight">System Settings, RBAC &amp; Audit Trail</h1>
            <p className="text-xs lg:text-sm text-blue-100/85 mt-0.5">
              Go-Live &amp; Trial Mode, AI Privacy, Role Permissions, Configurable Stage Names, Backups &amp; 7-Year Retention
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={buildingZip}
            onClick={handleWeeklyZipDownload}
            className="inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 px-4 py-2.5 rounded-xl cursor-pointer"
          >
            {buildingZip ? <Loader2 className="w-4 h-4 animate-spin" /> : <Archive className="w-4 h-4" />}
            {buildingZip ? 'Building Weekly Backup (.zip)...' : 'Download Weekly Backup (.zip)'}
          </button>
          <button
            type="button"
            onClick={exportFullJsonBackup}
            className="inline-flex items-center gap-1.5 text-xs font-bold bg-white text-[#0b1740] hover:bg-blue-50 px-4 py-2.5 rounded-xl cursor-pointer"
          >
            <Download className="w-4 h-4" /> JSON Snapshot
          </button>
        </div>
      </div>

      {statusNote && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusNote}</span>
        </div>
      )}

      {backupError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-800 dark:text-rose-200">
          {backupError}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { id: 'general', label: 'Go-Live, Trial Mode & Privacy', icon: Shield },
          { id: 'users', label: `Users & Roles (${allProfiles.length})`, icon: Users },
          { id: 'stages', label: 'Editable BMR Stage Names', icon: Sliders },
          { id: 'audit', label: `Immutable Audit Log (${auditLogs.length})`, icon: History },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                tab === t.id
                  ? 'bg-[#0b1740] text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'general' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Weekly Cumulative Full Backup (.zip) Card */}
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <FolderArchive className="w-4 h-4 text-[#0b1740] dark:text-blue-400" />
                    Weekly Cumulative Full Backup (.zip)
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      backupOverdue
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    }`}
                  >
                    {backupAgeDays === null
                      ? 'Due — No Backup Yet'
                      : backupAgeDays >= 7
                        ? `Due (${Math.floor(backupAgeDays)} days ago)`
                        : 'Up to Date'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Every weekly backup downloads <strong>all historical + current data till date</strong> inside organized folders (Excel workbooks, Word <code>.docx</code> Virtual BMRs &amp; SOPs, plus a full restore JSON snapshot).
                </p>
                <p className="text-[11px] text-slate-500">
                  Last Weekly Backup: <strong className="font-mono text-slate-800 dark:text-slate-200">{settings.lastBackupDisplay || 'Never'}</strong> &bull; Ready to export:{' '}
                  <span className="font-mono">{bmrRegister.length.toLocaleString()}</span> BMR Register rows,{' '}
                  <span className="font-mono">{materialLots.length.toLocaleString()}</span> Raw Material lots,{' '}
                  <span className="font-mono">{batches.length}</span> Virtual BMRs,{' '}
                  <span className="font-mono">{qaSops.length}</span> QA SOPs.
                </p>
              </div>

              <button
                type="button"
                disabled={buildingZip}
                onClick={handleWeeklyZipDownload}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0b1740] hover:bg-[#132563] disabled:opacity-60 text-white text-xs font-bold shrink-0 cursor-pointer"
              >
                {buildingZip ? <Loader2 className="w-4 h-4 animate-spin" /> : <Archive className="w-4 h-4" />}
                {buildingZip ? 'Creating Till-Date ZIP Archive...' : 'Download Weekly Backup (.zip)'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <p className="font-bold text-slate-900 dark:text-white font-mono">01_BMR_Register/</p>
                <p className="mt-0.5">Complete BMR Register till date + Product Prefixes (Excel).</p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <p className="font-bold text-slate-900 dark:text-white font-mono">02_Raw_Materials/</p>
                <p className="mt-0.5">All GRN/QC lots + Dispensing &amp; Return ledger (Excel).</p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <p className="font-bold text-slate-900 dark:text-white font-mono">03_Production_and_Stock/</p>
                <p className="mt-0.5">Batches, Stages, Capsule Runs, Stock Balances &amp; Ledger (Excel).</p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <p className="font-bold text-slate-900 dark:text-white font-mono">04_Virtual_BMR_Word_Docs/</p>
                <p className="mt-0.5">Individual Word (.docx) BMR sheet per batch + Master Templates.</p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <p className="font-bold text-slate-900 dark:text-white font-mono">05_QA_RnD_DRAP_and_Logs/</p>
                <p className="mt-0.5">QA SOP Word docs, Deviations/CAPA, R&amp;D, DRAP &amp; Audit Log (Excel).</p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <p className="font-bold text-slate-900 dark:text-white font-mono">06_Full_Restore_JSON/</p>
                <p className="mt-0.5">1:1 database JSON snapshot with subcollections for full restore.</p>
              </div>
            </div>
          </div>

          {/* Go-Live Date & Trial Mode Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-amber-600" />
                  Trial Mode &amp; Go-Live Cutoff
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Trial batches are tagged <strong>TRIAL</strong> (TRIAL-001, TRIAL-002&hellip;), never move the real BMR counter, and are excluded from reports.
                </p>
              </div>
              <button
                type="button"
                disabled={!isAdmin}
                onClick={() =>
                  updateSettings(
                    { trialMode: !settings.trialMode },
                    `Administrator switched Trial Mode ${!settings.trialMode ? 'ON' : 'OFF'}`,
                  )
                }
                className={`px-4 py-2 rounded-xl text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50 ${
                  settings.trialMode
                    ? 'bg-amber-600 text-white'
                    : 'bg-emerald-600 text-white'
                }`}
              >
                {settings.trialMode ? 'TRIAL MODE: ON' : 'LIVE MODE (Trial OFF)'}
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Go-Live Date (Legacy Cutoff)
                </label>
                <input
                  type="date"
                  disabled={!isAdmin}
                  value={settings.goLiveDate || '2026-12-01'}
                  onChange={(e) =>
                    e.target.value &&
                    updateSettings({ goLiveDate: e.target.value }, 'Administrator updated Go-Live date')
                  }
                  className="w-full min-h-[40px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex flex-col justify-end">
                <p className="text-[11px] text-slate-500">
                  Register rows dated strictly before <strong className="font-mono">{settings.goLiveDate || '2026-12-01'}</strong> (&le; 30-Nov-2026) are shown as{' '}
                  <strong>Completed (OK)</strong> legacy records.
                </p>
              </div>
            </div>

            {isAdmin && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-rose-700 dark:text-rose-400">
                    Delete All Trial Data ({trialBatchCount} batch{trialBatchCount === 1 ? '' : 'es'})
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Removes only TRIAL batches. Real production &amp; legacy register records are never affected.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={trialBatchCount === 0}
                  onClick={() => setShowDeleteTrialModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete all trial data
                </button>
              </div>
            )}
          </div>

          {/* AI Privacy Switch & Theme */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  {settings.aiReadFormulationData ? (
                    <Unlock className="w-4 h-4 text-amber-600" />
                  ) : (
                    <Lock className="w-4 h-4 text-emerald-600" />
                  )}
                  AI Formulation Privacy Switch
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  <strong>&ldquo;AI may read formulation data&rdquo;</strong> defaults to <strong>OFF</strong>. When OFF, SP AI never receives or discloses ingredient quantities or per-unit formula ratios.
                </p>
              </div>
              <button
                type="button"
                disabled={!isAdmin}
                onClick={() =>
                  updateSettings(
                    { aiReadFormulationData: !settings.aiReadFormulationData },
                    'Administrator toggled AI formulation privacy switch',
                  )
                }
                className={`px-4 py-2 rounded-xl text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50 ${
                  settings.aiReadFormulationData
                    ? 'bg-amber-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                }`}
              >
                {settings.aiReadFormulationData ? 'ON (Allowed)' : 'OFF (Protected)'}
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">Color Theme</p>
                <p className="text-[11px] text-slate-500">Light or Dark workspace mode</p>
              </div>
              <button
                type="button"
                onClick={() => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                Current: {settings.theme === 'dark' ? 'Dark Mode' : 'Light Mode'}
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
              <p className="font-bold text-slate-900 dark:text-white">GMP Record Retention Policy</p>
              <p className="mt-0.5">
                All real BMR records, corrections, stock ledger entries, and audit logs are retained permanently ({settings.recordRetentionYears}+ years) with no hard deletes permitted.
              </p>
            </div>
          </div>

          {/* Thresholds */}
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Alert &amp; Escalation Thresholds</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Manufacturing Idle Alert (Days)</label>
                <input
                  type="number"
                  min={1}
                  disabled={!isAdmin}
                  value={settings.idleBatchDays}
                  onChange={(e) => updateSettings({ idleBatchDays: Number(e.target.value) || 2 })}
                  className="w-full min-h-[40px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Expiry Warning (Days)</label>
                <input
                  type="number"
                  min={1}
                  disabled={!isAdmin}
                  value={settings.expiryAlertDays}
                  onChange={(e) => updateSettings({ expiryAlertDays: Number(e.target.value) || 90 })}
                  className="w-full min-h-[40px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Target Inspection Date</label>
                <input
                  type="date"
                  disabled={!isAdmin}
                  value={settings.inspectionDate}
                  onChange={(e) => e.target.value && updateSettings({ inspectionDate: e.target.value })}
                  className="w-full min-h-[40px] px-3 font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Staff Accounts &amp; Role Access</h2>
              <p className="text-xs text-slate-500">Only Administrator and Production roles can enter manufacturing &amp; stock data. Viewers can only look and search.</p>
            </div>
            {isAdmin && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Role Preview:</span>
                <select
                  value={previewRole || 'Administrator'}
                  onChange={(e) => setPreviewRole(e.target.value === 'Administrator' ? null : (e.target.value as UserRole))}
                  className="px-3 py-1.5 rounded-xl border bg-slate-50 dark:bg-slate-800"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 dark:bg-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Name</th>
                  <th className="py-2.5 px-3">Email</th>
                  <th className="py-2.5 px-3">Assigned Role</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {allProfiles.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-2.5 px-3 font-semibold">{u.name}</td>
                    <td className="py-2.5 px-3 font-mono">{u.email}</td>
                    <td className="py-2.5 px-3">
                      <select
                        disabled={!isAdmin || u.email.toLowerCase() === 'sulemandrzia@gmail.com'}
                        value={u.role}
                        onChange={(e) => updateStaffRole(u.uid, e.target.value as UserRole, u.departments, u.active)}
                        className="px-2.5 py-1 rounded-lg border bg-slate-50 dark:bg-slate-800"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${u.active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                        {u.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'stages' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Editable Virtual BMR Stage Names</h2>
              <p className="text-xs text-slate-500">Edit stage names per dosage form for new batches (completion dates &amp; times are recorded automatically by server).</p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedForm}
                onChange={(e) => setSelectedForm(e.target.value as DosageForm)}
                className="text-xs px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800 font-semibold"
              >
                {DOSAGE_FORMS.map((df) => (
                  <option key={df} value={df}>{df}</option>
                ))}
              </select>
              {isAdmin && (
                <button
                  type="button"
                  onClick={async () => {
                    await updateStageConfig(selectedForm, DEFAULT_STAGE_CONFIGS[selectedForm]);
                    setStatusNote(`Reset ${selectedForm} stages to default.`);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {currentStages.map((st) => (
              <div key={st.order} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <span className="font-mono font-bold text-slate-500 w-5">{st.order}.</span>
                  {isAdmin ? (
                    <input
                      type="text"
                      defaultValue={st.name}
                      onBlur={(e) => {
                        if (e.target.value.trim() && e.target.value.trim() !== st.name) {
                          handleRenameStage(st.order, e.target.value);
                        }
                      }}
                      className="flex-1 max-w-xs min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold text-slate-900 dark:text-white"
                    />
                  ) : (
                    <span className="font-semibold text-slate-900 dark:text-white">{st.name}</span>
                  )}
                </div>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  {st.stageType}{st.optional ? ' • Optional (Not required button)' : ''}
                </span>
              </div>
            ))}
          </div>

          {isAdmin && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newStageName.trim()) return;
                const nextOrder = currentStages.length + 1;
                const nextList = [
                  ...currentStages,
                  {
                    order: nextOrder,
                    name: newStageName.trim(),
                    stageType: 'process' as const,
                    optional: true,
                    fields: [{ key: 'note', label: 'Optional Note', type: 'textarea' as const, required: false }],
                  },
                ];
                await updateStageConfig(selectedForm, nextList);
                setNewStageName('');
                setStatusNote(`Added custom stage to ${selectedForm}.`);
              }}
              className="flex gap-2 pt-2"
            >
              <input
                type="text"
                value={newStageName}
                onChange={(e) => setNewStageName(e.target.value)}
                placeholder={`Add optional stage to ${selectedForm}...`}
                className="flex-1 min-h-[40px] text-xs px-3 rounded-xl border bg-slate-50 dark:bg-slate-800"
              />
              <button type="submit" className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#0b1740] text-white text-xs font-semibold cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add Stage
              </button>
            </form>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Immutable Compliance Audit Log</h2>
          <div className="overflow-x-auto max-h-[500px]">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 dark:bg-slate-800 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">Timestamp (24h)</th>
                  <th className="py-2.5 px-3">User</th>
                  <th className="py-2.5 px-3">Module / Record</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Details / Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 px-3 font-mono whitespace-nowrap">{log.createdDisplay || '—'}</td>
                    <td className="py-2 px-3">{log.userEmail}</td>
                    <td className="py-2 px-3 font-mono">{log.tableName} ({log.recordId})</td>
                    <td className="py-2 px-3 font-semibold">{log.action}</td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                      {log.newValue || log.reason || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Confirm Delete All Trial Data Modal */}
      {showDeleteTrialModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Delete All Trial Data?</h3>
                <p className="text-xs text-slate-500 mt-1">
                  This permanently removes {trialBatchCount} TRIAL batch(es) and their stage/stock logs. Real BMR register rows and live batches are untouched.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingTrial}
                onClick={() => setShowDeleteTrialModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingTrial}
                onClick={async () => {
                  setDeletingTrial(true);
                  try {
                    const count = await deleteAllTrialData();
                    setStatusNote(`Deleted ${count} trial batch(es).`);
                    setShowDeleteTrialModal(false);
                  } finally {
                    setDeletingTrial(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {deletingTrial ? 'Deleting...' : 'Confirm Delete Trial Data'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

