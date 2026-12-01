import React, { useMemo, useState } from 'react';
import { Bell, Menu, Moon, Search, Sun, LogOut, ChevronDown, AlertTriangle, Package, Bot } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAppState } from '../contexts/AppStateContext';
import type { NavSection, UserRole } from '../types/spai';
import { formatDetailMapSummary, hasRemainingStock, supportsStockTracking } from '../utils/batchCalculations';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  onOpenMobileMenu: () => void;
  onNavigate: (section: NavSection, targetId?: string) => void;
  chatbotHidden: boolean;
  onToggleChatbotHidden: () => void;
}

const ALL_ROLES: UserRole[] = ['Administrator', 'Production', 'QA', 'Regulatory', 'R&D', 'Store', 'Viewer'];

export const TopBar: React.FC<TopBarProps> = ({
  onOpenMobileMenu,
  onNavigate,
  chatbotHidden,
  onToggleChatbotHidden,
}) => {
  const { profile, effectiveRole, previewRole, setPreviewRole, signOut } = useAuth();
  const {
    batches,
    qaSops,
    rndFormulations,
    materialLots,
    bmrRegister,
    alerts,
    settings,
    updateSettings,
  } = useAppState();

  const [searchQuery, setSearchQuery] = useState('');
  const [showAlerts, setShowAlerts] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const stockMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];

    // Sort matching batches newest first (createdAt / lastActivityIso / bmrNo desc)
    const matched = batches
      .filter(
        (b) =>
          supportsStockTracking(b.dosageForm) &&
          (b.productName.toLowerCase().includes(q) || b.bmrNo.toLowerCase().includes(q) || b.batchNo.toLowerCase().includes(q)),
      )
      .sort((a, b) => (b.lastActivityIso || '').localeCompare(a.lastActivityIso || '') || b.bmrNo.localeCompare(a.bmrNo));

    if (matched.length === 0) return [];
    const newest = matched[0];
    const olderWithStock = matched.slice(1).filter((b) => hasRemainingStock(b));
    return [newest, ...olderWithStock];
  }, [searchQuery, batches]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: Array<{ category: string; title: string; subtitle: string; section: NavSection; targetId?: string }> = [];

    batches
      .filter((b) => b.productName.toLowerCase().includes(q) || b.bmrNo.toLowerCase().includes(q) || b.batchNo.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((b) => {
        results.push({
          category: b.isTrial ? 'Batch (TRIAL)' : 'Batch',
          title: `${b.productName} (${b.batchNo})`,
          subtitle: `${b.bmrNo} • ${b.status} • ${b.progressPercent}%`,
          section: 'production',
          targetId: b.id,
        });
      });

    qaSops
      .filter((s) => s.title.toLowerCase().includes(q) || s.sopNumber.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((s) => {
        results.push({
          category: 'SOP',
          title: `${s.sopNumber} — ${s.title}`,
          subtitle: `${s.department} • ${s.status}`,
          section: 'qa',
        });
      });

    if (settings.aiReadFormulationData || effectiveRole === 'Administrator' || effectiveRole === 'R&D') {
      rndFormulations
        .filter((f) => f.productName.toLowerCase().includes(q) || f.form7Ref.toLowerCase().includes(q))
        .slice(0, 2)
        .forEach((f) => {
          results.push({
            category: 'Formulation',
            title: f.productName,
            subtitle: `${f.version} • ${f.form7Ref}`,
            section: 'rnd',
          });
        });
    }

    materialLots
      .filter((l) => l.materialName.toLowerCase().includes(q) || l.grn.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((l) => {
        results.push({
          category: 'Raw Material',
          title: l.materialName,
          subtitle: `GRN ${l.grn} • QC: ${l.qcStatus} • Bal: ${l.qtyBalance} ${l.unit}`,
          section: 'raw-materials',
        });
      });

    bmrRegister
      .filter((r) => r.bmrNo.toLowerCase().includes(q) || r.productName.toLowerCase().includes(q) || r.batchNo.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((r) => {
        results.push({
          category: 'BMR Register',
          title: `${r.bmrNo} — ${r.productName || 'Reserved'}`,
          subtitle: `Batch ${r.batchNo || '—'} • ${r.status || 'Open'}`,
          section: 'bmr-register',
        });
      });

    return results.slice(0, 10);
  }, [searchQuery, batches, qaSops, rndFormulations, materialLots, bmrRegister, settings.aiReadFormulationData, effectiveRole]);

  const initials = (profile?.name || 'SA')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 py-3 no-print">
      <div className="flex items-center justify-between gap-3">
        {/* Left: Hamburger + Search */}
        <div className="flex items-center gap-3 flex-1 max-w-xl relative">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products for Stock, batches, SOPs, GRNs, BMRs..."
              className="w-full pl-10 pr-4 py-2 text-sm bg-slate-100/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />

            {(stockMatches.length > 0 || searchResults.length > 0) && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-[28rem] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {stockMatches.length > 0 && (
                  <div className="p-3 bg-emerald-50/60 dark:bg-emerald-950/30 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                      <Package className="w-3.5 h-3.5" /> Stock Card
                    </div>
                    {stockMatches.map((b) => {
                      const s = b.stockSummary;
                      const zeroStock = !hasRemainingStock(b);
                      return (
                        <button
                          key={`stock-${b.id}`}
                          type="button"
                          onClick={() => {
                            onNavigate('production', b.id);
                            setSearchQuery('');
                          }}
                          className="w-full text-left p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-800/70 hover:border-emerald-500 transition-colors cursor-pointer space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {b.productName} &bull; <span className="font-mono">{b.batchNo}</span> ({b.bmrNo})
                              {b.isTrial && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                                  TRIAL
                                </span>
                              )}
                            </span>
                            <span className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                              {zeroStock ? 'Stock: 0' : `${(s?.totalUnitsAccounted || 0).toLocaleString()} units`}
                            </span>
                          </div>
                          {zeroStock ? (
                            <p className="text-[11px] font-semibold text-slate-500">Stock: 0</p>
                          ) : (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-0.5 font-mono">
                              {b.dosageForm === 'Capsule' && (
                                <span>Bulk: {s?.bulkPowderKg ?? 0} kg</span>
                              )}
                              <span>Loose: {(s?.looseUnits || 0).toLocaleString()}</span>
                              <span>Blisters: {formatDetailMapSummary(s?.blisterDetails || {}, 'blisters')}</span>
                              <span>Jars: {formatDetailMapSummary(s?.jarDetails || {}, 'jars')}</span>
                              <span>Cartons: {formatDetailMapSummary(s?.cartonDetails || {}, 'cartons')}</span>
                              <span className="text-slate-500">Last: {s?.lastMovementDate || '—'}</span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {searchResults.map((res, idx) => (
                  <button
                    key={`${res.category}-${idx}`}
                    type="button"
                    onClick={() => {
                      onNavigate(res.section, res.targetId);
                      setSearchQuery('');
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{res.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{res.subtitle}</p>
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 shrink-0">
                      {res.category}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: PWA, AI Bot Toggle, Theme, Alerts Bell, Profile */}
        <div className="flex items-center gap-2 sm:gap-3">
          <PWAInstallButton />

          <button
            type="button"
            onClick={onToggleChatbotHidden}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              chatbotHidden
                ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={chatbotHidden ? 'Show SP AI Chatbot' : 'Hide SP AI Chatbot'}
            aria-label={chatbotHidden ? 'Show SP AI Chatbot' : 'Hide SP AI Chatbot'}
          >
            <Bot className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">{chatbotHidden ? 'Show AI' : 'Hide AI'}</span>
          </button>

          <button
            type="button"
            onClick={() => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title={settings.theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle color theme"
          >
            {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Notifications */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowAlerts((p) => !p);
                setShowProfileMenu(false);
              }}
              className="relative p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Open notifications"
            >
              <Bell className="w-4 h-4" />
              {alerts.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center font-mono">
                  {alerts.length}
                </span>
              )}
            </button>

            {showAlerts && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">Active Alerts ({alerts.length})</span>
                  <button
                    type="button"
                    onClick={() => setShowAlerts(false)}
                    className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    Close
                  </button>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {alerts.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500">All operations clear. No active alerts.</p>
                  ) : (
                    alerts.map((al) => (
                      <button
                        key={al.id}
                        type="button"
                        onClick={() => {
                          onNavigate(al.targetSection, al.targetId);
                          setShowAlerts(false);
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-start gap-2.5 cursor-pointer"
                      >
                        <AlertTriangle
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            al.severity === 'critical'
                              ? 'text-rose-600'
                              : al.severity === 'warning'
                                ? 'text-amber-500'
                                : 'text-blue-600'
                          }`}
                        />
                        <div>
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{al.title}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{al.detail}</p>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Profile & Role Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowProfileMenu((p) => !p);
                setShowAlerts(false);
              }}
              className="flex items-center gap-2.5 pl-1.5 pr-2.5 py-1 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded-full bg-[#0b1740] text-white text-xs font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="hidden md:block text-left">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                  {profile?.name || 'Suleman Ahmed'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                  {previewRole ? `Preview: ${previewRole}` : effectiveRole}
                </p>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden md:block" />
            </button>

            {showProfileMenu && (
              <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-50 p-3 space-y-2.5">
                <div className="px-2 py-1 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">{profile?.name}</p>
                  <p className="text-[11px] text-slate-500 truncate">{profile?.email}</p>
                </div>

                {profile?.role === 'Administrator' && (
                  <div className="px-2">
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Preview Department Role
                    </label>
                    <select
                      value={previewRole || 'Administrator'}
                      onChange={(e) => {
                        const val = e.target.value as UserRole;
                        setPreviewRole(val === 'Administrator' ? null : val);
                      }}
                      className="w-full text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                    >
                      {ALL_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r === 'Administrator' ? 'Administrator (Full Access)' : r}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button
                  type="button"
                  onClick={signOut}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
