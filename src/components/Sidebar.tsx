import React from 'react';
import {
  Home,
  Factory,
  FlaskConical,
  ShieldCheck,
  Scale,
  Package,
  ClipboardList,
  FileText,
  BarChart3,
  Settings,
  HelpCircle,
  X,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { NavSection } from '../types/spai';
import { useAppState } from '../contexts/AppStateContext';
import { useAuth } from '../contexts/AuthContext';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'production', label: 'Production', icon: Factory },
  { id: 'rnd', label: 'R&D', icon: FlaskConical },
  { id: 'qa', label: 'QA', icon: ShieldCheck },
  { id: 'regulatory', label: 'Regulatory', icon: Scale },
  { id: 'raw-materials', label: 'Raw Materials', icon: Package },
  { id: 'bmr-register', label: 'BMR Register', icon: ClipboardList },
  { id: 'bmr-documents', label: 'BMR & Documents', icon: FileText },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'help', label: 'Help & Support', icon: HelpCircle },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
}) => {
  const { lastSyncDisplay } = useAppState();
  const { isOfflineDetected } = useAuth();

  const content = (
    <div className="h-full w-64 bg-[#0b1740] text-white flex flex-col justify-between select-none">
      <div className="p-4 overflow-y-auto">
        <div className="flex items-center justify-between gap-2 px-2 py-2 mb-5">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="SP AI Logo" className="w-9 h-9 rounded-xl shadow-sm" />
            <div>
              <span className="text-lg font-bold tracking-tight block leading-none">SP AI</span>
              <span className="text-[11px] text-blue-200/80 block mt-1">Sindhco Production AI</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-lg text-blue-200 hover:bg-white/10"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#2e5fe8] to-[#1d4ed8] text-white shadow-sm'
                    : 'text-blue-100/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer Sync Indicator */}
      <div className="p-4 border-t border-white/10 bg-[#081131]">
        <div className="flex items-center gap-2 text-xs font-medium">
          {isOfflineDetected ? (
            <>
              <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="text-amber-300">Offline Cache Mode</span>
            </>
          ) : (
            <>
              <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-emerald-300">System Synced</span>
            </>
          )}
        </div>
        <p className="text-[11px] text-blue-200/70 mt-1 font-mono tabular-nums">
          Last Sync: {lastSyncDisplay}
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0 z-30">{content}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={onCloseMobile} />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
