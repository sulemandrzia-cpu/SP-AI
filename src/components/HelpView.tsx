import React from 'react';
import { HelpCircle, Factory, Package, Scale, ShieldCheck, Smartphone } from 'lucide-react';

export const HelpView: React.FC = () => {
  const guides = [
    {
      icon: Factory,
      title: '1. Issuing & Running Virtual BMRs',
      body: 'Go to Production -> New Virtual BMR Batch. The system assigns the next sequential BMR number atomically (starting from BMR-262114) and suggests the product batch prefix. Complete QA Line Clearance before locking any stage. Locked fields remain immutable with append-only GMP corrections.',
    },
    {
      icon: Package,
      title: '2. Raw Materials FEFO & Quarantine',
      body: 'All newly received materials enter Quarantine automatically. Only QA-approved (QC Pass) non-expired lots can be selected during Dispensing, sorted Earliest Expiry First (FEFO). Rejected and Quarantine lots are system-blocked.',
    },
    {
      icon: Scale,
      title: '3. DRAP AMHP Rules 2026 & Form 7',
      body: 'The full 86-page DRAP AMHP Rules 2026 (S.R.O. 2117(I)/2026) extract is indexed with original and PDF page references. Accept or reject suggested tasks in Regulatory, and confirm BMR template mismatches against Form 7 in BMR & Documents.',
    },
    {
      icon: ShieldCheck,
      title: '4. AI Privacy & Grounding Rules',
      body: 'Under Settings, "AI may read formulation data" is OFF by default so SP AI never exposes formulation quantities unless explicitly enabled by an Administrator. All AI answers cite verified documents and are read-only on batch records.',
    },
    {
      icon: Smartphone,
      title: '5. Desktop & Shop-Floor Mobile App',
      body: 'Click "Install App" in the top bar (or Chrome/Safari menu -> Add to Home Screen) to run SP AI full-screen on tablets and phones with offline caching.',
    },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="rounded-2xl bg-[#0b1740] text-white p-6 shadow-sm flex items-start gap-4">
        <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
          <HelpCircle className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl lg:text-2xl font-bold tracking-tight">SP AI Operator Guide &amp; Support</h1>
          <p className="text-xs lg:text-sm text-blue-100/85 mt-0.5">
            Sindhco Nutraceuticals Standard Operating Guide for Production, QA, Store, Regulatory &amp; R&amp;D Teams
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {guides.map((g) => {
          const Icon = g.icon;
          return (
            <div key={g.title} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2 shadow-xs">
              <div className="flex items-center gap-2.5 text-[#0b1740] dark:text-blue-300">
                <Icon className="w-5 h-5 shrink-0" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">{g.title}</h2>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{g.body}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
};
