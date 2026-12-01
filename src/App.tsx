import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AppStateProvider, useAppState } from './contexts/AppStateContext';
import type { NavSection } from './types/spai';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { ProductionView } from './components/ProductionView';
import { BmrRegisterView } from './components/BmrRegisterView';
import { BmrDocumentsView } from './components/BmrDocumentsView';
import { RawMaterialsView } from './components/RawMaterialsView';
import { RegulatoryView } from './components/RegulatoryView';
import { RndView } from './components/RndView';
import { QaView } from './components/QaView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { HelpView } from './components/HelpView';
import { FloatingAiChatbot } from './components/FloatingAiChatbot';

const WorkspaceShell: React.FC = () => {
  const { firebaseUser, authLoading } = useAuth();
  const { bootstrapping } = useAppState();
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [targetBatchId, setTargetBatchId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chatbotOpen, setChatbotOpen] = useState(false);
  const [chatbotHidden, setChatbotHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem('spai_chatbot_hidden') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleChatbotHidden = () => {
    setChatbotHidden((prev) => {
      const next = !prev;
      if (next) setChatbotOpen(false);
      try {
        localStorage.setItem('spai_chatbot_hidden', String(next));
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  const handleHideChatbot = () => {
    setChatbotOpen(false);
    setChatbotHidden(true);
    try {
      localStorage.setItem('spai_chatbot_hidden', 'true');
    } catch {
      // ignore storage restrictions
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f4f7fb] dark:bg-slate-950 flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
          <Loader2 className="w-5 h-5 animate-spin text-[#0b1740]" />
          <span>Initializing SP AI Workspace...</span>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <LoginScreen />;
  }

  const handleNavigate = (section: NavSection, targetId?: string) => {
    setTargetBatchId(targetId || null);
    setActiveSection(section);
  };

  return (
    <div className="min-h-screen bg-[#f4f7fb] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={(sec) => handleNavigate(sec)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onNavigate={handleNavigate}
          chatbotHidden={chatbotHidden}
          onToggleChatbotHidden={handleToggleChatbotHidden}
        />

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {bootstrapping && (
            <div className="mb-4 px-4 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs font-medium text-blue-800 dark:text-blue-200 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Synchronizing Sindhco starter batches, templates, and DRAP 2026 baseline...
            </div>
          )}

          {activeSection === 'dashboard' && <DashboardView onNavigate={handleNavigate} />}
          {activeSection === 'production' && <ProductionView key={targetBatchId || 'hall'} initialBatchId={targetBatchId} />}
          {activeSection === 'rnd' && <RndView />}
          {activeSection === 'qa' && <QaView />}
          {activeSection === 'regulatory' && <RegulatoryView />}
          {activeSection === 'raw-materials' && <RawMaterialsView />}
          {activeSection === 'bmr-register' && (
            <BmrRegisterView onOpenBatch={(batchId) => handleNavigate('production', batchId)} />
          )}
          {activeSection === 'bmr-documents' && <BmrDocumentsView onNavigate={handleNavigate} />}
          {activeSection === 'reports' && <ReportsView onNavigate={handleNavigate} />}
          {activeSection === 'settings' && <SettingsView />}
          {activeSection === 'help' && <HelpView />}
        </main>
      </div>

      <FloatingAiChatbot
        activeSection={activeSection}
        open={chatbotOpen}
        hidden={chatbotHidden}
        onSetOpen={setChatbotOpen}
        onHide={handleHideChatbot}
      />
    </div>
  );
};

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppStateProvider>
          <WorkspaceShell />
        </AppStateProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
