import React, { useState } from 'react';
import {
  Factory,
  FlaskConical,
  ShieldCheck,
  Scale,
  ArrowRight,
  Calendar,
  AlertTriangle,
  FileText,
  Info,
  Boxes,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAppState } from '../contexts/AppStateContext';
import type { NavSection } from '../types/spai';
import { formatDetailMapSummary, hasRemainingStock } from '../utils/batchCalculations';
import { formatDateDdMmmYyyy, getGreeting } from '../utils/formatters';

interface DashboardViewProps {
  onNavigate: (section: NavSection, targetId?: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate }) => {
  const { profile } = useAuth();
  const {
    batches,
    rndTasks,
    qaSops,
    qaIssues,
    regTasks,
    alerts,
    serverTimeOffsetMs,
  } = useAppState();

  const [overviewTab, setOverviewTab] = useState<'overview' | 'stock'>('overview');

  const now = new Date(Date.now() + serverTimeOffsetMs);
  const firstName = (profile?.name || 'Suleman').split(' ')[0];

  const activeBatches = batches.filter(
    (b) =>
      b.status === 'Active' ||
      b.status === 'Manufactured' ||
      b.status === 'Intermediate Stock' ||
      b.status === 'On Hold',
  );
  const completedBatches = batches.filter((b) => b.status === 'Completed');
  const manufacturedBatches = batches.filter((b) => b.status === 'Manufactured');
  const inProgressBatches = batches.filter(
    (b) => b.status === 'Active' || b.status === 'Intermediate Stock',
  );
  const pendingOrHoldBatches = batches.filter((b) => b.status === 'On Hold' || b.status === 'Quarantine');

  const stockBatches = batches
    .filter((b) => hasRemainingStock(b))
    .sort((a, b) => b.bmrNo.localeCompare(a.bmrNo));

  const totalCount = Math.max(1, batches.length);
  const overallPct =
    batches.length > 0
      ? Math.round(batches.reduce((acc, b) => acc + (b.progressPercent || 0), 0) / totalCount)
      : 0;
  const completedShare = batches.length > 0 ? Math.round((completedBatches.length / totalCount) * 100) : 0;
  const inProgressShare =
    batches.length > 0
      ? Math.round(((inProgressBatches.length + manufacturedBatches.length) / totalCount) * 100)
      : 0;
  const pendingShare = Math.max(0, 100 - completedShare - inProgressShare);

  // Regulatory readiness % based on accepted DRAP tasks completed
  const acceptedReg = regTasks.filter((t) => t.acceptanceState === 'Accepted');
  const doneReg = acceptedReg.filter((t) => t.status === 'Done');
  const regReadiness = acceptedReg.length > 0 ? Math.round((doneReg.length / acceptedReg.length) * 100) : 0;

  // Donut geometry
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const compLen = (completedShare / 100) * circumference;
  const progLen = (inProgressShare / 100) * circumference;
  const pendLen = (pendingShare / 100) * circumference;

  const recentBatches = batches.slice(0, 4);

  return (
    <div className="space-y-6">
      {/* Greeting & Date Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
            {getGreeting(now)}, {firstName}!
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Sindhco Nutraceuticals &mdash; Manufacturing, R&amp;D &amp; DRAP Compliance Workspace
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-xs self-start">
          <Calendar className="w-4 h-4 text-blue-600" />
          <span className="font-mono tabular-nums">{formatDateDdMmmYyyy(now)}</span>
        </div>
      </div>

      {/* Main Full-Width Content (KPIs + Overview + Alerts) */}
      <div className="space-y-6">
        <div className="space-y-6">
          {/* 4 Colored Department KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Production Card - Green */}
            <button
              type="button"
              onClick={() => onNavigate('production')}
              className="group text-left rounded-2xl p-4 bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/40 dark:to-slate-900 border border-emerald-200 dark:border-emerald-800/70 shadow-xs hover:shadow-md transition-all cursor-pointer relative overflow-hidden"
            >
              <div className="flex items-start justify-between">
                <div className="w-9 h-9 rounded-xl bg-[#16a34a] text-white flex items-center justify-center shadow-xs">
                  <Factory className="w-5 h-5" />
                </div>
                <span className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center group-hover:translate-x-0.5 transition-transform">
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-300 mt-3">Production</p>
              <p className="text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5">
                {activeBatches.length}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Active &amp; Manufactured ({stockBatches.length} in stock)
              </p>
            </button>

            {/* R&D Card - Purple */}
            <button
              type="button"
              onClick={() => onNavigate('rnd')}
              className="group text-left rounded-2xl p-4 bg-gradient-to-br from-violet-50 to-white dark:from-violet-950/40 dark:to-slate-900 border border-violet-200 dark:border-violet-800/70 shadow-xs hover:shadow-md transition-all cursor-pointer"
            >
              <div className="flex items-start justify-between">
                <div className="w-9 h-9 rounded-xl bg-[#7c3aed] text-white flex items-center justify-center shadow-xs">
                  <FlaskConical className="w-5 h-5" />
                </div>
                <span className="w-7 h-7 rounded-full bg-violet-600 text-white flex items-center justify-center group-hover:translate-x-0.5 transition-transform">
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="text-xs font-bold text-violet-900 dark:text-violet-300 mt-3">R&amp;D</p>
              <p className="text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5">
                {rndTasks.filter((t) => t.status !== 'Done').length}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Open R&amp;D &amp; Stability</p>
            </button>

            {/* QA Card - Crimson Red */}
            <button
              type="button"
              onClick={() => onNavigate('qa')}
              className="group text-left rounded-2xl p-4 bg-gradient-to-br from-rose-50 to-white dark:from-rose-950/40 dark:to-slate-900 border border-rose-200 dark:border-rose-800/70 shadow-xs hover:shadow-md transition-all cursor-pointer"
            >
              <div className="flex items-start justify-between">
                <div className="w-9 h-9 rounded-xl bg-[#dc2f3a] text-white flex items-center justify-center shadow-xs">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <span className="w-7 h-7 rounded-full bg-rose-600 text-white flex items-center justify-center group-hover:translate-x-0.5 transition-transform">
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="text-xs font-bold text-rose-900 dark:text-rose-300 mt-3">QA</p>
              <p className="text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5">
                {qaSops.length}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                SOPs &bull; {qaIssues.filter((i) => i.status !== 'Closed').length} Open CAPA
              </p>
            </button>

            {/* Regulatory Card - Warm Brown */}
            <button
              type="button"
              onClick={() => onNavigate('regulatory')}
              className="group text-left rounded-2xl p-4 bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/35 dark:to-slate-900 border border-amber-200 dark:border-amber-800/70 shadow-xs hover:shadow-md transition-all cursor-pointer"
            >
              <div className="flex items-start justify-between">
                <div className="w-9 h-9 rounded-xl bg-[#a86b2d] text-white flex items-center justify-center shadow-xs">
                  <Scale className="w-5 h-5" />
                </div>
                <span className="w-7 h-7 rounded-full bg-[#a86b2d] text-white flex items-center justify-center group-hover:translate-x-0.5 transition-transform">
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="text-xs font-bold text-amber-900 dark:text-amber-300 mt-3">Regulatory</p>
              <p className="text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5">
                {regReadiness}%
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">DRAP 2026 Readiness</p>
            </button>
          </div>

          {/* Middle Row: Production Overview (with Overview / Stock tabs) + Alerts & Notifications */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Production Overview Card */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Production Overview</h2>
                  <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                    <button
                      type="button"
                      onClick={() => setOverviewTab('overview')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        overviewTab === 'overview'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Overview
                    </button>
                    <button
                      type="button"
                      onClick={() => setOverviewTab('stock')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        overviewTab === 'stock'
                          ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Boxes className="w-3 h-3" />
                      Stock ({stockBatches.length})
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('production')}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 px-3 py-1.5 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  View Details <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {overviewTab === 'stock' ? (
                <div className="space-y-2.5">
                  {stockBatches.length === 0 ? (
                    <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-center">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Stock: 0</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        No Tablet or Capsule batches currently hold remaining stock.
                      </p>
                    </div>
                  ) : (
                    stockBatches.map((b) => {
                      const s = b.stockSummary!;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => onNavigate('production', b.id)}
                          className="w-full text-left p-3 rounded-xl bg-teal-50/60 dark:bg-teal-950/25 hover:bg-teal-100/60 border border-teal-200/80 dark:border-teal-800/60 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {b.productName}
                              {b.isTrial && (
                                <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                  TRIAL
                                </span>
                              )}
                            </p>
                            <span className="text-xs font-mono font-bold text-teal-800 dark:text-teal-300">
                              {s.totalUnitsAccounted.toLocaleString()} units
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 mt-0.5">
                            {b.bmrNo} &bull; Batch {b.batchNo} &bull; Last move: {s.lastMovementDate || '—'}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
                            {b.dosageForm === 'Capsule' && (
                              <span>Bulk: <strong className="font-mono">{s.bulkPowderKg} kg</strong></span>
                            )}
                            <span>Loose: <strong className="font-mono">{s.looseUnits.toLocaleString()}</strong></span>
                            <span>Blisters: <strong className="font-mono">{formatDetailMapSummary(s.blisterDetails, 'blisters')}</strong></span>
                            <span>Jars: <strong className="font-mono">{formatDetailMapSummary(s.jarDetails, 'jars')}</strong></span>
                            <span>Cartons: <strong className="font-mono">{formatDetailMapSummary(s.cartonDetails, 'cartons')}</strong></span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                  {/* SVG Donut + Legend */}
                  <div className="sm:col-span-5 flex flex-col items-center">
                    <div className="relative w-36 h-36">
                      <svg viewBox="0 0 130 130" className="w-full h-full -rotate-90">
                        <circle cx="65" cy="65" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="14" className="dark:stroke-slate-800" />
                        <circle
                          cx="65"
                          cy="65"
                          r={radius}
                          fill="none"
                          stroke="#16a34a"
                          strokeWidth="14"
                          strokeDasharray={`${compLen} ${circumference}`}
                          strokeDashoffset={0}
                        />
                        <circle
                          cx="65"
                          cy="65"
                          r={radius}
                          fill="none"
                          stroke="#f59e0b"
                          strokeWidth="14"
                          strokeDasharray={`${progLen} ${circumference}`}
                          strokeDashoffset={-compLen}
                        />
                        <circle
                          cx="65"
                          cy="65"
                          r={radius}
                          fill="none"
                          stroke="#94a3b8"
                          strokeWidth="14"
                          strokeDasharray={`${pendLen} ${circumference}`}
                          strokeDashoffset={-(compLen + progLen)}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                          {overallPct}%
                        </span>
                        <span className="text-[10px] font-medium text-slate-500">Mfg Progress</span>
                      </div>
                    </div>

                    <div className="mt-3 space-y-1.5 w-full max-w-[185px] text-xs">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                          Completed
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">{completedBatches.length}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                          <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                          In Process
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">{inProgressBatches.length}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                          <span className="w-2.5 h-2.5 rounded-full bg-teal-600" />
                          Manufactured
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">{manufacturedBatches.length}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                          <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                          Hold / Q
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">{pendingOrHoldBatches.length}</span>
                      </div>
                    </div>
                  </div>

                  {/* Recent Batches */}
                  <div className="sm:col-span-7 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Recent Batches
                    </h3>
                    {recentBatches.length === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
                        No post-go-live or trial batches started yet. Create a new Virtual BMR in Production to begin.
                      </div>
                    ) : (
                      recentBatches.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => onNavigate('production', b.id)}
                          className="w-full text-left p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-100 dark:border-slate-700/70 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {b.productName}
                              {b.isTrial && (
                                <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                  TRIAL
                                </span>
                              )}
                            </p>
                            <span className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200">{b.progressPercent}%</span>
                          </div>
                          <div className="flex items-center justify-between mt-1">
                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {b.bmrNo} &bull; {b.batchNo}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                b.status === 'Completed'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : b.status === 'Manufactured'
                                    ? 'bg-teal-50 text-teal-700 border-teal-200'
                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {b.status}
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden mt-2">
                            <div
                              className={`h-full rounded-full ${
                                b.status === 'Completed'
                                  ? 'bg-emerald-600'
                                  : b.status === 'Manufactured'
                                    ? 'bg-teal-600'
                                    : b.status === 'On Hold'
                                      ? 'bg-rose-500'
                                      : 'bg-amber-500'
                              }`}
                              style={{ width: `${b.progressPercent}%` }}
                            />
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Alerts & Notifications Card */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Alerts &amp; Notifications</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 px-3 py-1.5 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  View All <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-2.5 flex-1">
                {alerts.slice(0, 4).map((al) => (
                  <button
                    key={al.id}
                    type="button"
                    onClick={() => onNavigate(al.targetSection, al.targetId)}
                    className={`w-full text-left p-3 rounded-xl border transition-colors flex items-start gap-3 cursor-pointer ${
                      al.severity === 'critical'
                        ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-800/60 hover:bg-rose-100/70'
                        : al.severity === 'warning'
                          ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60 hover:bg-amber-100/70'
                          : 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200/80 dark:border-blue-800/60 hover:bg-blue-100/70'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                        al.severity === 'critical'
                          ? 'bg-rose-600 text-white'
                          : al.severity === 'warning'
                            ? 'bg-amber-500 text-white'
                            : 'bg-blue-600 text-white'
                      }`}
                    >
                      {al.severity === 'critical' ? (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      ) : al.severity === 'warning' ? (
                        <FileText className="w-3.5 h-3.5" />
                      ) : (
                        <Info className="w-3.5 h-3.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">{al.title}</p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">{al.detail}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
