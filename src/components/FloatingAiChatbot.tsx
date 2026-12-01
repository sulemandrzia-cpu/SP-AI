import React from 'react';
import { Bot, Sparkles, X } from 'lucide-react';
import type { NavSection } from '../types/spai';
import { AiAssistantPanel } from './AiAssistantPanel';

interface FloatingAiChatbotProps {
  activeSection: NavSection;
  open: boolean;
  hidden: boolean;
  onSetOpen: (open: boolean) => void;
  onHide: () => void;
}

function getSectionChatConfig(section: NavSection): {
  department: string;
  mode: 'grounded' | 'rnd_open';
  headerTitle?: string;
  headerSubtitle?: string;
  welcomeText?: string;
  inputPlaceholder?: string;
} {
  switch (section) {
    case 'production':
      return { department: 'Production', mode: 'grounded' };
    case 'rnd':
      return {
        department: 'R&D',
        mode: 'rnd_open',
        headerTitle: 'R&D Open AI Copilot',
        headerSubtitle: 'Ask any formulation, chemistry, stability, or DRAP question',
        welcomeText:
          'Ask anything related to pharmaceutical or nutraceutical R&D — formulation science, excipients, stability protocols, dosing, packaging, or DRAP 2026 rules.',
        inputPlaceholder: 'Ask any R&D question...',
      };
    case 'qa':
      return { department: 'QA', mode: 'grounded' };
    case 'regulatory':
      return { department: 'Regulatory', mode: 'grounded' };
    case 'raw-materials':
      return { department: 'Raw Materials', mode: 'grounded' };
    case 'bmr-register':
      return { department: 'BMR Register', mode: 'grounded' };
    case 'reports':
      return { department: 'Reports', mode: 'grounded' };
    default:
      return { department: 'Dashboard', mode: 'grounded' };
  }
}

export const FloatingAiChatbot: React.FC<FloatingAiChatbotProps> = ({
  activeSection,
  open,
  hidden,
  onSetOpen,
  onHide,
}) => {
  if (hidden) return null;

  const cfg = getSectionChatConfig(activeSection);
  const isRnd = cfg.mode === 'rnd_open';

  if (open) {
    return (
      <div
        className="fixed bottom-5 right-5 z-40 w-[min(410px,calc(100vw-2rem))] h-[min(560px,calc(100vh-5.5rem))] shadow-2xl rounded-2xl overflow-hidden no-print transition-transform duration-150"
        role="dialog"
        aria-label="SP AI Chatbot Overlay"
      >
        <AiAssistantPanel
          department={cfg.department}
          mode={cfg.mode}
          headerTitle={cfg.headerTitle}
          headerSubtitle={cfg.headerSubtitle}
          welcomeText={cfg.welcomeText}
          inputPlaceholder={cfg.inputPlaceholder}
          onMinimize={() => onSetOpen(false)}
          onHide={() => {
            onSetOpen(false);
            onHide();
          }}
        />
      </div>
    );
  }

  return (
    <div className="fixed bottom-5 right-5 z-40 no-print group">
      <button
        type="button"
        onClick={() => onSetOpen(true)}
        aria-label="Open SP AI Chatbot"
        title={`Open SP AI (${cfg.department})`}
        className={`w-14 h-14 rounded-full text-white shadow-lg hover:scale-105 active:scale-95 transition-transform duration-150 flex items-center justify-center cursor-pointer ring-2 ring-white/90 dark:ring-slate-800 ${
          isRnd
            ? 'bg-gradient-to-br from-[#7c3aed] to-[#1e1b4b]'
            : 'bg-gradient-to-br from-[#2563b8] to-[#0b1740]'
        }`}
      >
        {isRnd ? <Sparkles className="w-6 h-6" /> : <Bot className="w-6 h-6" />}
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onHide();
        }}
        aria-label="Hide SP AI Chatbot"
        title="Hide AI Chatbot"
        className="w-5 h-5 rounded-full bg-slate-900/90 hover:bg-rose-600 text-white border border-white/80 flex items-center justify-center absolute -top-1 -right-1 shadow-sm transition-colors cursor-pointer"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
};
