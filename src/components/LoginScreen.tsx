import React from 'react';
import { ShieldCheck, Factory, FlaskConical, Scale, ArrowRight, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const LoginScreen: React.FC = () => {
  const { signInWithGoogle, authLoading, authError } = useAuth();

  return (
    <div className="min-h-screen bg-[#f4f7fb] dark:bg-slate-950 flex flex-col lg:flex-row">
      {/* Left Brand Panel */}
      <div className="lg:w-1/2 bg-[#0b1740] text-white p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3 mb-10">
            <img src="/icon.svg" alt="SP AI" className="w-11 h-11 rounded-xl shadow-md" />
            <div>
              <h1 className="text-2xl font-bold tracking-tight">SP AI</h1>
              <p className="text-xs text-blue-200 tracking-wide">Sindhco Production AI &bull; Nutraceuticals</p>
            </div>
          </div>

          <h2 className="text-3xl lg:text-4xl font-bold leading-tight mb-4">
            Integrated Manufacturing, Virtual BMR &amp; DRAP 2026 Intelligence
          </h2>
          <p className="text-blue-100/85 text-sm lg:text-base max-w-lg leading-relaxed">
            Built for Sindhco Nutraceuticals across Tablet, Capsule, Sachet, Syrup, Lotion, Drops, and Balm lines with real-time shop-floor synchronization, FEFO raw materials control, and DRAP AMHP Rules 2026 compliance.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-10 max-w-xl">
            <div className="bg-white/10 border border-white/10 rounded-xl p-4">
              <Factory className="w-5 h-5 text-emerald-400 mb-2" />
              <p className="font-semibold text-sm">Virtual BMR &amp; Register</p>
              <p className="text-xs text-blue-100/75 mt-1">Sequential BMR numbering from BMR-262114, locked GMP stages &amp; correction logs.</p>
            </div>
            <div className="bg-white/10 border border-white/10 rounded-xl p-4">
              <Scale className="w-5 h-5 text-amber-300 mb-2" />
              <p className="font-semibold text-sm">DRAP AMHP Rules 2026</p>
              <p className="text-xs text-blue-100/75 mt-1">S.R.O. 2117(I)/2026 indexed with page citations &amp; inspection readiness tracking.</p>
            </div>
            <div className="bg-white/10 border border-white/10 rounded-xl p-4">
              <ShieldCheck className="w-5 h-5 text-rose-300 mb-2" />
              <p className="font-semibold text-sm">QA, SOPs &amp; FEFO Store</p>
              <p className="text-xs text-blue-100/75 mt-1">1,567 Sindhco raw material lots with quarantine locks &amp; Word/PDF exports.</p>
            </div>
            <div className="bg-white/10 border border-white/10 rounded-xl p-4">
              <FlaskConical className="w-5 h-5 text-violet-300 mb-2" />
              <p className="font-semibold text-sm">R&amp;D &amp; Scaling Engine</p>
              <p className="text-xs text-blue-100/75 mt-1">Verified Form 7 scaling &amp; Word/PDF BMR draft generation with privacy controls.</p>
            </div>
          </div>
        </div>

        <p className="text-xs text-blue-200/70 mt-10">
          Sindhco Nutraceuticals &bull; Controlled GxP Manufacturing Platform
        </p>
      </div>

      {/* Right Sign-in Card */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400 mb-2">
            Authorized Personnel Access
          </p>
          <h3 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">Sign in to SP AI</h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 mb-6">
            Use your Google workspace account to access Sindhco Nutraceuticals production halls, store inventory, and regulatory records.
          </p>

          {authError && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 flex items-start gap-2.5 text-rose-700 dark:text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="button"
            onClick={signInWithGoogle}
            disabled={authLoading}
            className="w-full flex items-center justify-center gap-3 px-5 py-3.5 rounded-xl bg-[#0b1740] hover:bg-[#132461] text-white font-semibold text-sm transition-colors disabled:opacity-60 cursor-pointer"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
              />
            </svg>
            <span>{authLoading ? 'Verifying session...' : 'Continue with Google'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
            <p>All BMR entries, stage sign-offs, and QC decisions are permanently audit-logged.</p>
            <p>Installable on desktop &amp; mobile shop floor via Chrome/Edge/Safari PWA.</p>
          </div>
        </div>
      </div>
    </div>
  );
};
