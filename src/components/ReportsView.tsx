import React, { useMemo } from 'react';
import { BarChart3, Download, AlertTriangle, CheckCircle2, FileSpreadsheet } from 'lucide-react';
import { useAppState } from '../contexts/AppStateContext';
import type { NavSection } from '../types/spai';
import { exportBmrRegisterExcel, exportMonthlyProductionExcel } from '../utils/exporters';

interface ReportsViewProps {
  onNavigate: (section: NavSection, targetId?: string) => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ onNavigate }) => {
  const {
    batches,
    bmrRegister,
    materialLots,
    materialTransactions,
    regTasks,
    qaIssues,
    qaSops,
    alerts,
  } = useAppState();

  const reportBatches = useMemo(() => batches.filter((b) => !b.isTrial), [batches]);

  const dosageBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    reportBatches.forEach((b) => {
      counts[b.dosageForm] = (counts[b.dosageForm] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [reportBatches]);

  const acceptedReg = regTasks.filter((t) => t.acceptanceState === 'Accepted');
  const regDone = acceptedReg.filter((t) => t.status === 'Done').length;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-[#0b1740] text-white p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight">Reports, Analytics &amp; Alert Center</h1>
            <p className="text-xs lg:text-sm text-blue-100/85 mt-0.5">
              Cross-departmental summary across Live Virtual BMRs (trial batches excluded), Master Register, Raw Materials, QA, and DRAP 2026 Compliance
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => exportMonthlyProductionExcel(reportBatches)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white text-[#0b1740] px-3.5 py-2.5 rounded-xl cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" /> Export Production (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => exportBmrRegisterExcel(bmrRegister, 'xlsx')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 text-white px-3.5 py-2.5 rounded-xl cursor-pointer"
          >
            <Download className="w-4 h-4" /> Export BMR Register (.xlsx)
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Live Virtual BMR Batches</p>
          <p className="text-2xl font-bold font-mono mt-1">{reportBatches.length}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Material Dispensing Tx</p>
          <p className="text-2xl font-bold font-mono mt-1">{materialTransactions.length}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Approved QA SOPs</p>
          <p className="text-2xl font-bold font-mono text-emerald-600 mt-1">
            {qaSops.filter((s) => s.status === 'Approved').length} / {qaSops.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500">DRAP Tasks Completed</p>
          <p className="text-2xl font-bold font-mono text-[#a86b2d] mt-1">
            {regDone} / {acceptedReg.length}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Dosage Form Mix & Inventory Health */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Active Hall Mix by Dosage Form</h2>
          <div className="space-y-3">
            {dosageBreakdown.map(([form, count]) => {
              const pct = Math.round((count / Math.max(1, reportBatches.length)) * 100);
              return (
                <div key={form} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{form}</span>
                    <span className="font-mono text-slate-500">{count} batches ({pct}%)</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-[#16a34a] rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <p className="text-slate-500">QC Pass Lots</p>
              <p className="font-mono font-bold text-emerald-600 text-base">
                {materialLots.filter((l) => l.qcStatus === 'Pass').length.toLocaleString()}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <p className="text-slate-500">Rejected Lots</p>
              <p className="font-mono font-bold text-rose-600 text-base">
                {materialLots.filter((l) => l.qcStatus === 'Rejected').length}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800">
              <p className="text-slate-500">Open CAPA</p>
              <p className="font-mono font-bold text-amber-600 text-base">
                {qaIssues.filter((i) => i.status !== 'Closed').length}
              </p>
            </div>
          </div>
        </div>

        {/* Full Alert Center */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Operational Alert Center ({alerts.length})</h2>
          {alerts.length === 0 ? (
            <div className="p-4 rounded-xl bg-emerald-50 text-emerald-800 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> All operational metrics clear.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto">
              {alerts.map((al) => (
                <button
                  key={al.id}
                  type="button"
                  onClick={() => onNavigate(al.targetSection, al.targetId)}
                  className="w-full text-left p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 border border-slate-200/80 dark:border-slate-700 flex items-start gap-2.5 cursor-pointer"
                >
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      al.severity === 'critical' ? 'text-rose-600' : al.severity === 'warning' ? 'text-amber-500' : 'text-blue-600'
                    }`}
                  />
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white">{al.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{al.detail}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
