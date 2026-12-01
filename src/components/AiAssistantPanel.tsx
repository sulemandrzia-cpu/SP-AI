import React, { useMemo, useRef, useState } from 'react';
import { Bot, Send, FileText, Lock, ShieldCheck, Loader2, Sparkles, Minimize2, EyeOff } from 'lucide-react';
import { useAppState } from '../contexts/AppStateContext';

interface AiAssistantPanelProps {
  department: string;
  compact?: boolean;
  quickPrompts?: string[];
  accentColor?: string;
  mode?: 'grounded' | 'rnd_open';
  projectContext?: {
    title?: string;
    studyType?: string;
    productLink?: string;
    notes?: string;
  };
  headerTitle?: string;
  headerSubtitle?: string;
  welcomeText?: string;
  inputPlaceholder?: string;
  fullHeight?: boolean;
  onMinimize?: () => void;
  onHide?: () => void;
}

const DEFAULT_PROMPTS: Record<string, string[]> = {
  Dashboard: [
    'Show active batch & idle status',
    'Check DRAP AMHP Rules 2026',
    'Summarize near-expiry & rejected materials',
    'Open QA issues needing CAPA',
  ],
  Production: [
    'Which batches have been idle > 2 days?',
    'Summarize current Virtual BMR progress',
    'Next BMR & batch codes ready',
  ],
  'R&D': [
    'What stability testing does DRAP 2026 Schedule A require?',
    'Can formulation weights be read right now?',
    'Show pending R&D stability studies',
  ],
  QA: [
    'Schedule A § 5.1 raw material quarantine rules',
    'Summarize open Deviation / OOS / CAPA logs',
    'List machines needing calibration attention',
  ],
  Regulatory: [
    'Check DRAP Rule 10 technical staff qualifications',
    'Rule 29 nutraceutical label mandatory statements',
    'Schedule B registration dossier requirements',
  ],
  'Raw Materials': [
    'Which materials are near expiry or in Quarantine?',
    'Explain FEFO dispensing & Quarantine lock rules',
    'Summarize available API & Excipient stock',
  ],
  'BMR Register': [
    'How does sequential BMR numbering work from BMR-262111?',
    'Show recent BMR approvals & void entries',
    'Check batch status alignment with Production',
  ],
};

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({
  department,
  compact = false,
  quickPrompts,
  mode = 'grounded',
  projectContext,
  headerTitle,
  headerSubtitle,
  welcomeText,
  inputPlaceholder,
  fullHeight = false,
  onMinimize,
  onHide,
}) => {
  const { aiMessages, askAiAssistant, settings } = useAppState();
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const deptKey = department.slice(0, 40);

  const deptMessages = useMemo(
    () => aiMessages.filter((m) => m.department === deptKey),
    [aiMessages, deptKey],
  );

  const prompts = quickPrompts || DEFAULT_PROMPTS[department] || DEFAULT_PROMPTS.Dashboard;
  const isOpenRnd = mode === 'rnd_open';

  const handleSend = async (promptText?: string) => {
    const q = (promptText ?? input).trim();
    if (!q || sending) return;
    if (!promptText) setInput('');
    setErrorMsg(null);
    setSending(true);
    try {
      await askAiAssistant(
        deptKey,
        q,
        isOpenRnd ? { mode: 'rnd_open', projectContext } : undefined,
      );
      setTimeout(() => {
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
      }, 100);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach SP AI assistant');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm flex flex-col overflow-hidden h-full">
      {/* Header matching reference dark navy */}
      <div className={`${isOpenRnd ? 'bg-gradient-to-r from-[#1e1b4b] to-[#5b21b6]' : 'bg-[#0b1740]'} text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
            {isOpenRnd ? <Sparkles className="w-4.5 h-4.5 text-violet-200" /> : <Bot className="w-4.5 h-4.5 text-blue-200" />}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-tight truncate">{headerTitle || 'SP AI Assistant'}</h3>
            <p className="text-[11px] text-blue-200/80 truncate">{headerSubtitle || `${department} Context`}</p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span
            className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md font-medium ${
              settings.aiReadFormulationData
                ? 'bg-amber-500/20 text-amber-200'
                : 'bg-slate-700/80 text-slate-200'
            }`}
            title="Controlled in Settings > AI Privacy"
          >
            {settings.aiReadFormulationData ? <ShieldCheck className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
            <span className="hidden sm:inline">{settings.aiReadFormulationData ? 'Formulations ON' : 'Locked'}</span>
          </span>
          {onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              title="Minimize to circle"
              aria-label="Minimize chatbot to circle"
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          )}
          {onHide && (
            <button
              type="button"
              onClick={onHide}
              title="Hide chatbot"
              aria-label="Hide chatbot"
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
            >
              <EyeOff className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Chat & Quick Prompts */}
      <div
        ref={scrollRef}
        className={`flex-1 overflow-y-auto p-4 space-y-3 bg-gradient-to-b from-slate-50/70 to-white dark:from-slate-950/40 dark:to-slate-900 ${
          fullHeight ? 'min-h-[460px] max-h-[640px]' : compact ? 'max-h-[360px]' : 'min-h-[320px] max-h-[520px]'
        }`}
      >
        {deptMessages.length === 0 && (
          <div className="space-y-3">
            <div className="flex items-start gap-2.5">
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${isOpenRnd ? 'bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300' : 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'}`}>
                {isOpenRnd ? <Sparkles className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
              </div>
              <div className={`rounded-xl p-3 text-xs text-slate-700 dark:text-slate-200 leading-relaxed border ${isOpenRnd ? 'bg-violet-50/70 dark:bg-slate-800/80 border-violet-200 dark:border-violet-800' : 'bg-blue-50/70 dark:bg-slate-800/80 border-blue-100 dark:border-slate-700'}`}>
                {welcomeText ||
                  'Ask anything about Sindhco Production batches, Raw Materials, QA SOPs, or DRAP AMHP Rules 2026. Answers cite verified document pages and never guess regulatory clauses.'}
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              {prompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleSend(p)}
                  disabled={sending}
                  className="text-left text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 transition-colors cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}

        {deptMessages.map((msg) => (
          <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
            <div
              className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                msg.role === 'user'
                  ? isOpenRnd
                    ? 'bg-[#6d28d9] text-white'
                    : 'bg-[#0b1740] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700'
              }`}
            >
              {msg.text}
            </div>
            {msg.role === 'assistant' && msg.sources && msg.sources.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5 max-w-[95%]">
                {msg.sources.slice(0, 3).map((src, idx) => (
                  <span
                    key={`${msg.id}-src-${idx}`}
                    className="inline-flex items-center gap-1 text-[10px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded-md"
                  >
                    <FileText className="w-2.5 h-2.5 shrink-0 text-blue-600 dark:text-blue-400" />
                    {src.ruleRef || src.fileName} ({src.page})
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className={`w-3.5 h-3.5 animate-spin ${isOpenRnd ? 'text-violet-600' : 'text-blue-600'}`} />
            <span>{isOpenRnd ? 'Researching & drafting R&D response...' : 'Checking Sindhco records & DRAP 2026 passages...'}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Prompt Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={inputPlaceholder || 'Type your question...'}
          className="flex-1 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          aria-label="Send question to SP AI"
          className={`w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 disabled:opacity-50 transition-colors cursor-pointer ${
            isOpenRnd ? 'bg-[#7c3aed] hover:bg-violet-700' : 'bg-blue-600 hover:bg-blue-700'
          }`}
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
