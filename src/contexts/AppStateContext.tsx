import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  pickBatchCreatePayload,
  pickDocumentCreatePayload,
  pickMachineCreatePayload,
  pickMaterialLotCreatePayload,
  pickMaterialTxCreatePayload,
  pickPackingRunPayload,
  pickProdTaskCreatePayload,
  pickQaIssueCreatePayload,
  pickQaSopCreatePayload,
  pickRegTaskCreatePayload,
  pickRegisterCreatePayload,
  pickRndFormulationCreatePayload,
  pickRndTaskCreatePayload,
  pickStageConfigPayload,
  pickStageCreatePayload,
  pickStockEntryPayload,
  pickTemplateCreatePayload,
} from '../lib/firestoreSanitizers';
import { useAuth } from './AuthContext';
import rawMaterialsSeedJson from '../data/rawMaterialsSeed.json';
import bmrRegisterSeedJson from '../data/bmrRegisterSeed.json';
import { DRAP_PASSAGES } from '../data/drapRulesSeed';
import {
  DEFAULT_STAGE_CONFIGS,
  SAMPLE_BMR_TEMPLATES,
  STARTER_MACHINES,
  STARTER_PRODUCTION_TASKS,
  STARTER_QA_ISSUES,
  STARTER_RND_FORMULATIONS,
  STARTER_RND_TASKS,
  STARTER_SOPS,
} from '../data/bmrTemplatesSeed';
import type {
  AiChatMessage,
  AuditLogEntry,
  BatchRecord,
  BatchStageRecord,
  BatchStatus,
  BatchStatusHistory,
  BatchStockSummary,
  BmrRegisterEntry,
  BmrTemplate,
  CapsuleFillRun,
  DispensingMaterialRow,
  DosageForm,
  MachineItem,
  MaterialLot,
  MaterialTransaction,
  PackingRun,
  ProductionTask,
  QaIssue,
  QaSop,
  RegTask,
  RndFormulation,
  RndTask,
  StageConfigItem,
  StageCorrection,
  StageType,
  StockLedgerEntry,
  SystemSettings,
  UploadedDocument,
} from '../types/spai';
import {
  POST_NOV_2026_BMR_FLOOR,
  POST_NOV_2026_BMR_START,
  applyStockLedgerMovement,
  calcCapsuleFillRun,
  calcCoatingMetrics,
  calcCompressionMetrics,
  calcMixingMetrics,
  createEmptyStockSummary,
  extractBmrNumeric,
  findLastDatedBmrNumber,
  findNextRealBmrSlot,
  findNextTrialBmrNo,
  hasRemainingStock,
  isLegacyRegisterRow,
  isPostNov30BmrEntry,
  isStockZero,
  parseUnitWeightMg,
  reverseStockLedgerEntry,
  supportsStockTracking,
  type StockMovementInput,
} from '../utils/batchCalculations';
import { daysBetween, daysUntil, formatDateDdMmmYyyy, formatTime24, makeSafeId, parseTimestampToIso } from '../utils/formatters';
import {
  formatLotArrivalDisplay,
  getLotArrivalIso,
  isMaterialLotEnded,
  parseRawMaterialDateToIso,
  resolveSequenceAwareDates,
} from '../utils/materialLotHelpers';
import type {
  FullBatchBackupBundle,
  WeeklyBackupResult,
} from '../utils/weeklyBackupZip';

export interface RawMaterialsQualityReport {
  totalRows: number;
  categories: { API: number; Excipient: number; 'Packing Material': number; Uncategorized: number };
  qcStatus: { Pass: number; Rejected: number; Quarantine: number; Blank: number; Other: number };
  missingBatchNo: number;
  missingMfgOrExp: number;
  formulaErrors: Array<{ row: number; grn: string; material: string; errors: string[] }>;
  unparsedDateCount: number;
  duplicateGrnCount: number;
}

export interface ProductPrefixItem {
  productName: string;
  prefix: string;
  lastSeq: number;
  sampleBatch: string;
  lastSize: string;
}

export interface AppAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  department: 'Production' | 'Regulatory' | 'Raw Materials' | 'QA' | 'R&D' | 'System';
  title: string;
  detail: string;
  targetSection: 'production' | 'regulatory' | 'raw-materials' | 'qa' | 'rnd' | 'settings';
  targetId?: string;
}

interface BmrCounterState {
  prefix: string;
  digits: number;
  lastNumber: number;
}

interface RawMaterialsSeedShape {
  quality: RawMaterialsQualityReport;
  lots: MaterialLot[];
}

interface BmrRegisterSeedShape {
  highestAssignedNumber: number;
  prefix: string;
  digits: number;
  productPrefixes: ProductPrefixItem[];
  rows: BmrRegisterEntry[];
}

const rawMaterialsSeed = rawMaterialsSeedJson as RawMaterialsSeedShape;
const bmrRegisterSeed = bmrRegisterSeedJson as BmrRegisterSeedShape;

const DEFAULT_SETTINGS: SystemSettings = {
  aiReadFormulationData: false,
  idleBatchDays: 2,
  intermediateIdleDays: 30,
  expiryAlertDays: 90,
  inspectionDate: '2026-12-20',
  goLiveDate: '2026-12-01',
  trialMode: true,
  theme: 'light',
  recordRetentionYears: 7,
};

function isLegacyStageConfig(stages: StageConfigItem[]): boolean {
  if (!Array.isArray(stages) || stages.length === 0) return true;
  return stages.some(
    (s) =>
      !s.stageType ||
      s.name === 'Preparation of Paste' ||
      s.name === 'Yield Reconciliation' ||
      (Array.isArray(s.fields) && s.fields.some((f) => f.key === 'date' || f.key === 'startTime' || f.key === 'endTime')),
  );
}

function inferStageType(stageName: string, dosageForm: DosageForm): StageType {
  const n = stageName.toLowerCase();
  if (n.includes('dispens')) return 'dispensing';
  if (n.includes('wet gran')) return 'wet_granulation';
  if (n.includes('dry gran')) return 'dry_granulation';
  if (n.includes('dry')) return 'drying';
  if (n.includes('mix')) return 'mixing';
  if (n.includes('compress')) return 'compression';
  if (n.includes('coat')) return 'coating';
  if (n.includes('fill') && dosageForm === 'Capsule') return 'capsule_filling';
  if (n.includes('fill')) return 'filling';
  if (n.includes('pack')) return 'packing';
  return 'process';
}

interface NextBmrSlotInfo {
  counterNumber: number;
  nextNumber: number;
  bmrNo: string;
  existingBlankRow: BmrRegisterEntry | null;
  nextSr: number;
}

interface AppStateContextValue {
  bootstrapping: boolean;
  lastSyncDisplay: string;
  serverTimeOffsetMs: number;
  settings: SystemSettings;
  bmrCounter: BmrCounterState;
  nextRealBmrSlot: NextBmrSlotInfo;
  nextTrialBmrNo: string;
  stageConfigs: Record<DosageForm, StageConfigItem[]>;
  batches: BatchRecord[];
  bmrRegister: BmrRegisterEntry[];
  bmrTemplates: BmrTemplate[];
  materialLots: MaterialLot[];
  materialQuality: RawMaterialsQualityReport;
  materialTransactions: MaterialTransaction[];
  regTasks: RegTask[];
  rndTasks: RndTask[];
  rndFormulations: RndFormulation[];
  qaSops: QaSop[];
  qaIssues: QaIssue[];
  machines: MachineItem[];
  productionTasks: ProductionTask[];
  uploadedDocuments: UploadedDocument[];
  aiMessages: AiChatMessage[];
  auditLogs: AuditLogEntry[];
  alerts: AppAlert[];
  productPrefixes: ProductPrefixItem[];
  suggestNextBatchNo: (productName: string) => { suggested: string; prefix: string };
  updateSettings: (patch: Partial<SystemSettings>, reason?: string) => Promise<void>;
  updateStageConfig: (dosageForm: DosageForm, stages: StageConfigItem[]) => Promise<void>;
  createBatch: (params: {
    productName: string;
    dosageForm: DosageForm;
    batchSize: number;
    batchUnit: string;
    unitSize?: string;
    unitWeightMg?: number;
    packSize?: number;
    packConfig?: string;
    batchNo: string;
    batchOverrideReason?: string;
    template?: BmrTemplate;
    forceRegisterSeries?: boolean;
  }) => Promise<BatchRecord>;
  fetchBatchDetails: (batchId: string) => Promise<{
    stages: BatchStageRecord[];
    corrections: StageCorrection[];
    statusHistory: BatchStatusHistory[];
    packingRuns: PackingRun[];
    stockEntries: StockLedgerEntry[];
  }>;
  saveBatchStage: (params: {
    batch: BatchRecord;
    stage: BatchStageRecord;
    completeStage: boolean;
    dispensingRows?: DispensingMaterialRow[];
  }) => Promise<void>;
  markStageNotRequired: (batch: BatchRecord, stage: BatchStageRecord, reason: string) => Promise<void>;
  recordCapsuleFillRun: (params: {
    batch: BatchRecord;
    stage: BatchStageRecord;
    powderUsedKg?: number;
    capsulesFilled?: number;
    capsuleFillWeightMg: number;
    note?: string;
  }) => Promise<{ run: CapsuleFillRun; nextSummary: BatchStockSummary }>;
  addStockEntry: (batch: BatchRecord, input: Omit<StockMovementInput, 'batchId' | 'userEmail' | 'userName'>) => Promise<BatchStockSummary>;
  reverseStockEntry: (batch: BatchRecord, originalEntry: StockLedgerEntry, reason: string, date?: string) => Promise<BatchStockSummary>;
  closeBatchManually: (batch: BatchRecord, reason: string) => Promise<void>;
  deleteAllTrialData: () => Promise<number>;
  importBmrLogRows: (rows: Array<Partial<BmrRegisterEntry> & { bmrNo: string }>) => Promise<{ addedCount: number; skippedCount: number; newCounter: number }>;
  correctLockedStageField: (params: {
    batch: BatchRecord;
    stage: BatchStageRecord;
    fieldKey: string;
    fieldLabel: string;
    oldValue: string;
    newValue: string;
    reason: string;
  }) => Promise<void>;
  changeBatchStatus: (batch: BatchRecord, toStatus: BatchStatus, reason: string, extra?: {
    intermediateLocation?: string;
    intermediateQty?: number;
    intermediateUnit?: string;
  }) => Promise<void>;
  recordBatchIdleReason: (batch: BatchRecord, reason: string) => Promise<void>;
  addPackingRun: (batch: BatchRecord, orderRef: string, quantity: number, packConfig: string) => Promise<void>;
  approveBmrRegisterRow: (entry: BmrRegisterEntry) => Promise<void>;
  voidBmrRegisterRow: (entry: BmrRegisterEntry, reason: string) => Promise<void>;
  editBmrRegisterRow: (
    entry: BmrRegisterEntry,
    updates: {
      dateDisplay: string;
      dateIso: string;
      productName: string;
      batchNo: string;
      batchSize: string;
      status: string;
      specialPrice: string;
    },
    reason?: string,
  ) => Promise<void>;
  deleteBmrRegisterRow: (entry: BmrRegisterEntry, reason: string) => Promise<void>;
  saveBmrTemplate: (tpl: BmrTemplate) => Promise<void>;
  receiveMaterialLot: (lotInput: {
    materialName: string;
    category: MaterialLot['category'];
    mfrBatch: string;
    manufacturer: string;
    supplier: string;
    grn: string;
    origin: string;
    qtyReceived: number;
    unit: string;
    receivedDate?: string;
    mfgDisplay: string;
    expDate: string;
  }) => Promise<void>;
  updateMaterialLot: (
    lot: MaterialLot,
    updates: Partial<MaterialLot>,
    reason?: string,
  ) => Promise<void>;
  updateMaterialQcStatus: (lot: MaterialLot, qcStatus: MaterialLot['qcStatus'], qcNo: string) => Promise<void>;
  toggleMaterialLotEnded: (lot: MaterialLot, ended: boolean) => Promise<void>;
  addRegTask: (task: Omit<RegTask, 'id' | 'deleted'>) => Promise<void>;
  updateRegTask: (task: RegTask, patch: Partial<RegTask>) => Promise<void>;
  addRndTask: (task: Omit<RndTask, 'id' | 'deleted'>) => Promise<RndTask>;
  updateRndTask: (task: RndTask, patch: Partial<RndTask>) => Promise<void>;
  saveRndFormulation: (f: Omit<RndFormulation, 'id' | 'deleted'>, existingId?: string) => Promise<void>;
  saveQaSop: (sop: Omit<QaSop, 'id' | 'deleted'>, existingId?: string) => Promise<void>;
  approveQaSop: (sop: QaSop) => Promise<void>;
  saveQaIssue: (issue: Omit<QaIssue, 'id' | 'deleted'>, existingId?: string) => Promise<void>;
  updateMachineStatus: (machine: MachineItem, status: MachineItem['status']) => Promise<void>;
  addProductionTask: (title: string, batchId: string, bmrNo: string, dueDate: string) => Promise<void>;
  toggleProductionTask: (task: ProductionTask) => Promise<void>;
  addUploadedDocument: (docItem: Omit<UploadedDocument, 'id' | 'deleted' | 'uploadedBy'>) => Promise<void>;
  askAiAssistant: (
    department: string,
    question: string,
    options?: {
      mode?: 'grounded' | 'rnd_open';
      projectContext?: {
        title?: string;
        studyType?: string;
        productLink?: string;
        notes?: string;
      };
    },
  ) => Promise<{ text: string; sources: Array<{ fileName: string; page: string; ruleRef?: string }> }>;
  generateSopWithAi: (params: { title: string; department: string; machineName: string; notes: string }) => Promise<QaSop['sections']>;
  draftCapaWithAi: (issue: QaIssue) => Promise<{ impact: string; rootCause: string; correctiveAction: string; capaDraft: string }>;
  suggestDrapTasksWithAi: (focusArea: string) => Promise<void>;
  importRawMaterialsCsv: (csvText: string) => Promise<RawMaterialsQualityReport>;
  importRawMaterialsRows: (
    rows: string[][],
    onProgress?: (status: string) => void,
  ) => Promise<{ report: RawMaterialsQualityReport; addedCount: number; updatedCount: number; unchangedCount: number }>;
  exportFullJsonBackup: () => void;
  exportWeeklyZipBackup: () => Promise<WeeklyBackupResult>;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export const AppStateProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { firebaseUser, profile, getIdToken } = useAuth();
  const isOwner = (firebaseUser?.email || '').toLowerCase() === 'sulemandrzia@gmail.com';

  const [bootstrapping, setBootstrapping] = useState(false);
  const [lastSyncDisplay, setLastSyncDisplay] = useState<string>(formatTime24(new Date()));
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);

  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [bmrCounter, setBmrCounter] = useState<BmrCounterState>({
    prefix: bmrRegisterSeed.prefix,
    digits: bmrRegisterSeed.digits,
    lastNumber: findLastDatedBmrNumber(bmrRegisterSeed.rows, POST_NOV_2026_BMR_FLOOR),
  });
  const [systemStateLoaded, setSystemStateLoaded] = useState(false);
  const [hasSettingsDoc, setHasSettingsDoc] = useState(false);
  const [liveRegisterLoaded, setLiveRegisterLoaded] = useState(false);
  const [rawBatchesLoaded, setRawBatchesLoaded] = useState(false);
  const postNovCleanupRanRef = useRef(false);
  const [stageConfigs, setStageConfigs] = useState<Record<DosageForm, StageConfigItem[]>>(DEFAULT_STAGE_CONFIGS);
  const [rawBatches, setRawBatches] = useState<BatchRecord[]>([]);
  const [liveRegisterMap, setLiveRegisterMap] = useState<Record<string, BmrRegisterEntry>>({});
  const [bmrTemplates, setBmrTemplates] = useState<BmrTemplate[]>(SAMPLE_BMR_TEMPLATES);
  const [liveLotsMap, setLiveLotsMap] = useState<Record<string, MaterialLot>>({});
  const [importedSeedLots, setImportedSeedLots] = useState<MaterialLot[] | null>(null);
  const [importedQuality, setImportedQuality] = useState<RawMaterialsQualityReport | null>(null);
  const [materialTransactions, setMaterialTransactions] = useState<MaterialTransaction[]>([]);
  const [regTasks, setRegTasks] = useState<RegTask[]>([]);
  const [rndTasks, setRndTasks] = useState<RndTask[]>([]);
  const [rndFormulations, setRndFormulations] = useState<RndFormulation[]>([]);
  const [qaSops, setQaSops] = useState<QaSop[]>([]);
  const [qaIssues, setQaIssues] = useState<QaIssue[]>([]);
  const [machines, setMachines] = useState<MachineItem[]>(STARTER_MACHINES);
  const [productionTasks, setProductionTasks] = useState<ProductionTask[]>([]);
  const [uploadedDocuments, setUploadedDocuments] = useState<UploadedDocument[]>([]);
  const [aiMessages, setAiMessages] = useState<AiChatMessage[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  // Apply theme to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // Sync server time once on mount
  useEffect(() => {
    fetch('/api/time')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { epochMs?: number } | null) => {
        if (data?.epochMs) {
          setServerTimeOffsetMs(data.epochMs - Date.now());
        }
      })
      .catch(() => {});
  }, []);

  const scopedQuery = useCallback(
    (colName: string) => {
      if (!firebaseUser) return null;
      const colRef = collection(db, colName);
      if (isOwner) {
        return query(colRef, where('orgId', '==', 'sindhco'));
      }
      return query(colRef, where('orgId', '==', 'sindhco'), where('ownerUid', '==', firebaseUser.uid));
    },
    [firebaseUser, isOwner],
  );

  const scopedSubQuery = useCallback(
    (batchId: string, subCol: string) => {
      if (!firebaseUser) return null;
      const colRef = collection(db, 'batches', batchId, subCol);
      if (isOwner) {
        return query(colRef, where('orgId', '==', 'sindhco'));
      }
      return query(colRef, where('orgId', '==', 'sindhco'), where('ownerUid', '==', firebaseUser.uid));
    },
    [firebaseUser, isOwner],
  );

  const writeAuditLog = useCallback(
    async (entry: {
      tableName: string;
      recordId: string;
      action: string;
      oldValue?: string;
      newValue?: string;
      reason?: string;
    }) => {
      if (!firebaseUser) return;
      const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      try {
        await setDoc(doc(db, 'audit_log', id), {
          id,
          tableName: entry.tableName.slice(0, 60),
          recordId: entry.recordId.slice(0, 128),
          action: entry.action.slice(0, 60),
          oldValue: (entry.oldValue || '').slice(0, 400),
          newValue: (entry.newValue || '').slice(0, 400),
          reason: (entry.reason || '').slice(0, 400),
          userEmail: firebaseUser.email || 'staff@sindhco.local',
          userName: profile?.name || firebaseUser.displayName || 'Sindhco Staff',
          orgId: 'sindhco',
          ownerUid: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Audit log write notice:', err);
      }
    },
    [firebaseUser, profile],
  );

  // One-time workspace bootstrap
  useEffect(() => {
    if (!firebaseUser || !profile) return;
    if (!isOwner && profile.role !== 'Administrator') return;
    let cancelled = false;

    const bootstrapWorkspace = async () => {
      setBootstrapping(true);
      let currentStep = 'workspace_bootstrap:system_state';
      try {
        const counterQuery = scopedQuery('system_state');
        if (!counterQuery) return;
        const sysSnap = await getDocs(counterQuery);
        const existingIds = new Set(sysSnap.docs.map((d) => d.id));

        const initialCounterNumber = findLastDatedBmrNumber(bmrRegisterSeed.rows, POST_NOV_2026_BMR_FLOOR);
        if (!existingIds.has('bmr_counter') || !existingIds.has('settings')) {
          const wb = writeBatch(db);
          if (!existingIds.has('bmr_counter')) {
            wb.set(doc(db, 'system_state', 'bmr_counter'), {
              docType: 'counter',
              orgId: 'sindhco',
              ownerUid: firebaseUser.uid,
              prefix: bmrRegisterSeed.prefix,
              digits: bmrRegisterSeed.digits,
              lastNumber: initialCounterNumber,
              updatedBy: firebaseUser.email || 'sulemandrzia@gmail.com',
              updatedAt: serverTimestamp(),
            });
          }
          if (!existingIds.has('settings')) {
            wb.set(doc(db, 'system_state', 'settings'), {
              docType: 'settings',
              orgId: 'sindhco',
              ownerUid: firebaseUser.uid,
              aiReadFormulationData: false,
              idleBatchDays: 2,
              intermediateIdleDays: 30,
              expiryAlertDays: 90,
              inspectionDate: '2026-12-20',
              goLiveDate: '2026-12-01',
              trialMode: true,
              theme: 'light',
              postNov2026ResetDone: true,
              updatedBy: firebaseUser.email || 'sulemandrzia@gmail.com',
              updatedAt: serverTimestamp(),
            });
          }
          await wb.commit();
        }

        // Seed or upgrade stage configs to current stage definitions
        currentStep = 'workspace_bootstrap:stage_configs';
        const stageCfgQuery = scopedQuery('stage_configs');
        if (stageCfgQuery) {
          const stageCfgSnap = await getDocs(stageCfgQuery);
          const existingByDf = new Map<string, StageConfigItem[]>();
          stageCfgSnap.docs.forEach((d) => {
            const data = d.data() as { dosageForm?: string; stages?: StageConfigItem[] };
            existingByDf.set(data.dosageForm || d.id, data.stages || []);
          });

          const wbCfg = writeBatch(db);
          let hasCfgChanges = false;
          (Object.keys(DEFAULT_STAGE_CONFIGS) as DosageForm[]).forEach((df) => {
            const existing = existingByDf.get(df);
            if (!existing || isLegacyStageConfig(existing)) {
              wbCfg.set(doc(db, 'stage_configs', df), pickStageConfigPayload(df, DEFAULT_STAGE_CONFIGS[df], firebaseUser.uid));
              hasCfgChanges = true;
            }
          });
          if (hasCfgChanges) {
            await wbCfg.commit();
          }
        }

        // Seed BMR templates
        currentStep = 'workspace_bootstrap:bmr_templates';
        const tplQuery = scopedQuery('bmr_templates');
        if (tplQuery) {
          const tplSnap = await getDocs(tplQuery);
          if (tplSnap.empty) {
            const wbTpl = writeBatch(db);
            SAMPLE_BMR_TEMPLATES.forEach((tpl) => {
              wbTpl.set(doc(db, 'bmr_templates', tpl.id), pickTemplateCreatePayload(tpl, firebaseUser.uid));
            });
            await wbTpl.commit();
          }
        }

        // Seed regulatory, R&D, QA, machines, and production tasks if missing
        currentStep = 'workspace_bootstrap:reg_tasks';
        const regQuery = scopedQuery('reg_tasks');
        if (regQuery) {
          const regSnap = await getDocs(regQuery);
          if (regSnap.empty && !cancelled) {
            const { STARTER_REG_TASKS } = await import('../data/drapRulesSeed');
            const wb2 = writeBatch(db);
            STARTER_REG_TASKS.forEach((t) => {
              wb2.set(doc(db, 'reg_tasks', t.id), pickRegTaskCreatePayload(t, firebaseUser.uid));
            });
            await wb2.commit();
          }
        }

        currentStep = 'workspace_bootstrap:qa_rnd_ops';
        const rndQuery = scopedQuery('rnd_tasks');
        if (rndQuery) {
          const rndSnap = await getDocs(rndQuery);
          if (rndSnap.empty && !cancelled) {
            const wb3 = writeBatch(db);
            STARTER_RND_TASKS.forEach((t) => {
              wb3.set(doc(db, 'rnd_tasks', t.id), pickRndTaskCreatePayload(t, firebaseUser.uid));
            });
            STARTER_RND_FORMULATIONS.forEach((f) => {
              wb3.set(doc(db, 'rnd_formulations', f.id), pickRndFormulationCreatePayload(f, firebaseUser.uid));
            });
            STARTER_SOPS.forEach((s) => {
              wb3.set(doc(db, 'qa_sops', s.id), pickQaSopCreatePayload(s, firebaseUser.uid));
            });
            STARTER_QA_ISSUES.forEach((i) => {
              wb3.set(doc(db, 'qa_issues', i.id), pickQaIssueCreatePayload(i, firebaseUser.uid));
            });
            STARTER_MACHINES.forEach((m) => {
              wb3.set(doc(db, 'machines', m.id), pickMachineCreatePayload(m, firebaseUser.uid));
            });
            STARTER_PRODUCTION_TASKS.forEach((pt) => {
              wb3.set(doc(db, 'production_tasks', pt.id), pickProdTaskCreatePayload(pt, firebaseUser.uid));
            });
            await wb3.commit();
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, currentStep);
      } finally {
        if (!cancelled) setBootstrapping(false);
      }
    };

    bootstrapWorkspace();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, profile, isOwner, scopedQuery]);

  // Live Firestore subscriptions
  useEffect(() => {
    if (!firebaseUser || !profile) return;

    const unsubs: Array<() => void> = [];
    const bumpSync = () => setLastSyncDisplay(formatTime24(new Date()));

    const subscribeCol = <T,>(
      colName: string,
      handler: (items: Array<T & { id: string }>) => void,
    ) => {
      const q = scopedQuery(colName);
      if (!q) return;
      const u = onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
          handler(rows);
          bumpSync();
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, colName);
        },
      );
      unsubs.push(u);
    };

    subscribeCol<Record<string, unknown>>('system_state', (rows) => {
      for (const r of rows) {
        if (r.id === 'settings') {
          setHasSettingsDoc(true);
          setSettings({
            aiReadFormulationData: Boolean(r.aiReadFormulationData),
            idleBatchDays: typeof r.idleBatchDays === 'number' ? r.idleBatchDays : 2,
            intermediateIdleDays: typeof r.intermediateIdleDays === 'number' ? r.intermediateIdleDays : 30,
            expiryAlertDays: typeof r.expiryAlertDays === 'number' ? r.expiryAlertDays : 90,
            inspectionDate: typeof r.inspectionDate === 'string' ? r.inspectionDate : '2026-12-20',
            goLiveDate: typeof r.goLiveDate === 'string' && r.goLiveDate ? r.goLiveDate : '2026-12-01',
            trialMode: typeof r.trialMode === 'boolean' ? r.trialMode : true,
            theme: r.theme === 'dark' ? 'dark' : 'light',
            recordRetentionYears: 7,
            lastBackupIso: typeof r.lastBackupIso === 'string' ? r.lastBackupIso : undefined,
            lastBackupDisplay: typeof r.lastBackupDisplay === 'string' ? r.lastBackupDisplay : undefined,
            postNov2026ResetDone: typeof r.postNov2026ResetDone === 'boolean' ? r.postNov2026ResetDone : false,
          });
        } else if (r.id === 'bmr_counter') {
          setBmrCounter({
            prefix: typeof r.prefix === 'string' ? r.prefix : 'BMR-',
            digits: typeof r.digits === 'number' ? r.digits : 6,
            lastNumber:
              typeof r.lastNumber === 'number'
                ? r.lastNumber
                : findLastDatedBmrNumber(bmrRegisterSeed.rows, POST_NOV_2026_BMR_FLOOR),
          });
        }
      }
      setSystemStateLoaded(true);
    });

    subscribeCol<StageConfigItem[] & { dosageForm?: DosageForm; stages?: StageConfigItem[] }>('stage_configs', (rows) => {
      if (rows.length === 0) return;
      setStageConfigs((prev) => {
        const next = { ...prev };
        for (const r of rows) {
          const df = (r.dosageForm || r.id) as DosageForm;
          if (df && Array.isArray(r.stages)) {
            next[df] = isLegacyStageConfig(r.stages) ? DEFAULT_STAGE_CONFIGS[df] : r.stages;
          }
        }
        return next;
      });
    });

    subscribeCol<BatchRecord>('batches', (rows) => {
      const cleaned = rows
        .filter((b) => !b.deleted)
        .map((b) => ({
          ...b,
          lastActivityIso: parseTimestampToIso(b.lastActivityAt || b.updatedAt || b.createdAt),
        }))
        .sort((a, b) => b.bmrNo.localeCompare(a.bmrNo));
      setRawBatches(cleaned);
      setRawBatchesLoaded(true);
    });

    subscribeCol<BmrRegisterEntry>('bmr_register', (rows) => {
      const map: Record<string, BmrRegisterEntry> = {};
      for (const r of rows) {
        map[r.bmrNo || r.id] = { ...r, isLiveOverride: true };
      }
      setLiveRegisterMap(map);
      setLiveRegisterLoaded(true);
    });

    subscribeCol<BmrTemplate>('bmr_templates', (rows) => {
      if (rows.length === 0) return;
      const modeMap = new Map(SAMPLE_BMR_TEMPLATES.map((t) => [t.id, t.scalingMode]));
      setBmrTemplates(
        rows.map((r) => ({
          ...r,
          scalingMode: r.scalingMode || modeMap.get(r.id) || (r.batchUnit === 'liters' ? 'liquid_10ml' : 'per_unit'),
        })),
      );
    });

    subscribeCol<MaterialLot>('material_lots', (rows) => {
      const map: Record<string, MaterialLot> = {};
      for (const r of rows) {
        map[r.id] = r;
      }
      setLiveLotsMap(map);
    });

    subscribeCol<MaterialTransaction>('material_transactions', (rows) => {
      const sorted = rows
        .map((r) => ({ ...r, createdIso: parseTimestampToIso(r.createdAt) }))
        .sort((a, b) => (b.createdIso || '').localeCompare(a.createdIso || ''));
      setMaterialTransactions(sorted);
    });

    subscribeCol<RegTask>('reg_tasks', (rows) => {
      setRegTasks(rows.filter((t) => !t.deleted));
    });

    subscribeCol<RndTask>('rnd_tasks', (rows) => {
      setRndTasks(rows.filter((t) => !t.deleted));
    });

    subscribeCol<RndFormulation>('rnd_formulations', (rows) => {
      setRndFormulations(rows.filter((f) => !f.deleted));
    });

    subscribeCol<QaSop>('qa_sops', (rows) => {
      setQaSops(rows.filter((s) => !s.deleted));
    });

    subscribeCol<QaIssue>('qa_issues', (rows) => {
      setQaIssues(rows.filter((i) => !i.deleted));
    });

    subscribeCol<MachineItem>('machines', (rows) => {
      if (rows.length > 0) setMachines(rows);
    });

    subscribeCol<ProductionTask>('production_tasks', (rows) => {
      setProductionTasks(rows.filter((t) => !t.deleted));
    });

    subscribeCol<UploadedDocument>('documents', (rows) => {
      setUploadedDocuments(rows.filter((d) => !d.deleted));
    });

    subscribeCol<AiChatMessage>('ai_messages', (rows) => {
      const sorted = rows
        .map((m) => ({
          ...m,
          createdDisplay: `${formatDateDdMmmYyyy(parseTimestampToIso(m.createdAt))} ${formatTime24(parseTimestampToIso(m.createdAt))}`,
        }))
        .sort((a, b) => a.id.localeCompare(b.id));
      setAiMessages(sorted);
    });

    subscribeCol<AuditLogEntry>('audit_log', (rows) => {
      const sorted = rows
        .map((l) => ({
          ...l,
          createdDisplay: `${formatDateDdMmmYyyy(parseTimestampToIso(l.createdAt))} ${formatTime24(parseTimestampToIso(l.createdAt))}`,
        }))
        .sort((a, b) => b.id.localeCompare(a.id));
      setAuditLogs(sorted);
    });

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [firebaseUser, profile, scopedQuery]);

  // One-time cleanup: remove all BMR Register entries added after 30-Nov-2026 (or >= BMR-262111)
  // and reset counter to 262110 so new post-Nov entries start cleanly from BMR-262111 onwards.
  useEffect(() => {
    if (!firebaseUser || !profile) return;
    if (!isOwner && profile.role !== 'Administrator') return;
    if (!systemStateLoaded || !hasSettingsDoc || !liveRegisterLoaded || !rawBatchesLoaded) return;
    if (settings.postNov2026ResetDone || postNovCleanupRanRef.current) return;

    postNovCleanupRanRef.current = true;

    const runOneTimePostNovReset = async () => {
      try {
        const regEntriesToDelete = Object.values(liveRegisterMap).filter((entry) =>
          isPostNov30BmrEntry(entry),
        );
        const removedBmrSet = new Set(regEntriesToDelete.map((e) => (e.bmrNo || '').trim().toUpperCase()));

        for (let i = 0; i < regEntriesToDelete.length; i += 400) {
          const chunk = regEntriesToDelete.slice(i, i + 400);
          const wb = writeBatch(db);
          for (const entry of chunk) {
            const docId = entry.id || entry.bmrNo;
            if (docId) wb.delete(doc(db, 'bmr_register', docId));
          }
          await wb.commit();
        }

        const batchesToRemove = rawBatches.filter((b) => {
          if (b.isTrial) return false;
          const bmrUpper = (b.bmrNo || '').trim().toUpperCase();
          if (removedBmrSet.has(bmrUpper)) return true;
          const num = extractBmrNumeric(b.bmrNo);
          if (num !== null && num >= POST_NOV_2026_BMR_START) return true;
          const actIso = (b.lastActivityIso || '').slice(0, 10);
          if (b.id.startsWith('batch_bmr_') && actIso > '2026-11-30' && (num === null || num >= 260000)) {
            return true;
          }
          return false;
        });

        for (let i = 0; i < batchesToRemove.length; i += 400) {
          const chunk = batchesToRemove.slice(i, i + 400);
          const wb = writeBatch(db);
          for (const b of chunk) {
            wb.update(doc(db, 'batches', b.id), {
              deleted: true,
              deleteReason: 'Removed post-30-Nov BMR entry; sequence starts at BMR-262111',
              updatedAt: serverTimestamp(),
              lastActivityAt: serverTimestamp(),
            });
          }
          await wb.commit();
        }

        const counterRef = doc(db, 'system_state', 'bmr_counter');
        const counterSnap = await getDoc(counterRef);
        if (counterSnap.exists()) {
          await updateDoc(counterRef, {
            lastNumber: POST_NOV_2026_BMR_FLOOR,
            updatedBy: firebaseUser.email || 'staff',
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(counterRef, {
            docType: 'counter',
            orgId: 'sindhco',
            ownerUid: firebaseUser.uid,
            prefix: bmrRegisterSeed.prefix,
            digits: bmrRegisterSeed.digits,
            lastNumber: POST_NOV_2026_BMR_FLOOR,
            updatedBy: firebaseUser.email || 'staff',
            updatedAt: serverTimestamp(),
          });
        }

        await setDoc(
          doc(db, 'system_state', 'settings'),
          {
            postNov2026ResetDone: true,
            updatedBy: firebaseUser.email || 'staff',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );

        await writeAuditLog({
          tableName: 'bmr_register',
          recordId: 'POST_NOV_2026_RESET',
          action: 'Reset Post-30-Nov BMR Entries',
          newValue: `Removed ${regEntriesToDelete.length} register row(s), ${batchesToRemove.length} batch(es); counter reset to ${POST_NOV_2026_BMR_FLOOR} (next: BMR-${POST_NOV_2026_BMR_START})`,
        });
      } catch (err) {
        console.warn('Post-Nov BMR reset notice:', err);
        postNovCleanupRanRef.current = false;
      }
    };

    runOneTimePostNovReset();
  }, [
    firebaseUser,
    profile,
    isOwner,
    systemStateLoaded,
    hasSettingsDoc,
    liveRegisterLoaded,
    rawBatchesLoaded,
    settings.postNov2026ResetDone,
    liveRegisterMap,
    rawBatches,
    writeAuditLog,
  ]);

  // Merged Master BMR Register (1,138 seed + live overrides + new live batches + imported rows)
  const bmrRegister = useMemo(() => {
    const byBmr = new Map<string, BmrRegisterEntry>();
    for (const row of bmrRegisterSeed.rows) {
      byBmr.set(row.bmrNo, row);
    }
    for (const [bmrNo, override] of Object.entries(liveRegisterMap)) {
      const base = byBmr.get(bmrNo);
      byBmr.set(bmrNo, base ? { ...base, ...override } : override);
    }
    return Array.from(byBmr.values())
      .filter((r) => !r.deleted)
      .sort((a, b) => b.sr - a.sr);
  }, [liveRegisterMap]);

  // Exclude legacy pre-go-live seed batches from active virtual BMR batches, while keeping all live created batches
  const batches = useMemo(() => {
    const regByBmr = new Map(bmrRegister.map((r) => [r.bmrNo, r]));
    return rawBatches.filter((b) => {
      if (b.isTrial || b.id.startsWith('batch_bmr_')) return true;
      const regRow = regByBmr.get(b.bmrNo);
      if (regRow && isLegacyRegisterRow(regRow, settings.goLiveDate)) return false;
      return true;
    });
  }, [rawBatches, bmrRegister, settings.goLiveDate]);

  const nextRealBmrSlot = useMemo(
    () => findNextRealBmrSlot(bmrRegister, bmrCounter.prefix, bmrCounter.digits),
    [bmrRegister, bmrCounter.prefix, bmrCounter.digits],
  );

  const nextTrialBmrNo = useMemo(() => findNextTrialBmrNo(rawBatches), [rawBatches]);

  // Merged Raw Material Lots (1,567 seed + live overrides/additions)
  const materialLots = useMemo(() => {
    const baseList = importedSeedLots || rawMaterialsSeed.lots;
    const byId = new Map<string, MaterialLot>();
    for (const lot of baseList) {
      byId.set(lot.id, lot);
    }
    for (const [id, override] of Object.entries(liveLotsMap)) {
      const existing = byId.get(id);
      byId.set(id, existing ? { ...existing, ...override } : override);
    }
    return Array.from(byId.values());
  }, [importedSeedLots, liveLotsMap]);

  const materialQuality = useMemo<RawMaterialsQualityReport>(() => {
    if (importedQuality) return importedQuality;
    return rawMaterialsSeed.quality;
  }, [importedQuality]);

  // Live Alerts computation (2-day idle applies ONLY to manufacturing stages 'Active', never 'Manufactured' stock waiting for orders)
  const alerts = useMemo<AppAlert[]>(() => {
    const now = new Date(Date.now() + serverTimeOffsetMs);
    const list: AppAlert[] = [];

    for (const b of batches) {
      if (b.status === 'Active' && b.lastActivityIso) {
        const idleDays = daysBetween(b.lastActivityIso, now);
        if (idleDays >= settings.idleBatchDays && !b.idleReason?.trim()) {
          list.push({
            id: `alert-idle-${b.id}`,
            severity: 'critical',
            department: 'Production',
            title: `${b.productName} (${b.batchNo}) idle for ${Math.floor(idleDays)} days`,
            detail: `${b.bmrNo} requires a mandatory idle reason before continuing.`,
            targetSection: 'production',
            targetId: b.id,
          });
        }
      }
    }

    // 2. DRAP due/overdue
    const overdueReg = regTasks.filter((t) => t.acceptanceState === 'Accepted' && t.status !== 'Done' && (daysUntil(t.dueDate, now) ?? 99) < 0);
    if (overdueReg.length > 0) {
      list.push({
        id: 'alert-reg-overdue',
        severity: 'critical',
        department: 'Regulatory',
        title: `${overdueReg.length} DRAP inspection task(s) overdue`,
        detail: `Nearest: ${overdueReg[0].title} (${overdueReg[0].ruleRef})`,
        targetSection: 'regulatory',
      });
    } else {
      const pendingReg = regTasks.filter((t) => t.acceptanceState === 'Suggested');
      if (pendingReg.length > 0) {
        list.push({
          id: 'alert-reg-review',
          severity: 'warning',
          department: 'Regulatory',
          title: `DRAP AMHP Rules 2026 — ${pendingReg.length} suggested task(s) for review`,
          detail: 'Review and accept/reject AI-extracted compliance tasks before inspection.',
          targetSection: 'regulatory',
        });
      }
    }

    // 3. Near-expiry / Rejected raw materials (skip ended/pre-October lots)
    const nearExpiry = materialLots.filter((l) => {
      if (!l.expDate || isMaterialLotEnded(l)) return false;
      const d = daysUntil(l.expDate, now);
      return d !== null && d <= settings.expiryAlertDays;
    });
    if (nearExpiry.length > 0) {
      list.push({
        id: 'alert-rm-expiry',
        severity: 'warning',
        department: 'Raw Materials',
        title: `${nearExpiry.length} raw material lot(s) expiring within ${settings.expiryAlertDays} days`,
        detail: `Check FEFO priority and quarantine status in Raw Materials Store.`,
        targetSection: 'raw-materials',
      });
    }

    // 4. Open QA Issues
    const openIssues = qaIssues.filter((i) => i.status !== 'Closed');
    if (openIssues.length > 0) {
      list.push({
        id: 'alert-qa-issues',
        severity: 'warning',
        department: 'QA',
        title: `${openIssues.length} active QA Deviation / OOS / CAPA item(s)`,
        detail: openIssues[0].title,
        targetSection: 'qa',
      });
    }

    // 5. Pending R&D Stability
    const pendingRnd = rndTasks.filter((t) => t.studyType === 'Stability Study' && t.status !== 'Done');
    if (pendingRnd.length > 0) {
      list.push({
        id: 'alert-rnd-stability',
        severity: 'info',
        department: 'R&D',
        title: `${pendingRnd.length} pending Stability Study task(s)`,
        detail: pendingRnd[0].title,
        targetSection: 'rnd',
      });
    }

    // 6. Weekly Cumulative Full Backup (.zip) reminder
    const backupDays = settings.lastBackupIso ? daysBetween(settings.lastBackupIso, now) : null;
    if (backupDays === null || backupDays >= 7) {
      list.push({
        id: 'alert-weekly-backup-due',
        severity: 'warning',
        department: 'System',
        title:
          backupDays === null
            ? 'Weekly Full Backup (.zip) Not Taken Yet'
            : `Weekly Full Backup (.zip) Due (${Math.floor(backupDays)} days since last backup)`,
        detail: settings.lastBackupDisplay
          ? `Last cumulative backup: ${settings.lastBackupDisplay}. Download all till-date Excel, Word BMR & JSON files in Settings.`
          : 'Download your cumulative till-date Excel, Word BMR & JSON archive from Settings.',
        targetSection: 'settings',
      });
    }

    return list;
  }, [batches, regTasks, materialLots, qaIssues, rndTasks, settings, serverTimeOffsetMs]);

  const suggestNextBatchNo = useCallback(
    (productName: string): { suggested: string; prefix: string } => {
      const clean = productName.toLowerCase().trim();
      const matched =
        bmrRegisterSeed.productPrefixes.find((p) => clean.includes(p.productName.toLowerCase())) ||
        bmrRegisterSeed.productPrefixes.find((p) => p.productName.toLowerCase().includes(clean.split(' ')[0] || ''));

      const prefix = matched?.prefix || productName.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'SN';
      let maxNum = 0;

      const scanBatch = (bNo: string) => {
        const m = bNo.match(new RegExp(`^${prefix}-(\\d+)$`, 'i'));
        if (m) {
          const val = Number(m[1]);
          if (Number.isFinite(val) && val < 99999 && val > maxNum) maxNum = val;
        }
      };

      bmrRegister.forEach((r) => scanBatch(r.batchNo));
      batches.forEach((b) => scanBatch(b.batchNo));

      const nextNum = maxNum > 0 ? maxNum + 1 : 1;
      const padded = String(nextNum).padStart(3, '0');
      return { suggested: `${prefix}-${padded}`, prefix };
    },
    [bmrRegister, batches],
  );

  const updateSettings = useCallback(
    async (patch: Partial<SystemSettings>, reason?: string) => {
      if (!firebaseUser) return;
      const next = { ...settings, ...patch };
      setSettings(next);
      try {
        await setDoc(
          doc(db, 'system_state', 'settings'),
          {
            docType: 'settings',
            orgId: 'sindhco',
            ownerUid: firebaseUser.uid,
            aiReadFormulationData: next.aiReadFormulationData,
            idleBatchDays: next.idleBatchDays,
            intermediateIdleDays: next.intermediateIdleDays,
            expiryAlertDays: next.expiryAlertDays,
            inspectionDate: next.inspectionDate,
            goLiveDate: next.goLiveDate,
            trialMode: next.trialMode,
            theme: next.theme,
            ...(next.lastBackupIso ? { lastBackupIso: next.lastBackupIso } : {}),
            ...(next.lastBackupDisplay ? { lastBackupDisplay: next.lastBackupDisplay } : {}),
            ...(next.postNov2026ResetDone !== undefined ? { postNov2026ResetDone: next.postNov2026ResetDone } : {}),
            updatedBy: firebaseUser.email || 'staff',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        await writeAuditLog({
          tableName: 'system_state',
          recordId: 'settings',
          action: 'Update Settings',
          oldValue: JSON.stringify(settings),
          newValue: JSON.stringify(patch),
          reason,
        });
      } catch (err) {
        throw handleFirestoreError(err, OperationType.UPDATE, 'system_state/settings');
      }
    },
    [firebaseUser, settings, writeAuditLog],
  );

  const updateStageConfig = useCallback(
    async (dosageForm: DosageForm, stages: StageConfigItem[]) => {
      if (!firebaseUser) return;
      setStageConfigs((prev) => ({ ...prev, [dosageForm]: stages }));
      try {
        await setDoc(doc(db, 'stage_configs', dosageForm), pickStageConfigPayload(dosageForm, stages, firebaseUser.uid));
        await writeAuditLog({
          tableName: 'stage_configs',
          recordId: dosageForm,
          action: 'Update Stage Fields',
          newValue: `${stages.length} stages configured`,
        });
      } catch (err) {
        throw handleFirestoreError(err, OperationType.WRITE, `stage_configs/${dosageForm}`);
      }
    },
    [firebaseUser, writeAuditLog],
  );

  const createBatch = useCallback(
    async (params: {
      productName: string;
      dosageForm: DosageForm;
      batchSize: number;
      batchUnit: string;
      unitSize?: string;
      unitWeightMg?: number;
      packSize?: number;
      packConfig?: string;
      batchNo: string;
      batchOverrideReason?: string;
      template?: BmrTemplate;
      forceRegisterSeries?: boolean;
    }): Promise<BatchRecord> => {
      if (!firebaseUser) throw new Error('Must be signed in to create a batch.');

      const now = new Date(Date.now() + serverTimeOffsetMs);
      const isTrial = params.forceRegisterSeries ? false : Boolean(settings.trialMode);
      const todayIso = now.toISOString().slice(0, 10);
      const todayDisplay = formatDateDdMmmYyyy(now);

      let bmrNo = '';
      let slotForRegister: NextBmrSlotInfo | null = null;

      if (isTrial) {
        bmrNo = findNextTrialBmrNo(rawBatches);
      } else {
        const slot = findNextRealBmrSlot(bmrRegister, bmrCounter.prefix, bmrCounter.digits);
        slotForRegister = slot;
        bmrNo = slot.bmrNo;
        const counterRef = doc(db, 'system_state', 'bmr_counter');
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(counterRef);
          const current = snap.exists()
            ? Number((snap.data() as { lastNumber?: number }).lastNumber || slot.counterNumber)
            : slot.counterNumber;
          const nextNum = Math.max(current, slot.nextNumber);
          if (snap.exists()) {
            tx.update(counterRef, {
              lastNumber: nextNum,
              updatedBy: firebaseUser.email || 'staff',
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(counterRef, {
              docType: 'counter',
              orgId: 'sindhco',
              ownerUid: firebaseUser.uid,
              prefix: bmrCounter.prefix,
              digits: bmrCounter.digits,
              lastNumber: nextNum,
              updatedBy: firebaseUser.email || 'staff',
              updatedAt: serverTimestamp(),
            });
          }
        });
      }

      const resolvedMg =
        params.unitWeightMg && params.unitWeightMg > 0
          ? params.unitWeightMg
          : params.template?.unitSize && params.template.unitSizeUnit.toLowerCase() === 'mg'
            ? params.template.unitSize
            : parseUnitWeightMg(params.unitSize, params.dosageForm === 'Tablet' ? 1000 : 500);

      const baseBatchId = makeSafeId(`batch_${bmrNo.toLowerCase()}_${isTrial ? Date.now().toString(36) : 'live'}`);
      let batchId = baseBatchId;
      if (!isTrial) {
        try {
          const existingBatchSnap = await getDoc(doc(db, 'batches', baseBatchId));
          if (existingBatchSnap.exists()) {
            batchId = makeSafeId(`batch_${bmrNo.toLowerCase()}_${Date.now().toString(36)}`);
          }
        } catch {
          // keep baseBatchId
        }
      }
      const stageDefs = stageConfigs[params.dosageForm] || DEFAULT_STAGE_CONFIGS[params.dosageForm];
      const totalStages = stageDefs.length;

      const batchRec: BatchRecord = {
        id: batchId,
        bmrNo,
        productName: params.productName,
        dosageForm: params.dosageForm,
        batchSize: params.batchSize,
        batchUnit: params.batchUnit,
        unitSize: params.unitSize || (resolvedMg ? `${resolvedMg} mg` : ''),
        unitWeightMg: resolvedMg,
        packSize: params.packSize ?? 0,
        packConfig: params.packConfig || '',
        batchNo: params.batchNo,
        status: 'Active',
        isTrial,
        currentStageOrder: 1,
        totalStages,
        completedStages: 0,
        progressPercent: 0,
        idleReason: '',
        intermediateLocation: '',
        intermediateQty: 0,
        intermediateUnit: '',
        deleted: false,
        orgId: 'sindhco',
        ownerUid: firebaseUser.uid,
        createdBy: firebaseUser.email || 'staff',
        lastActivityIso: now.toISOString(),
      };

      let regDocExists = Boolean(!isTrial && slotForRegister && liveRegisterMap[bmrNo]);
      if (!isTrial && slotForRegister && !regDocExists) {
        try {
          const regSnap = await getDoc(doc(db, 'bmr_register', bmrNo));
          regDocExists = regSnap.exists();
        } catch {
          // keep false
        }
      }

      const wb = writeBatch(db);
      wb.set(doc(db, 'batches', batchId), pickBatchCreatePayload(batchRec, firebaseUser.uid));

      stageDefs.forEach((stDef) => {
        const stageId = `st_${stDef.order}`;
        const stRec: BatchStageRecord = {
          id: stageId,
          batchId,
          stageOrder: stDef.order,
          stageName: stDef.name,
          stageType: stDef.stageType || inferStageType(stDef.name, params.dosageForm),
          status: stDef.order === 1 ? 'In Progress' : 'Pending',
          lineClearanceDone: '',
          lineClearanceQaBy: '',
          lineClearanceDate: '',
          lineClearanceTime: '',
          stageData: {},
          locked: false,
          completedBy: '',
        };
        wb.set(doc(db, 'batches', batchId, 'stages', stageId), pickStageCreatePayload(stRec, firebaseUser.uid));
      });

      if (!isTrial && slotForRegister) {
        const regRef = doc(db, 'bmr_register', bmrNo);
        if (regDocExists) {
          if (slotForRegister.existingBlankRow && liveRegisterMap[bmrNo] && !liveRegisterMap[bmrNo].deleted) {
            wb.update(regRef, {
              dateDisplay: todayDisplay,
              dateIso: todayIso,
              productName: params.productName.slice(0, 180),
              batchNo: params.batchNo.slice(0, 60),
              batchSize: `${params.batchSize} ${params.batchUnit}`.slice(0, 60),
              status: 'In Process',
              updatedAt: serverTimestamp(),
            });
          } else {
            wb.update(regRef, {
              sr: slotForRegister.nextSr,
              dateDisplay: todayDisplay,
              dateIso: todayIso,
              productName: params.productName.slice(0, 180),
              batchNo: params.batchNo.slice(0, 60),
              batchSize: `${params.batchSize} ${params.batchUnit}`.slice(0, 60),
              status: 'In Process',
              specialPrice: '',
              approvedBy: '',
              approvedDate: '',
              voidReason: '',
              locked: false,
              deleted: false,
              updatedAt: serverTimestamp(),
            });
          }
        } else {
          const regEntry: BmrRegisterEntry = {
            sr: slotForRegister.nextSr,
            dateDisplay: todayDisplay,
            dateIso: todayIso,
            bmrNo,
            productName: params.productName,
            batchNo: params.batchNo,
            batchSize: `${params.batchSize} ${params.batchUnit}`,
            status: 'In Process',
            specialPrice: '',
            locked: false,
          };
          wb.set(regRef, pickRegisterCreatePayload(regEntry, firebaseUser.uid));
        }
      }

      await wb.commit();

      await writeAuditLog({
        tableName: 'batches',
        recordId: batchId,
        action: isTrial ? 'Create TRIAL Virtual BMR' : 'Create Virtual BMR Batch',
        newValue: `${bmrNo} | ${params.productName} | ${params.batchNo}`,
        reason: params.batchOverrideReason || (isTrial ? 'Trial Mode batch' : 'Sequential register issuance'),
      });

      return batchRec;
    },
    [
      firebaseUser,
      serverTimeOffsetMs,
      settings.trialMode,
      rawBatches,
      bmrRegister,
      bmrCounter,
      stageConfigs,
      liveRegisterMap,
      writeAuditLog,
    ],
  );

  const fetchBatchDetails = useCallback(
    async (batchId: string) => {
      const stagesQ = scopedSubQuery(batchId, 'stages');
      const corrQ = scopedSubQuery(batchId, 'corrections');
      const histQ = scopedSubQuery(batchId, 'status_history');
      const packQ = scopedSubQuery(batchId, 'packing_runs');
      const stockQ = scopedSubQuery(batchId, 'stock_entries');
      if (!stagesQ || !corrQ || !histQ || !packQ || !stockQ) {
        return { stages: [], corrections: [], statusHistory: [], packingRuns: [], stockEntries: [] };
      }

      const [stagesSnap, corrSnap, histSnap, packSnap, stockSnap] = await Promise.all([
        getDocs(stagesQ),
        getDocs(corrQ),
        getDocs(histQ),
        getDocs(packQ),
        getDocs(stockQ),
      ]);

      const stages = stagesSnap.docs
        .map((d) => d.data() as BatchStageRecord)
        .sort((a, b) => a.stageOrder - b.stageOrder);
      const corrections = corrSnap.docs.map((d) => d.data() as StageCorrection);
      const statusHistory = histSnap.docs.map((d) => d.data() as BatchStatusHistory);
      const packingRuns = packSnap.docs.map((d) => d.data() as PackingRun);
      const stockEntries = stockSnap.docs
        .map((d) => d.data() as StockLedgerEntry)
        .sort((a, b) => b.id.localeCompare(a.id));

      return { stages, corrections, statusHistory, packingRuns, stockEntries };
    },
    [scopedSubQuery],
  );

  const finalizePostStageCompletion = useCallback(
    async (
      batch: BatchRecord,
      allStages: BatchStageRecord[],
      completedCount: number,
      progressPercent: number,
      nextStage: BatchStageRecord | undefined,
      overrideSummary?: BatchStockSummary,
      overrideUnitMg?: number,
    ) => {
      if (!firebaseUser) return;
      const allDone = completedCount >= batch.totalStages;
      let nextStatus: BatchStatus = batch.status;
      let nextStockSummary = overrideSummary ?? batch.stockSummary;
      const unitMg = overrideUnitMg || batch.unitWeightMg || (batch.dosageForm === 'Tablet' ? 1000 : 500);

      if (allDone) {
        if (supportsStockTracking(batch.dosageForm)) {
          if (batch.dosageForm === 'Tablet' && !nextStockSummary) {
            const coatingStage = allStages.find(
              (s) => (s.stageType || inferStageType(s.stageName, batch.dosageForm)) === 'coating' && s.status === 'Completed',
            );
            const compressionStage = allStages.find(
              (s) => (s.stageType || inferStageType(s.stageName, batch.dosageForm)) === 'compression' && s.status === 'Completed',
            );
            const looseCount = Number(
              coatingStage?.stageData?.coatedTablets ?? compressionStage?.stageData?.tabletsProduced ?? 0,
            );
            const effMg = Number(
              coatingStage?.stageData?.effectiveTabletWeightMg ?? compressionStage?.stageData?.tabletWeightMg ?? unitMg,
            );
            if (looseCount > 0) {
              const moved = applyStockLedgerMovement(
                undefined,
                {
                  batchId: batch.id,
                  entryType: 'initial_loose',
                  date: formatDateDdMmmYyyy(new Date(Date.now() + serverTimeOffsetMs)),
                  userEmail: firebaseUser.email || 'staff',
                  userName: profile?.name || firebaseUser.email || 'Operator',
                  quantity: looseCount,
                  orderNote: 'Released from manufacturing stage',
                },
                batch.dosageForm,
                effMg,
              );
              nextStockSummary = moved.nextSummary;
              await setDoc(
                doc(db, 'batches', batch.id, 'stock_entries', moved.entry.id),
                pickStockEntryPayload(moved.entry, firebaseUser.uid),
              );
            } else {
              nextStockSummary = createEmptyStockSummary();
            }
          }
          nextStatus = nextStockSummary && !isStockZero(nextStockSummary) ? 'Manufactured' : 'Completed';
        } else {
          nextStatus = 'Completed';
        }
      }

      await updateDoc(doc(db, 'batches', batch.id), {
        completedStages: completedCount,
        progressPercent,
        currentStageOrder: nextStage ? nextStage.stageOrder : batch.totalStages,
        status: nextStatus,
        ...(overrideUnitMg ? { unitWeightMg: overrideUnitMg } : {}),
        ...(nextStockSummary ? { stockSummary: nextStockSummary } : {}),
        idleReason: '',
        updatedAt: serverTimestamp(),
        lastActivityAt: serverTimestamp(),
      });
    },
    [firebaseUser, profile, serverTimeOffsetMs],
  );

  const saveBatchStage = useCallback(
    async (params: {
      batch: BatchRecord;
      stage: BatchStageRecord;
      completeStage: boolean;
      dispensingRows?: DispensingMaterialRow[];
    }) => {
      if (!firebaseUser) return;
      const { batch, stage, completeStage, dispensingRows } = params;
      const stageRef = doc(db, 'batches', batch.id, 'stages', stage.id);

      const now = new Date(Date.now() + serverTimeOffsetMs);
      const serverCompletedIso = now.toISOString();
      const serverCompletedDisplay = `${formatDateDdMmmYyyy(now)} ${formatTime24(now)}`;

      const stagesQ = scopedSubQuery(batch.id, 'stages');
      const stagesSnap = stagesQ ? await getDocs(stagesQ) : null;
      const existingStages = stagesSnap
        ? stagesSnap.docs.map((d) => d.data() as BatchStageRecord).sort((a, b) => a.stageOrder - b.stageOrder)
        : [];

      const sType = stage.stageType || inferStageType(stage.stageName, batch.dosageForm);
      const rawData = {
        ...stage.stageData,
        ...(dispensingRows ? { dispensingRows } : {}),
      } as Record<string, unknown>;

      let computedStockSummary: BatchStockSummary | undefined;
      let computedUnitWeightMg: number | undefined;

      if (sType === 'mixing') {
        const outVal = Number(rawData.weightAfterMixing ?? rawData.volumeAfterMixing ?? 0);
        if (outVal > 0) {
          const mix = calcMixingMetrics(batch.batchSize, outVal);
          rawData.outputQty = mix.outputQty;
          rawData.lossQty = mix.lossQty;
          rawData.lossPct = mix.lossPct;
          rawData.yieldPct = mix.yieldPct;

          if (completeStage && batch.dosageForm === 'Capsule' && !batch.stockSummary) {
            const fillMg = batch.unitWeightMg || parseUnitWeightMg(batch.unitSize, 500);
            const moved = applyStockLedgerMovement(
              undefined,
              {
                batchId: batch.id,
                entryType: 'initial_bulk',
                date: formatDateDdMmmYyyy(now),
                userEmail: firebaseUser.email || 'staff',
                userName: profile?.name || firebaseUser.email || 'Operator',
                quantity: outVal,
                orderNote: 'Bulk powder after Mixing',
              },
              'Capsule',
              fillMg,
            );
            computedStockSummary = moved.nextSummary;
            await setDoc(
              doc(db, 'batches', batch.id, 'stock_entries', moved.entry.id),
              pickStockEntryPayload(moved.entry, firebaseUser.uid),
            );
          }
        }
      } else if (sType === 'compression') {
        const mixingStage = existingStages.find((s) => (s.stageType || inferStageType(s.stageName, batch.dosageForm)) === 'mixing');
        const weightBeforeKg = Number(mixingStage?.stageData?.weightAfterMixing ?? batch.batchSize) || batch.batchSize;
        const tabletWeightMg = Number(rawData.tabletWeightMg || batch.unitWeightMg || parseUnitWeightMg(batch.unitSize, 1000));
        const compressedWeightKg = Number(rawData.compressedWeightKg || 0);
        if (compressedWeightKg > 0 && tabletWeightMg > 0) {
          const comp = calcCompressionMetrics({
            batchSizeKg: batch.batchSize,
            weightBeforeKg,
            tabletWeightMg,
            compressedWeightKg,
          });
          rawData.weightBeforeKg = weightBeforeKg;
          rawData.tabletWeightMg = tabletWeightMg;
          rawData.tabletsProduced = comp.tabletsProduced;
          rawData.stageYieldPct = comp.stageYieldPct;
          rawData.lossKg = comp.lossKg;
          rawData.lossPct = comp.lossPct;
          rawData.wastageTablets = comp.wastageTablets;
          rawData.overallYieldPct = comp.overallYieldPct;
          computedUnitWeightMg = tabletWeightMg;
        }
      } else if (sType === 'coating') {
        const compStage = existingStages.find((s) => (s.stageType || inferStageType(s.stageName, batch.dosageForm)) === 'compression');
        const compressionWeightKg = Number(compStage?.stageData?.compressedWeightKg ?? batch.batchSize) || batch.batchSize;
        const compressionTabletWeightMg = Number(
          compStage?.stageData?.tabletWeightMg ?? batch.unitWeightMg ?? parseUnitWeightMg(batch.unitSize, 1000),
        );
        const coatedWeightKg = Number(rawData.coatedWeightKg || 0);
        if (coatedWeightKg > 0) {
          const coat = calcCoatingMetrics({
            batchSizeKg: batch.batchSize,
            compressionWeightKg,
            compressionTabletWeightMg,
            coatedWeightKg,
            coatedTabletWeightMg: Number(rawData.coatedTabletWeightMg || 0) || undefined,
            coatedTabletCount: Number(rawData.coatedTabletCount || 0) || undefined,
          });
          rawData.compressionWeightKg = compressionWeightKg;
          rawData.coatingYieldPct = coat.coatingYieldPct;
          rawData.lossKg = coat.lossKg;
          rawData.lossPct = coat.lossPct;
          rawData.overallYieldPct = coat.overallYieldPct;
          rawData.coatedTablets = coat.coatedTablets;
          rawData.effectiveTabletWeightMg = coat.effectiveTabletWeightMg;
          computedUnitWeightMg = coat.effectiveTabletWeightMg;
        }
      }

      const newStageStatus = completeStage ? 'Completed' : 'In Progress';
      await updateDoc(stageRef, {
        status: newStageStatus,
        stageType: sType,
        stageData: rawData,
        locked: completeStage,
        completedBy: completeStage ? profile?.name || firebaseUser.email || 'Operator' : stage.completedBy || '',
        ...(completeStage ? { completedAtIso: serverCompletedIso, completedAtDisplay: serverCompletedDisplay } : {}),
        updatedAt: serverTimestamp(),
      });

      if (completeStage && dispensingRows && dispensingRows.length > 0) {
        for (const row of dispensingRows) {
          if (!row.lotId || row.issuedQty <= 0) continue;
          const lot = materialLots.find((l) => l.id === row.lotId);
          if (!lot) continue;
          const nextBalance = Math.max(0, Number((lot.qtyBalance - row.issuedQty).toFixed(3)));
          const lotRef = doc(db, 'material_lots', lot.id);
          const updatedLot: MaterialLot = { ...lot, qtyBalance: nextBalance };
          if (liveLotsMap[lot.id]) {
            await updateDoc(lotRef, { qtyBalance: nextBalance, updatedAt: serverTimestamp() });
          } else {
            await setDoc(lotRef, pickMaterialLotCreatePayload(updatedLot, firebaseUser.uid));
          }
          const txId = makeSafeId(`tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
          const txItem: MaterialTransaction = {
            id: txId,
            lotId: lot.id,
            grn: lot.grn,
            qcNo: lot.qcNo || 'QC-PASS',
            materialName: lot.materialName,
            batchId: batch.id,
            bmrNo: batch.bmrNo,
            batchNo: batch.batchNo,
            productName: batch.productName,
            quantity: row.issuedQty,
            unit: row.unit,
            txType: 'Issue',
            userEmail: firebaseUser.email || 'staff',
          };
          await setDoc(doc(db, 'material_transactions', txId), pickMaterialTxCreatePayload(txItem, firebaseUser.uid));
        }
      }

      const refreshedStages = existingStages.map((s) =>
        s.id === stage.id
          ? {
              ...s,
              status: newStageStatus as BatchStageRecord['status'],
              stageType: sType,
              stageData: rawData,
              locked: completeStage,
            }
          : s,
      );
      const completedCount = refreshedStages.filter((s) => s.status === 'Completed' || s.status === 'Not Required').length;
      const progressPercent = Math.min(100, Math.round((completedCount / Math.max(1, batch.totalStages)) * 100));
      const nextStage = refreshedStages.find((s) => s.stageOrder > stage.stageOrder && s.status === 'Pending');

      if (completeStage && nextStage) {
        await updateDoc(doc(db, 'batches', batch.id, 'stages', nextStage.id), {
          status: 'In Progress',
          updatedAt: serverTimestamp(),
        });
      }

      await finalizePostStageCompletion(
        batch,
        refreshedStages,
        completedCount,
        progressPercent,
        nextStage,
        computedStockSummary,
        computedUnitWeightMg,
      );

      await writeAuditLog({
        tableName: 'batch_stages',
        recordId: `${batch.bmrNo}:${stage.stageName}`,
        action: completeStage ? 'Complete & Lock Stage' : 'Save Stage Progress',
        newValue: completeStage ? `Completed (${progressPercent}%) at ${serverCompletedDisplay}` : 'Saved In Progress',
      });
    },
    [
      firebaseUser,
      profile,
      serverTimeOffsetMs,
      materialLots,
      liveLotsMap,
      scopedSubQuery,
      finalizePostStageCompletion,
      writeAuditLog,
    ],
  );

  const markStageNotRequired = useCallback(
    async (batch: BatchRecord, stage: BatchStageRecord, reason: string) => {
      if (!firebaseUser) return;
      const now = new Date(Date.now() + serverTimeOffsetMs);
      const completedAtIso = now.toISOString();
      const completedAtDisplay = `${formatDateDdMmmYyyy(now)} ${formatTime24(now)}`;

      await updateDoc(doc(db, 'batches', batch.id, 'stages', stage.id), {
        status: 'Not Required',
        locked: true,
        completedBy: `${profile?.name || firebaseUser.email} (Not required${reason ? `: ${reason}` : ''})`.slice(0, 160),
        completedAtIso,
        completedAtDisplay,
        updatedAt: serverTimestamp(),
      });

      const stagesQ = scopedSubQuery(batch.id, 'stages');
      const stagesSnap = stagesQ ? await getDocs(stagesQ) : null;
      const allStages = stagesSnap
        ? stagesSnap.docs.map((d) => d.data() as BatchStageRecord).sort((a, b) => a.stageOrder - b.stageOrder)
        : [];
      const completedCount = allStages.filter((s) => s.status === 'Completed' || s.status === 'Not Required').length;
      const progressPercent = Math.min(100, Math.round((completedCount / Math.max(1, batch.totalStages)) * 100));
      const nextStage = allStages.find((s) => s.stageOrder > stage.stageOrder && s.status === 'Pending');
      if (nextStage) {
        await updateDoc(doc(db, 'batches', batch.id, 'stages', nextStage.id), {
          status: 'In Progress',
          updatedAt: serverTimestamp(),
        });
      }

      await finalizePostStageCompletion(batch, allStages, completedCount, progressPercent, nextStage);

      await writeAuditLog({
        tableName: 'batch_stages',
        recordId: `${batch.bmrNo}:${stage.stageName}`,
        action: 'Mark Stage Not Required',
        newValue: 'Not Required',
        reason,
      });
    },
    [firebaseUser, profile, serverTimeOffsetMs, scopedSubQuery, finalizePostStageCompletion, writeAuditLog],
  );

  const recordCapsuleFillRun = useCallback(
    async (params: {
      batch: BatchRecord;
      stage: BatchStageRecord;
      powderUsedKg?: number;
      capsulesFilled?: number;
      capsuleFillWeightMg: number;
      note?: string;
    }) => {
      if (!firebaseUser) throw new Error('Must be signed in.');
      const { batch, stage, powderUsedKg, capsulesFilled, capsuleFillWeightMg, note } = params;
      const calc = calcCapsuleFillRun({ capsuleFillWeightMg, powderUsedKg, capsulesFilled });
      if (calc.powderUsedKg <= 0 || calc.capsulesFilled <= 0) {
        throw new Error('Enter either Powder used (kg) or Capsules filled.');
      }

      const now = new Date(Date.now() + serverTimeOffsetMs);
      const todayDisplay = formatDateDdMmmYyyy(now);
      const userEmail = firebaseUser.email || 'staff';
      const userName = profile?.name || userEmail;

      let baseSummary = batch.stockSummary;
      if (!baseSummary) {
        const stagesQ = scopedSubQuery(batch.id, 'stages');
        const stagesSnap = stagesQ ? await getDocs(stagesQ) : null;
        const mixStage = stagesSnap?.docs
          .map((d) => d.data() as BatchStageRecord)
          .find((s) => (s.stageType || inferStageType(s.stageName, 'Capsule')) === 'mixing');
        const initialBulkKg = Number(mixStage?.stageData?.weightAfterMixing ?? batch.batchSize) || batch.batchSize;
        const initMove = applyStockLedgerMovement(
          undefined,
          {
            batchId: batch.id,
            entryType: 'initial_bulk',
            date: todayDisplay,
            userEmail,
            userName,
            quantity: initialBulkKg,
            orderNote: 'Bulk powder from Mixing',
          },
          'Capsule',
          calc.fillWeightMg,
        );
        baseSummary = initMove.nextSummary;
        await setDoc(
          doc(db, 'batches', batch.id, 'stock_entries', initMove.entry.id),
          pickStockEntryPayload(initMove.entry, firebaseUser.uid),
        );
      }

      const moved = applyStockLedgerMovement(
        baseSummary,
        {
          batchId: batch.id,
          entryType: 'capsule_fill_run',
          date: todayDisplay,
          userEmail,
          userName,
          quantity: calc.capsulesFilled,
          bulkKgOverride: calc.powderUsedKg,
          orderNote: note ? `Filling Run: ${note}` : 'Capsule Filling Run',
        },
        'Capsule',
        calc.fillWeightMg,
      );

      await setDoc(
        doc(db, 'batches', batch.id, 'stock_entries', moved.entry.id),
        pickStockEntryPayload(moved.entry, firebaseUser.uid),
      );

      const existingRuns = Array.isArray(stage.stageData?.fillRuns)
        ? (stage.stageData.fillRuns as CapsuleFillRun[])
        : [];
      const newRun: CapsuleFillRun = {
        id: makeSafeId(`crun_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`),
        runNumber: existingRuns.length + 1,
        powderUsedKg: calc.powderUsedKg,
        capsulesFilled: calc.capsulesFilled,
        fillWeightMg: calc.fillWeightMg,
        note: (note || '').trim(),
        recordedBy: userName,
        recordedAtIso: now.toISOString(),
        recordedAtDisplay: `${todayDisplay} ${formatTime24(now)}`,
      };
      const updatedRuns = [...existingRuns, newRun];
      const totalPowderUsedKg = Number(updatedRuns.reduce((s, r) => s + r.powderUsedKg, 0).toFixed(4));
      const totalCapsulesFilled = updatedRuns.reduce((s, r) => s + r.capsulesFilled, 0);

      await updateDoc(doc(db, 'batches', batch.id, 'stages', stage.id), {
        status: 'In Progress',
        stageData: {
          ...stage.stageData,
          capsuleFillWeightMg: calc.fillWeightMg,
          fillRuns: updatedRuns,
          totalPowderUsedKg,
          totalCapsulesFilled,
        },
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'batches', batch.id), {
        unitWeightMg: calc.fillWeightMg,
        stockSummary: moved.nextSummary,
        updatedAt: serverTimestamp(),
        lastActivityAt: serverTimestamp(),
      });

      await writeAuditLog({
        tableName: 'stock_entries',
        recordId: `${batch.bmrNo}:FillRun#${newRun.runNumber}`,
        action: 'Record Capsule Filling Run',
        newValue: `${calc.powderUsedKg} kg -> ${calc.capsulesFilled.toLocaleString()} capsules (${calc.fillWeightMg} mg)`,
      });

      return { run: newRun, nextSummary: moved.nextSummary };
    },
    [firebaseUser, profile, serverTimeOffsetMs, scopedSubQuery, writeAuditLog],
  );

  const addStockEntry = useCallback(
    async (
      batch: BatchRecord,
      input: Omit<StockMovementInput, 'batchId' | 'userEmail' | 'userName'>,
    ): Promise<BatchStockSummary> => {
      if (!firebaseUser) throw new Error('Must be signed in.');
      const unitMg = batch.unitWeightMg || parseUnitWeightMg(batch.unitSize, batch.dosageForm === 'Tablet' ? 1000 : 500);
      const { nextSummary, entry } = applyStockLedgerMovement(
        batch.stockSummary,
        {
          ...input,
          batchId: batch.id,
          userEmail: firebaseUser.email || 'staff',
          userName: profile?.name || firebaseUser.email || 'Operator',
        },
        batch.dosageForm,
        unitMg,
      );

      await setDoc(
        doc(db, 'batches', batch.id, 'stock_entries', entry.id),
        pickStockEntryPayload(entry, firebaseUser.uid),
      );

      const allZero = isStockZero(nextSummary);
      const nextStatus: BatchStatus =
        allZero && batch.completedStages >= batch.totalStages ? 'Completed' : batch.status === 'Completed' && !allZero ? 'Manufactured' : batch.status;

      await updateDoc(doc(db, 'batches', batch.id), {
        stockSummary: nextSummary,
        status: nextStatus,
        updatedAt: serverTimestamp(),
        lastActivityAt: serverTimestamp(),
      });

      await writeAuditLog({
        tableName: 'stock_entries',
        recordId: `${batch.bmrNo}:${entry.entryType}`,
        action: 'Stock Ledger Entry',
        newValue: `${entry.entryType} qty ${entry.quantity} (${entry.specKey || 'units'})`,
        reason: entry.reason || entry.orderNote || '',
      });

      return nextSummary;
    },
    [firebaseUser, profile, writeAuditLog],
  );

  const reverseStockEntry = useCallback(
    async (batch: BatchRecord, originalEntry: StockLedgerEntry, reason: string, date?: string): Promise<BatchStockSummary> => {
      if (!firebaseUser) throw new Error('Must be signed in.');
      const unitMg = batch.unitWeightMg || parseUnitWeightMg(batch.unitSize, batch.dosageForm === 'Tablet' ? 1000 : 500);
      const { nextSummary, entry } = reverseStockLedgerEntry(
        batch.stockSummary,
        originalEntry,
        {
          date,
          userEmail: firebaseUser.email || 'staff',
          userName: profile?.name || firebaseUser.email || 'Operator',
          reason,
        },
        batch.dosageForm,
        unitMg,
      );

      await setDoc(
        doc(db, 'batches', batch.id, 'stock_entries', entry.id),
        pickStockEntryPayload(entry, firebaseUser.uid),
      );

      const allZero = isStockZero(nextSummary);
      const nextStatus: BatchStatus = allZero ? 'Completed' : batch.status === 'Completed' ? 'Manufactured' : batch.status;

      await updateDoc(doc(db, 'batches', batch.id), {
        stockSummary: nextSummary,
        status: nextStatus,
        updatedAt: serverTimestamp(),
        lastActivityAt: serverTimestamp(),
      });

      await writeAuditLog({
        tableName: 'stock_entries',
        recordId: `${batch.bmrNo}:Reversal:${originalEntry.id}`,
        action: 'Reverse Stock Ledger Entry',
        newValue: `Reversed ${originalEntry.entryType}`,
        reason,
      });

      return nextSummary;
    },
    [firebaseUser, profile, writeAuditLog],
  );

  const closeBatchManually = useCallback(
    async (batch: BatchRecord, reason: string) => {
      if (!firebaseUser) return;
      if (!reason.trim()) throw new Error('Closing reason is mandatory.');
      const closedSummary: BatchStockSummary = {
        ...(batch.stockSummary || createEmptyStockSummary()),
        closedManually: true,
        closedReason: reason.trim(),
      };
      const histId = makeSafeId(`hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      await setDoc(doc(db, 'batches', batch.id, 'status_history', histId), {
        id: histId,
        batchId: batch.id,
        fromStatus: batch.status,
        toStatus: 'Completed',
        reason: `Manual Admin Close: ${reason.trim()}`,
        userEmail: firebaseUser.email || 'admin',
        orgId: 'sindhco',
        ownerUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'batches', batch.id), {
        status: 'Completed',
        stockSummary: closedSummary,
        updatedAt: serverTimestamp(),
        lastActivityAt: serverTimestamp(),
      });
      await writeAuditLog({
        tableName: 'batches',
        recordId: batch.bmrNo,
        action: 'Admin Manual Close Batch',
        oldValue: batch.status,
        newValue: 'Completed',
        reason: reason.trim(),
      });
    },
    [firebaseUser, writeAuditLog],
  );

  const deleteAllTrialData = useCallback(async (): Promise<number> => {
    if (!firebaseUser) return 0;
    const trialBatches = rawBatches.filter((b) => b.isTrial);
    const subCols = ['stages', 'corrections', 'status_history', 'packing_runs', 'stock_entries'] as const;

    for (const tb of trialBatches) {
      // Delete subcollections BEFORE parent batch doc (rules check parent getBatch(batchId).data.isTrial)
      for (const sc of subCols) {
        const subQ = scopedSubQuery(tb.id, sc);
        if (!subQ) continue;
        const snap = await getDocs(subQ);
        if (!snap.empty) {
          const wbSub = writeBatch(db);
          snap.docs.forEach((d) => wbSub.delete(d.ref));
          await wbSub.commit();
        }
      }
      await deleteDoc(doc(db, 'batches', tb.id));
    }

    await writeAuditLog({
      tableName: 'batches',
      recordId: 'TRIAL_CLEANUP',
      action: 'Delete All Trial Data',
      newValue: `${trialBatches.length} trial batch(es) removed`,
    });

    return trialBatches.length;
  }, [firebaseUser, rawBatches, scopedSubQuery, writeAuditLog]);

  const importBmrLogRows = useCallback(
    async (rows: Array<Partial<BmrRegisterEntry> & { bmrNo: string }>) => {
      if (!firebaseUser) throw new Error('Must be signed in.');
      const existingSet = new Set<string>();
      for (const r of bmrRegisterSeed.rows) {
        existingSet.add(r.bmrNo.trim().toUpperCase());
      }
      for (const [key, r] of Object.entries(liveRegisterMap)) {
        existingSet.add(key.trim().toUpperCase());
        if (r.bmrNo) existingSet.add(r.bmrNo.trim().toUpperCase());
      }
      let maxSr = bmrRegister.reduce((acc, r) => (r.sr > acc ? r.sr : acc), 0);

      const sanitizeBmrId = (raw: string): string => {
        const upper = (raw || '').trim().toUpperCase();
        if (!upper) return '';
        let formatted = upper.replace(/^BMR[\s.:/\\_-]+/, 'BMR-');
        if (!formatted.startsWith('BMR-')) {
          formatted = `BMR-${formatted}`;
        }
        const safe = formatted.replace(/[^A-Z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
        if (!safe || safe === 'BMR' || safe.length > 120) return '';
        return safe;
      };

      const toAdd: BmrRegisterEntry[] = [];
      let skippedCount = 0;

      for (const r of rows) {
        const cleanBmr = sanitizeBmrId(r.bmrNo || '');
        if (!cleanBmr) {
          skippedCount += 1;
          continue;
        }
        if (existingSet.has(cleanBmr)) {
          skippedCount += 1;
          continue;
        }
        existingSet.add(cleanBmr);
        maxSr += 1;
        const parsedSr = Number(r.sr);
        toAdd.push({
          sr: Number.isFinite(parsedSr) && parsedSr >= 1 ? Math.floor(parsedSr) : maxSr,
          dateDisplay: (r.dateDisplay || '').trim(),
          dateIso: (r.dateIso || '').trim(),
          bmrNo: cleanBmr,
          productName: (r.productName || '').trim(),
          batchNo: (r.batchNo || '').trim(),
          batchSize: (r.batchSize || '').trim(),
          status: (r.status || '').trim(),
          specialPrice: (r.specialPrice || '').trim(),
          locked: false,
        });
      }

      // Commit in chunks of 300 with timeout protection
      try {
        for (let i = 0; i < toAdd.length; i += 300) {
          const chunk = toAdd.slice(i, i + 300);
          const wb = writeBatch(db);
          for (const entry of chunk) {
            wb.set(doc(db, 'bmr_register', entry.bmrNo), pickRegisterCreatePayload(entry, firebaseUser.uid));
          }
          await Promise.race([
            wb.commit(),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('BMR import save timed out. Please check your connection and try again.')), 30000),
            ),
          ]);
        }
      } catch (err) {
        throw handleFirestoreError(err, OperationType.WRITE, 'bmr_register');
      }

      const merged = [...bmrRegister, ...toAdd];
      const newCounter = Math.max(bmrCounter.lastNumber, findLastDatedBmrNumber(merged, bmrCounter.lastNumber));
      const canUpdateCounter = isOwner || profile?.role === 'Administrator' || profile?.role === 'Production';
      if (newCounter > bmrCounter.lastNumber && canUpdateCounter) {
        try {
          const counterRef = doc(db, 'system_state', 'bmr_counter');
          const counterSnap = await getDoc(counterRef);
          if (counterSnap.exists()) {
            await updateDoc(counterRef, {
              lastNumber: newCounter,
              updatedBy: firebaseUser.email || 'staff',
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(counterRef, {
              docType: 'counter',
              orgId: 'sindhco',
              ownerUid: firebaseUser.uid,
              prefix: bmrRegisterSeed.prefix,
              digits: bmrRegisterSeed.digits,
              lastNumber: newCounter,
              updatedBy: firebaseUser.email || 'staff',
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          console.warn('BMR counter update notice:', err);
        }
      }

      await writeAuditLog({
        tableName: 'bmr_register',
        recordId: 'IMPORT_BMR_LOG',
        action: 'Update BMR Log',
        newValue: `Added ${toAdd.length}, skipped ${skippedCount}, counter ${newCounter}`,
      });

      return { addedCount: toAdd.length, skippedCount, newCounter };
    },
    [firebaseUser, isOwner, profile?.role, bmrRegister, liveRegisterMap, bmrCounter.lastNumber, writeAuditLog],
  );

  const correctLockedStageField = useCallback(
    async (params: {
      batch: BatchRecord;
      stage: BatchStageRecord;
      fieldKey: string;
      fieldLabel: string;
      oldValue: string;
      newValue: string;
      reason: string;
    }) => {
      if (!firebaseUser) return;
      const corrId = makeSafeId(`corr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      await setDoc(doc(db, 'batches', params.batch.id, 'corrections', corrId), {
        id: corrId,
        batchId: params.batch.id,
        stageId: params.stage.id,
        stageName: params.stage.stageName,
        field: params.fieldLabel,
        oldValue: params.oldValue || '—',
        newValue: params.newValue,
        reason: params.reason,
        userEmail: firebaseUser.email || 'staff',
        orgId: 'sindhco',
        ownerUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
      await writeAuditLog({
        tableName: 'stage_corrections',
        recordId: `${params.batch.bmrNo}:${params.stage.stageName}:${params.fieldLabel}`,
        action: 'GMP Stage Correction',
        oldValue: params.oldValue,
        newValue: params.newValue,
        reason: params.reason,
      });
    },
    [firebaseUser, writeAuditLog],
  );

  const changeBatchStatus = useCallback(
    async (
      batch: BatchRecord,
      toStatus: BatchStatus,
      reason: string,
      extra?: { intermediateLocation?: string; intermediateQty?: number; intermediateUnit?: string },
    ) => {
      if (!firebaseUser) return;
      const histId = makeSafeId(`hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      await setDoc(doc(db, 'batches', batch.id, 'status_history', histId), {
        id: histId,
        batchId: batch.id,
        fromStatus: batch.status,
        toStatus,
        reason,
        userEmail: firebaseUser.email || 'staff',
        orgId: 'sindhco',
        ownerUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'batches', batch.id), {
        status: toStatus,
        ...(extra?.intermediateLocation !== undefined ? { intermediateLocation: extra.intermediateLocation } : {}),
        ...(extra?.intermediateQty !== undefined ? { intermediateQty: extra.intermediateQty } : {}),
        ...(extra?.intermediateUnit !== undefined ? { intermediateUnit: extra.intermediateUnit } : {}),
        updatedAt: serverTimestamp(),
        lastActivityAt: serverTimestamp(),
      });

      await writeAuditLog({
        tableName: 'batches',
        recordId: batch.bmrNo,
        action: 'Batch Status Change',
        oldValue: batch.status,
        newValue: toStatus,
        reason,
      });
    },
    [firebaseUser, writeAuditLog],
  );

  const recordBatchIdleReason = useCallback(
    async (batch: BatchRecord, reason: string) => {
      if (!firebaseUser) return;
      await updateDoc(doc(db, 'batches', batch.id), {
        idleReason: reason.slice(0, 500),
        updatedAt: serverTimestamp(),
        lastActivityAt: serverTimestamp(),
      });
      await writeAuditLog({
        tableName: 'batches',
        recordId: batch.bmrNo,
        action: 'Log >2-Day Idle Reason',
        newValue: reason,
      });
    },
    [firebaseUser, writeAuditLog],
  );

  const addPackingRun = useCallback(
    async (batch: BatchRecord, orderRef: string, quantity: number, packConfig: string) => {
      if (!firebaseUser) return;
      const runId = makeSafeId(`pack_${Date.now()}`);
      const runItem: PackingRun = {
        id: runId,
        batchId: batch.id,
        orderRef,
        quantity,
        packConfig,
        date: formatDateDdMmmYyyy(new Date(Date.now() + serverTimeOffsetMs)),
        userEmail: firebaseUser.email || 'staff',
      };
      await setDoc(doc(db, 'batches', batch.id, 'packing_runs', runId), pickPackingRunPayload(runItem, firebaseUser.uid));
      const nextRemaining = Math.max(0, (batch.intermediateQty || 0) - quantity);
      await updateDoc(doc(db, 'batches', batch.id), {
        intermediateQty: nextRemaining,
        updatedAt: serverTimestamp(),
        lastActivityAt: serverTimestamp(),
      });
      await writeAuditLog({
        tableName: 'packing_runs',
        recordId: batch.bmrNo,
        action: 'Record Partial Packing Run',
        newValue: `${quantity} (${orderRef})`,
      });
    },
    [firebaseUser, serverTimeOffsetMs, writeAuditLog],
  );

  const approveBmrRegisterRow = useCallback(
    async (entry: BmrRegisterEntry) => {
      if (!firebaseUser) return;
      const ref = doc(db, 'bmr_register', entry.bmrNo);
      const todayStr = formatDateDdMmmYyyy(new Date(Date.now() + serverTimeOffsetMs));
      const updated: BmrRegisterEntry = {
        ...entry,
        status: 'OK',
        approvedBy: profile?.name || firebaseUser.email || 'QA Officer',
        approvedDate: todayStr,
        locked: true,
      };
      if (liveRegisterMap[entry.bmrNo]) {
        await updateDoc(ref, {
          status: 'OK',
          approvedBy: updated.approvedBy,
          approvedDate: todayStr,
          locked: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, pickRegisterCreatePayload(updated, firebaseUser.uid));
      }
      await writeAuditLog({
        tableName: 'bmr_register',
        recordId: entry.bmrNo,
        action: 'Approve BMR Register (OK)',
        oldValue: entry.status || 'Blank',
        newValue: 'OK',
      });
    },
    [firebaseUser, profile, liveRegisterMap, serverTimeOffsetMs, writeAuditLog],
  );

  const voidBmrRegisterRow = useCallback(
    async (entry: BmrRegisterEntry, reason: string) => {
      if (!firebaseUser) return;
      const ref = doc(db, 'bmr_register', entry.bmrNo);
      const updated: BmrRegisterEntry = {
        ...entry,
        status: 'Void',
        voidReason: reason,
        locked: true,
      };
      if (liveRegisterMap[entry.bmrNo]) {
        await updateDoc(ref, {
          status: 'Void',
          voidReason: reason,
          locked: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, pickRegisterCreatePayload(updated, firebaseUser.uid));
      }
      await writeAuditLog({
        tableName: 'bmr_register',
        recordId: entry.bmrNo,
        action: 'Void BMR Register Row',
        oldValue: entry.status || 'Blank',
        newValue: 'Void',
        reason,
      });
    },
    [firebaseUser, liveRegisterMap, writeAuditLog],
  );

  const editBmrRegisterRow = useCallback(
    async (
      entry: BmrRegisterEntry,
      updates: {
        dateDisplay: string;
        dateIso: string;
        productName: string;
        batchNo: string;
        batchSize: string;
        status: string;
        specialPrice: string;
      },
      reason?: string,
    ) => {
      if (!firebaseUser) return;
      const ref = doc(db, 'bmr_register', entry.bmrNo);
      const snap = await getDoc(ref);
      const cleanStatus = updates.status.trim();
      const statusUpper = cleanStatus.toUpperCase();
      const nextLocked = statusUpper === 'OK' || statusUpper === 'VOID';

      if (snap.exists()) {
        await updateDoc(ref, {
          dateDisplay: updates.dateDisplay.trim().slice(0, 40),
          dateIso: updates.dateIso.trim().slice(0, 20),
          productName: updates.productName.trim().slice(0, 180),
          batchNo: updates.batchNo.trim().slice(0, 60),
          batchSize: updates.batchSize.trim().slice(0, 60),
          status: cleanStatus.slice(0, 60),
          specialPrice: updates.specialPrice.trim().slice(0, 60),
          locked: nextLocked,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(
          ref,
          pickRegisterCreatePayload(
            {
              ...entry,
              dateDisplay: updates.dateDisplay.trim(),
              dateIso: updates.dateIso.trim(),
              productName: updates.productName.trim(),
              batchNo: updates.batchNo.trim(),
              batchSize: updates.batchSize.trim(),
              status: cleanStatus,
              specialPrice: updates.specialPrice.trim(),
              locked: nextLocked,
              deleted: false,
            },
            firebaseUser.uid,
          ),
        );
      }

      await writeAuditLog({
        tableName: 'bmr_register',
        recordId: entry.bmrNo,
        action: 'Edit BMR Register Row',
        oldValue: `${entry.productName || '—'} | ${entry.batchNo || '—'} | ${entry.status || 'Open'}`,
        newValue: `${updates.productName || '—'} | ${updates.batchNo || '—'} | ${cleanStatus || 'Open'}`,
        reason: reason || 'BMR register correction/update',
      });
    },
    [firebaseUser, writeAuditLog],
  );

  const deleteBmrRegisterRow = useCallback(
    async (entry: BmrRegisterEntry, reason: string) => {
      if (!firebaseUser) return;
      const ref = doc(db, 'bmr_register', entry.bmrNo);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          deleted: true,
          voidReason: reason.trim().slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(
          ref,
          pickRegisterCreatePayload(
            {
              ...entry,
              deleted: true,
              voidReason: reason.trim(),
            },
            firebaseUser.uid,
          ),
        );
      }
      await writeAuditLog({
        tableName: 'bmr_register',
        recordId: entry.bmrNo,
        action: 'Delete BMR Register Row',
        oldValue: `${entry.productName || '—'} | ${entry.batchNo || '—'}`,
        newValue: 'Deleted',
        reason: reason.trim(),
      });
    },
    [firebaseUser, writeAuditLog],
  );

  const saveBmrTemplate = useCallback(
    async (tpl: BmrTemplate) => {
      if (!firebaseUser) return;
      await setDoc(doc(db, 'bmr_templates', tpl.id), pickTemplateCreatePayload(tpl, firebaseUser.uid));
      await writeAuditLog({
        tableName: 'bmr_templates',
        recordId: tpl.id,
        action: 'Save/Confirm BMR Template',
        newValue: `${tpl.productName} (${tpl.batchSize} ${tpl.batchUnit})`,
      });
    },
    [firebaseUser, writeAuditLog],
  );

  const receiveMaterialLot = useCallback(
    async (lotInput: {
      materialName: string;
      category: MaterialLot['category'];
      mfrBatch: string;
      manufacturer: string;
      supplier: string;
      grn: string;
      origin: string;
      qtyReceived: number;
      unit: string;
      receivedDate?: string;
      mfgDisplay: string;
      expDate: string;
    }) => {
      if (!firebaseUser) return;
      const id = makeSafeId(`lot_${lotInput.grn}_${Date.now()}`);
      const nowDate = new Date(Date.now() + serverTimeOffsetMs);
      const fallbackIso = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
      const arrivalIso = parseRawMaterialDateToIso(lotInput.receivedDate) || fallbackIso;
      const newLot: MaterialLot = {
        id,
        rowNo: materialLots.length + 1,
        materialName: lotInput.materialName,
        category: lotInput.category,
        mfrBatch: lotInput.mfrBatch || 'Missing',
        manufacturer: lotInput.manufacturer,
        supplier: lotInput.supplier,
        grn: lotInput.grn,
        origin: lotInput.origin,
        netWeight: `${lotInput.qtyReceived} ${lotInput.unit}`,
        totalArrival: `${lotInput.qtyReceived} ${lotInput.unit}`,
        qtyReceived: lotInput.qtyReceived,
        qtyBalance: lotInput.qtyReceived,
        unit: lotInput.unit,
        receivedDate: arrivalIso,
        receivedDisplay: formatDateDdMmmYyyy(arrivalIso),
        mfgDisplay: lotInput.mfgDisplay,
        expDate: lotInput.expDate,
        expDisplay: formatDateDdMmmYyyy(lotInput.expDate),
        rawDateNote: '',
        qcStatus: 'Quarantine',
        qcNo: '',
        qcDisplay: 'Pending Quarantine QC',
        flags: [],
        stockEnded: false,
      };
      await setDoc(doc(db, 'material_lots', id), pickMaterialLotCreatePayload(newLot, firebaseUser.uid));
      await writeAuditLog({
        tableName: 'material_lots',
        recordId: lotInput.grn,
        action: 'Receive New Material Lot (Quarantine)',
        newValue: `${lotInput.materialName} | Arrival: ${newLot.receivedDisplay} | ${lotInput.qtyReceived} ${lotInput.unit}`,
      });
    },
    [firebaseUser, materialLots.length, serverTimeOffsetMs, writeAuditLog],
  );

  const updateMaterialLot = useCallback(
    async (lot: MaterialLot, updates: Partial<MaterialLot>, reason?: string) => {
      if (!firebaseUser) return;
      const ref = doc(db, 'material_lots', lot.id);
      const arrivalIso =
        updates.receivedDate !== undefined
          ? parseRawMaterialDateToIso(updates.receivedDate)
          : getLotArrivalIso(lot);
      const arrivalDisplay = arrivalIso
        ? formatDateDdMmmYyyy(arrivalIso)
        : updates.receivedDisplay !== undefined
          ? updates.receivedDisplay
          : formatLotArrivalDisplay(lot);

      const expIso = updates.expDate !== undefined ? updates.expDate : lot.expDate;
      const expDisplay =
        updates.expDisplay !== undefined
          ? updates.expDisplay
          : expIso
            ? formatDateDdMmmYyyy(expIso)
            : lot.expDisplay;

      const qcStatus = updates.qcStatus ?? lot.qcStatus;
      const qcNo = updates.qcNo !== undefined ? updates.qcNo : lot.qcNo;
      const qcDisplay =
        updates.qcDisplay !== undefined
          ? updates.qcDisplay
          : `${qcStatus}${qcNo ? ` (${qcNo})` : ''}`;

      const merged: MaterialLot = {
        ...lot,
        ...updates,
        receivedDate: arrivalIso,
        receivedDisplay: arrivalDisplay,
        expDate: expIso || '',
        expDisplay: expDisplay || '',
        qcStatus,
        qcNo: qcNo || '',
        qcDisplay,
      };

      const snap = liveLotsMap[lot.id] ? { exists: () => true } : await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          materialName: merged.materialName.slice(0, 180),
          category: merged.category,
          mfrBatch: (merged.mfrBatch || 'Missing').slice(0, 100),
          manufacturer: (merged.manufacturer || '').slice(0, 180),
          supplier: (merged.supplier || '').slice(0, 180),
          grn: merged.grn.slice(0, 80),
          origin: (merged.origin || '').slice(0, 80),
          qtyReceived: Math.max(0, Number(merged.qtyReceived) || 0),
          qtyBalance: Math.max(0, Number(merged.qtyBalance) || 0),
          unit: (merged.unit || 'kg').slice(0, 30),
          receivedDate: (merged.receivedDate || '').slice(0, 20),
          receivedDisplay: (merged.receivedDisplay || '').slice(0, 40),
          mfgDisplay: (merged.mfgDisplay || '').slice(0, 40),
          expDate: (merged.expDate || '').slice(0, 40),
          expDisplay: (merged.expDisplay || '').slice(0, 40),
          rawDateNote: (merged.rawDateNote || '').slice(0, 200),
          qcStatus: merged.qcStatus,
          qcNo: (merged.qcNo || '').slice(0, 80),
          qcDisplay: (merged.qcDisplay || '').slice(0, 40),
          ...(typeof merged.stockEnded === 'boolean' ? { stockEnded: merged.stockEnded } : {}),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, pickMaterialLotCreatePayload(merged, firebaseUser.uid));
      }

      await writeAuditLog({
        tableName: 'material_lots',
        recordId: merged.grn,
        action: 'Edit / Reset Material Lot',
        oldValue: `${lot.materialName} | Arrival: ${formatLotArrivalDisplay(lot)} | Bal: ${lot.qtyBalance} ${lot.unit} | ${isMaterialLotEnded(lot) ? 'Ended' : 'Available'}`,
        newValue: `${merged.materialName} | Arrival: ${merged.receivedDisplay} | Bal: ${merged.qtyBalance} ${merged.unit} | ${isMaterialLotEnded(merged) ? 'Ended' : 'Available'}`,
        reason: reason || 'Store/QA lot adjustment',
      });
    },
    [firebaseUser, liveLotsMap, writeAuditLog],
  );

  const updateMaterialQcStatus = useCallback(
    async (lot: MaterialLot, qcStatus: MaterialLot['qcStatus'], qcNo: string) => {
      if (!firebaseUser) return;
      const ref = doc(db, 'material_lots', lot.id);
      const qcDisplay = `${qcStatus}${qcNo ? ` (${qcNo})` : ''}`;
      if (liveLotsMap[lot.id]) {
        await updateDoc(ref, {
          qcStatus,
          qcNo,
          qcDisplay,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(
          ref,
          pickMaterialLotCreatePayload({ ...lot, qcStatus, qcNo, qcDisplay }, firebaseUser.uid),
        );
      }
      await writeAuditLog({
        tableName: 'material_lots',
        recordId: lot.grn,
        action: 'Update Material QC Status',
        oldValue: lot.qcStatus,
        newValue: qcDisplay,
      });
    },
    [firebaseUser, liveLotsMap, writeAuditLog],
  );

  const toggleMaterialLotEnded = useCallback(
    async (lot: MaterialLot, ended: boolean) => {
      if (!firebaseUser) return;
      const ref = doc(db, 'material_lots', lot.id);
      const snap = await getDoc(ref);
      const wasEnded = isMaterialLotEnded(lot);
      if (snap.exists()) {
        await updateDoc(ref, {
          stockEnded: ended,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(
          ref,
          pickMaterialLotCreatePayload({ ...lot, stockEnded: ended }, firebaseUser.uid),
        );
      }
      await writeAuditLog({
        tableName: 'material_lots',
        recordId: lot.grn,
        action: ended ? 'Mark Material Lot Ended' : 'Reset / Reopen Material Lot',
        oldValue: wasEnded ? 'Ended' : 'Available',
        newValue: ended ? 'Ended' : 'Available',
      });
    },
    [firebaseUser, writeAuditLog],
  );

  const addRegTask = useCallback(
    async (task: Omit<RegTask, 'id' | 'deleted'>) => {
      if (!firebaseUser) return;
      const id = makeSafeId(`reg_${Date.now()}`);
      await setDoc(doc(db, 'reg_tasks', id), pickRegTaskCreatePayload({ ...task, id, deleted: false }, firebaseUser.uid));
      await writeAuditLog({ tableName: 'reg_tasks', recordId: id, action: 'Create Regulatory Task', newValue: task.title });
    },
    [firebaseUser, writeAuditLog],
  );

  const updateRegTask = useCallback(
    async (task: RegTask, patch: Partial<RegTask>) => {
      if (!firebaseUser) return;
      await updateDoc(doc(db, 'reg_tasks', task.id), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        tableName: 'reg_tasks',
        recordId: task.id,
        action: 'Update Regulatory Task',
        newValue: JSON.stringify(patch),
      });
    },
    [firebaseUser, writeAuditLog],
  );

  const addRndTask = useCallback(
    async (task: Omit<RndTask, 'id' | 'deleted'>): Promise<RndTask> => {
      if (!firebaseUser) throw new Error('Must be signed in.');
      const id = makeSafeId(`rnd_${Date.now()}`);
      const fullTask: RndTask = { ...task, id, deleted: false };
      await setDoc(doc(db, 'rnd_tasks', id), pickRndTaskCreatePayload(fullTask, firebaseUser.uid));
      await writeAuditLog({
        tableName: 'rnd_tasks',
        recordId: id,
        action: 'Create R&D Project / Task',
        newValue: `${task.studyType}: ${task.title}`,
      });
      return fullTask;
    },
    [firebaseUser, writeAuditLog],
  );

  const updateRndTask = useCallback(async (task: RndTask, patch: Partial<RndTask>) => {
    await updateDoc(doc(db, 'rnd_tasks', task.id), { ...patch, updatedAt: serverTimestamp() });
  }, []);

  const saveRndFormulation = useCallback(
    async (f: Omit<RndFormulation, 'id' | 'deleted'>, existingId?: string) => {
      if (!firebaseUser) return;
      const id = existingId || makeSafeId(`frm_${Date.now()}`);
      if (existingId) {
        await updateDoc(doc(db, 'rnd_formulations', id), {
          version: f.version,
          perUnitFormula: f.perUnitFormula,
          trialNotes: f.trialNotes,
          stabilityStatus: f.stabilityStatus,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'rnd_formulations', id), pickRndFormulationCreatePayload({ ...f, id, deleted: false }, firebaseUser.uid));
      }
      await writeAuditLog({ tableName: 'rnd_formulations', recordId: id, action: 'Save Formulation', newValue: f.productName });
    },
    [firebaseUser, writeAuditLog],
  );

  const saveQaSop = useCallback(
    async (sop: Omit<QaSop, 'id' | 'deleted'>, existingId?: string) => {
      if (!firebaseUser) return;
      const id = existingId || makeSafeId(`sop_${Date.now()}`);
      if (existingId) {
        await updateDoc(doc(db, 'qa_sops', id), {
          title: sop.title,
          department: sop.department,
          machineId: sop.machineId || '',
          machineName: sop.machineName || '',
          effectiveDate: sop.effectiveDate,
          reviewDate: sop.reviewDate,
          status: sop.status,
          sections: sop.sections,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'qa_sops', id), pickQaSopCreatePayload({ ...sop, id, deleted: false }, firebaseUser.uid));
      }
      await writeAuditLog({ tableName: 'qa_sops', recordId: sop.sopNumber, action: 'Save SOP', newValue: `${sop.sopNumber} (${sop.status})` });
    },
    [firebaseUser, writeAuditLog],
  );

  const approveQaSop = useCallback(
    async (sop: QaSop) => {
      if (!firebaseUser) return;
      const todayStr = formatDateDdMmmYyyy(new Date(Date.now() + serverTimeOffsetMs));
      const approver = `${profile?.name || firebaseUser.email} (QA Approved)`;
      await updateDoc(doc(db, 'qa_sops', sop.id), {
        status: 'Approved',
        approvedBy: approver,
        approvedDate: todayStr,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        tableName: 'qa_sops',
        recordId: sop.sopNumber,
        action: 'QA Approve & Lock SOP',
        oldValue: sop.status,
        newValue: 'Approved',
      });
    },
    [firebaseUser, profile, serverTimeOffsetMs, writeAuditLog],
  );

  const saveQaIssue = useCallback(
    async (issue: Omit<QaIssue, 'id' | 'deleted'>, existingId?: string) => {
      if (!firebaseUser) return;
      const id = existingId || makeSafeId(`qais_${Date.now()}`);
      if (existingId) {
        await updateDoc(doc(db, 'qa_issues', id), {
          impact: issue.impact,
          rootCause: issue.rootCause,
          correctiveAction: issue.correctiveAction,
          capaDraft: issue.capaDraft,
          owner: issue.owner,
          dueDate: issue.dueDate,
          status: issue.status,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'qa_issues', id), pickQaIssueCreatePayload({ ...issue, id, deleted: false }, firebaseUser.uid));
      }
      await writeAuditLog({ tableName: 'qa_issues', recordId: id, action: 'Save QA Issue/CAPA', newValue: `${issue.issueType}: ${issue.title}` });
    },
    [firebaseUser, writeAuditLog],
  );

  const updateMachineStatus = useCallback(
    async (machine: MachineItem, status: MachineItem['status']) => {
      await updateDoc(doc(db, 'machines', machine.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({ tableName: 'machines', recordId: machine.code, action: 'Update Machine Status', oldValue: machine.status, newValue: status });
    },
    [writeAuditLog],
  );

  const addProductionTask = useCallback(
    async (title: string, batchId: string, bmrNo: string, dueDate: string) => {
      if (!firebaseUser) return;
      const id = makeSafeId(`ptask_${Date.now()}`);
      await setDoc(
        doc(db, 'production_tasks', id),
        pickProdTaskCreatePayload({ id, title, batchId, bmrNo, dueDate, status: 'Pending', deleted: false }, firebaseUser.uid),
      );
    },
    [firebaseUser],
  );

  const toggleProductionTask = useCallback(async (task: ProductionTask) => {
    await updateDoc(doc(db, 'production_tasks', task.id), {
      status: task.status === 'Pending' ? 'Done' : 'Pending',
      updatedAt: serverTimestamp(),
    });
  }, []);

  const addUploadedDocument = useCallback(
    async (docItem: Omit<UploadedDocument, 'id' | 'deleted' | 'uploadedBy'>) => {
      if (!firebaseUser) return;
      const id = makeSafeId(`doc_${Date.now()}`);
      await setDoc(
        doc(db, 'documents', id),
        pickDocumentCreatePayload(
          {
            ...docItem,
            id,
            uploadedBy: firebaseUser.email || 'staff',
            deleted: false,
          },
          firebaseUser.uid,
        ),
      );
      await writeAuditLog({ tableName: 'documents', recordId: id, action: 'Upload Controlled Document', newValue: docItem.fileName });
    },
    [firebaseUser, writeAuditLog],
  );

  const askAiAssistant = useCallback(
    async (
      department: string,
      question: string,
      options?: {
        mode?: 'grounded' | 'rnd_open';
        projectContext?: {
          title?: string;
          studyType?: string;
          productLink?: string;
          notes?: string;
        };
      },
    ) => {
      if (!firebaseUser) throw new Error('Not signed in');
      const token = await getIdToken();
      const deptKey = department.slice(0, 40);

      const qTokens = question
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length >= 3);

      const scorePassage = (text: string) =>
        qTokens.reduce((acc, tok) => (text.toLowerCase().includes(tok) ? acc + 1 : acc), 0);

      const retrievedPassages = [...DRAP_PASSAGES]
        .map((p) => ({ p, score: scorePassage(`${p.part} ${p.ruleRef} ${p.text}`) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map(({ p }) => p);

      const uploadedPassages = uploadedDocuments
        .flatMap((d) =>
          d.passages.map((p) => ({
            fileName: d.fileName,
            title: d.title,
            page: p.page,
            text: p.text,
            score: scorePassage(`${d.title} ${p.text}`),
          })),
        )
        .sort((a, b) => b.score - a.score)
        .slice(0, 4);

      const matchedBatchesForAi = batches
        .filter((b) => hasRemainingStock(b) || qTokens.some((tok) => `${b.productName} ${b.bmrNo} ${b.batchNo}`.toLowerCase().includes(tok)))
        .slice(0, 20);

      const matchedRegisterRows = bmrRegister
        .filter((r) => qTokens.some((tok) => `${r.bmrNo} ${r.productName} ${r.batchNo}`.toLowerCase().includes(tok)))
        .slice(0, 15)
        .map((r) => ({
          bmrNo: r.bmrNo,
          date: r.dateDisplay,
          productName: r.productName,
          batchNo: r.batchNo,
          batchSize: r.batchSize,
          status: isLegacyRegisterRow(r, settings.goLiveDate) ? 'Completed (OK - Legacy)' : r.status || 'Blank',
        }));

      const liveContext: Record<string, unknown> = {
        settings: {
          goLiveDate: settings.goLiveDate,
          trialMode: settings.trialMode,
        },
        activeBatches: batches.slice(0, 15).map((b) => ({
          bmrNo: b.bmrNo,
          productName: b.productName,
          dosageForm: b.dosageForm,
          batchNo: b.batchNo,
          status: b.status,
          isTrial: Boolean(b.isTrial),
          progressPercent: b.progressPercent,
          idleReason: b.idleReason || '',
        })),
        batchesWithStock: matchedBatchesForAi.map((b) => ({
          bmrNo: b.bmrNo,
          productName: b.productName,
          dosageForm: b.dosageForm,
          batchNo: b.batchNo,
          status: b.status,
          isTrial: Boolean(b.isTrial),
          stockSummary: b.stockSummary || null,
        })),
        matchedRegisterRows,
        bmrRegisterSummary: {
          counterLastAssignedBmr: `${bmrCounter.prefix}${bmrCounter.lastNumber}`,
          nextAvailableRealBmr: nextRealBmrSlot.bmrNo,
          totalRecords: bmrRegister.length,
        },
        rawMaterialsSummary: {
          totalLots: materialLots.length,
          qcPassCount: materialLots.filter((l) => l.qcStatus === 'Pass').length,
          rejectedCount: materialLots.filter((l) => l.qcStatus === 'Rejected').length,
          quarantineCount: materialLots.filter((l) => l.qcStatus === 'Quarantine').length,
        },
        regulatoryPendingTasks: regTasks.filter((t) => t.status !== 'Done').slice(0, 8).map((t) => ({ title: t.title, ruleRef: t.ruleRef, status: t.status })),
        qaOpenIssues: qaIssues.filter((i) => i.status !== 'Closed').map((i) => ({ title: i.title, type: i.issueType, status: i.status, batchRef: i.batchRef })),
        sopsCount: qaSops.length,
      };

      if (settings.aiReadFormulationData) {
        liveContext.formulations = rndFormulations.map((f) => ({
          productName: f.productName,
          version: f.version,
          drapApproved: f.drapApproved,
          perUnitFormula: f.perUnitFormula,
        }));
      }

      const history = aiMessages
        .filter((m) => m.department === deptKey)
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text }));

      const userMsgId = makeSafeId(`msg_${Date.now()}_1_u`);
      await setDoc(doc(db, 'ai_messages', userMsgId), {
        id: userMsgId,
        department: deptKey,
        role: 'user',
        text: question.slice(0, 7500),
        model: 'gemini-4-hydrogen',
        orgId: 'sindhco',
        ownerUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          question,
          department: deptKey,
          mode: options?.mode || 'grounded',
          projectContext: options?.projectContext,
          history,
          aiReadFormulationData: settings.aiReadFormulationData,
          liveContext,
          retrievedPassages,
          uploadedPassages,
        }),
      });

      const json = (await res.json()) as { text?: string; model?: string; sources?: Array<{ fileName: string; page: string; ruleRef?: string }>; error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'SP AI request failed');
      }

      const fallbackReply =
        options?.mode === 'rnd_open' ? 'Unable to generate a response.' : 'Not found in the uploaded documents.';
      const answerText = (json.text || fallbackReply).slice(0, 7500);
      const sources = Array.isArray(json.sources) ? json.sources.slice(0, 10) : [];

      const astMsgId = makeSafeId(`msg_${Date.now()}_2_a`);
      await setDoc(doc(db, 'ai_messages', astMsgId), {
        id: astMsgId,
        department: deptKey,
        role: 'assistant',
        text: answerText,
        model: json.model || 'gemini-4-hydrogen',
        sources,
        orgId: 'sindhco',
        ownerUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });

      return { text: answerText, sources };
    },
    [
      firebaseUser,
      getIdToken,
      uploadedDocuments,
      batches,
      bmrRegister,
      bmrCounter,
      nextRealBmrSlot.bmrNo,
      materialLots,
      regTasks,
      qaIssues,
      qaSops.length,
      settings.aiReadFormulationData,
      settings.goLiveDate,
      settings.trialMode,
      rndFormulations,
      aiMessages,
    ],
  );

  const generateSopWithAi = useCallback(
    async (params: { title: string; department: string; machineName: string; notes: string }) => {
      const token = await getIdToken();
      const res = await fetch('/api/ai/generate-sop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ...params,
          drapExcerpts: DRAP_PASSAGES.filter((p) => p.part.includes('Schedule A')).slice(0, 4),
        }),
      });
      const json = (await res.json()) as { sections?: QaSop['sections']; error?: string };
      if (!res.ok) throw new Error(json.error || 'SOP generation failed');
      return json.sections || [];
    },
    [getIdToken],
  );

  const draftCapaWithAi = useCallback(
    async (issue: QaIssue) => {
      const token = await getIdToken();
      const res = await fetch('/api/ai/draft-capa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          issueType: issue.issueType,
          title: issue.title,
          description: issue.description,
          batchRef: issue.batchRef,
        }),
      });
      const json = (await res.json()) as { impact: string; rootCause: string; correctiveAction: string; capaDraft: string; error?: string };
      if (!res.ok) throw new Error(json.error || 'CAPA draft failed');
      return json;
    },
    [getIdToken],
  );

  const suggestDrapTasksWithAi = useCallback(
    async (focusArea: string) => {
      if (!firebaseUser) return;
      const token = await getIdToken();
      const res = await fetch('/api/ai/suggest-drap-tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          focusArea,
          inspectionDate: settings.inspectionDate,
          passages: DRAP_PASSAGES.slice(0, 8),
        }),
      });
      const json = (await res.json()) as {
        tasks?: Array<{ title: string; ruleRef: string; pageRef: string; evidenceNeeded: string; owner: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'DRAP task extraction failed');

      const wb = writeBatch(db);
      (json.tasks || []).forEach((t, idx) => {
        const id = makeSafeId(`reg_ai_${Date.now()}_${idx}`);
        wb.set(
          doc(db, 'reg_tasks', id),
          pickRegTaskCreatePayload(
            {
              id,
              title: t.title,
              ruleRef: t.ruleRef,
              pageRef: t.pageRef,
              evidenceNeeded: t.evidenceNeeded,
              dueDate: settings.inspectionDate,
              owner: t.owner || 'Regulatory / QA',
              status: 'Pending',
              acceptanceState: 'Suggested',
              evidenceNotes: '',
              deleted: false,
            },
            firebaseUser.uid,
          ),
        );
      });
      await wb.commit();
    },
    [firebaseUser, getIdToken, settings.inspectionDate],
  );

  const importRawMaterialsRows = useCallback(
    async (
      rows: string[][],
      onProgress?: (status: string) => void,
    ): Promise<{ report: RawMaterialsQualityReport; addedCount: number; updatedCount: number; unchangedCount: number }> => {
      if (!firebaseUser) throw new Error('Must be signed in to import raw materials.');
      if (rows.length < 2) {
        throw new Error('Spreadsheet must include a header row and at least one material lot row.');
      }

      onProgress?.('Reading columns...');

      let headerRowIdx = rows.slice(0, 10).findIndex((r) => {
        const norms = r.map((h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, ''));
        return (
          norms.some((h) => h.includes('material') || h.includes('itemname') || h === 'product') &&
          norms.some((h) => h.includes('grn') || h.includes('batch') || h.includes('qty') || h.includes('balance'))
        );
      });
      if (headerRowIdx === -1) headerRowIdx = 0;

      const headers = rows[headerRowIdx].map((h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, ''));
      const findColIdx = (...candidates: string[]) => {
        for (const c of candidates) {
          const exact = headers.findIndex((h) => h === c);
          if (exact !== -1) return exact;
        }
        for (const c of candidates) {
          const partial = headers.findIndex((h) => h.includes(c));
          if (partial !== -1) return partial;
        }
        return -1;
      };

      const hasNamedHeader =
        findColIdx('materialname', 'material', 'itemname', 'product') !== -1 ||
        findColIdx('grn', 'grnno', 'grnnumber') !== -1;

      const arrivalColIdx = hasNamedHeader
        ? (() => {
            const idx = findColIdx(
              'dateofarrival',
              'arrivaldate',
              'receiveddate',
              'receivingdate',
              'recdate',
              'doa',
              'arrival',
              'received',
            );
            if (idx !== -1 && !headers[idx].includes('qty') && !headers[idx].includes('quantity')) {
              return idx;
            }
            const dateOnly = headers.findIndex((h) => h === 'date' || h === 'entrydate');
            return dateOnly;
          })()
        : 10;

      const colMap = {
        materialName: hasNamedHeader ? findColIdx('materialname', 'material', 'itemname', 'product') : 0,
        category: hasNamedHeader ? findColIdx('category', 'type') : -1,
        mfrBatch: hasNamedHeader ? findColIdx('mfrbatch', 'batchno', 'batch', 'lotno') : 2,
        manufacturer: hasNamedHeader ? findColIdx('manufacturer', 'mfr') : 3,
        supplier: hasNamedHeader ? findColIdx('supplier', 'vendor') : 4,
        grn: hasNamedHeader ? findColIdx('grnno', 'grnnumber', 'grn') : 5,
        origin: hasNamedHeader ? findColIdx('origin', 'country') : 6,
        netWeight: hasNamedHeader ? findColIdx('netweight') : 7,
        totalArrival: hasNamedHeader ? findColIdx('totalarrival', 'qtyreceived', 'receivedqty') : 8,
        qtyBalance: hasNamedHeader ? findColIdx('qtybalance', 'balance', 'qty', 'quantity') : 9,
        unit: hasNamedHeader ? findColIdx('unit', 'uom') : -1,
        receivedDisplay: arrivalColIdx,
        mfgDisplay: hasNamedHeader ? findColIdx('mfgdate', 'mfg', 'manufacturedate') : 11,
        expDate: hasNamedHeader ? findColIdx('expiry', 'expdate', 'exp') : 12,
        qcStatus: hasNamedHeader ? findColIdx('qcstatus', 'status', 'qc') : 13,
        qcNo: hasNamedHeader ? findColIdx('qcno', 'qcnumber', 'labno') : 14,
        stockEnded: hasNamedHeader ? findColIdx('materialended', 'ended', 'stockended', 'finished') : -1,
      };

      const parsedLots: MaterialLot[] = [];
      const formulaErrors: RawMaterialsQualityReport['formulaErrors'] = [];
      let missingBatchNo = 0;
      let missingMfgOrExp = 0;
      let unparsedDateCount = 0;
      const seenGrns = new Map<string, number>();
      let duplicateGrnCount = 0;

      const cats = { API: 0, Excipient: 0, 'Packing Material': 0, Uncategorized: 0 };
      const qcs = { Pass: 0, Rejected: 0, Quarantine: 0, Blank: 0, Other: 0 };

      const sequenceArrivalIsos = resolveSequenceAwareDates(
        rows.slice(headerRowIdx + 1).map((r) => (colMap.receivedDisplay >= 0 ? String(r[colMap.receivedDisplay] ?? '').trim() : '')),
      );

      for (let i = headerRowIdx + 1; i < rows.length; i += 1) {
        const seqIdx = i - (headerRowIdx + 1);
        const cols = rows[i].map((c) => String(c ?? '').trim());
        const matName = (colMap.materialName >= 0 ? cols[colMap.materialName] || '' : cols[0] || '').trim();
        if (!matName) continue;

        const grnCell = colMap.grn >= 0 ? cols[colMap.grn] || '' : cols[5] || '';
        const grnRaw = (grnCell || `IMP-${Date.now().toString(36).toUpperCase()}-${i}`).slice(0, 72);
        const flags: string[] = [];
        const rowErrors: string[] = [];
        cols.forEach((c, idx) => {
          if (c.startsWith('=')) {
            rowErrors.push(`Col ${idx + 1}: ${c}`);
          }
        });
        if (rowErrors.length > 0) {
          formulaErrors.push({ row: i, grn: grnRaw, material: matName, errors: rowErrors });
          flags.push('Formula stripped');
        }

        const catCell = colMap.category >= 0 ? (cols[colMap.category] || '').toLowerCase() : '';
        const grnUpper = grnRaw.toUpperCase();
        let category: MaterialLot['category'] = 'Uncategorized';
        if (catCell.includes('api') || grnUpper.includes('API')) category = 'API';
        else if (catCell.includes('exc') || grnUpper.includes('EXP')) category = 'Excipient';
        else if (catCell.includes('pack') || catCell === 'pm' || grnUpper.includes('PM') || grnUpper.includes('RP/')) category = 'Packing Material';
        cats[category] += 1;

        const count = (seenGrns.get(grnRaw) || 0) + 1;
        seenGrns.set(grnRaw, count);
        const grnFinal = (count > 1 ? `${grnRaw} (#${count})` : grnRaw).slice(0, 80);
        if (count > 1) duplicateGrnCount += 1;

        const mfrBatchRaw = colMap.mfrBatch >= 0 ? cols[colMap.mfrBatch] || '' : '';
        const mfrBatch = mfrBatchRaw && !mfrBatchRaw.startsWith('=') ? mfrBatchRaw : 'Missing';
        if (mfrBatch === 'Missing') missingBatchNo += 1;

        const mfgRaw = colMap.mfgDisplay >= 0 ? cols[colMap.mfgDisplay] || '' : '';
        const expRaw = colMap.expDate >= 0 ? cols[colMap.expDate] || '' : '';
        if (!mfgRaw || !expRaw) missingMfgOrExp += 1;
        if (expRaw && Number.isNaN(Date.parse(expRaw))) unparsedDateCount += 1;

        const qcRaw = (colMap.qcStatus >= 0 ? cols[colMap.qcStatus] || '' : '').toUpperCase();
        let qcStatus: MaterialLot['qcStatus'] = 'Quarantine';
        if (qcRaw.includes('PASS') || qcRaw.includes('APPROVED')) {
          qcStatus = 'Pass';
          qcs.Pass += 1;
        } else if (qcRaw.includes('REJECT')) {
          qcStatus = 'Rejected';
          qcs.Rejected += 1;
        } else if (qcRaw.includes('QUARANTINE')) {
          qcStatus = 'Quarantine';
          qcs.Quarantine += 1;
        } else if (!qcRaw) {
          qcStatus = 'Quarantine';
          qcs.Quarantine += 1;
        } else if (qcRaw.includes('BLANK')) {
          qcStatus = 'Blank';
          qcs.Blank += 1;
        } else {
          qcStatus = 'Not Required';
          qcs.Other += 1;
        }

        const balStr = colMap.qtyBalance >= 0 ? cols[colMap.qtyBalance] || '' : '';
        const rcvStr = colMap.totalArrival >= 0 ? cols[colMap.totalArrival] || '' : '';
        const qtyBalance = Math.max(0, Number.parseFloat((balStr || rcvStr || '0').replace(/[^0-9.]/g, '')) || 0);
        const qtyReceived = Math.max(0, Number.parseFloat((rcvStr || balStr || '0').replace(/[^0-9.]/g, '')) || qtyBalance);
        const explicitUnit = colMap.unit >= 0 ? cols[colMap.unit] || '' : '';
        const unit = (explicitUnit || (balStr || rcvStr).replace(/[0-9.,\s]/g, '') || 'kg').slice(0, 30);

        const endedRaw = colMap.stockEnded >= 0 ? (cols[colMap.stockEnded] || '').trim().toLowerCase() : '';
        let stockEnded: boolean | undefined;
        if (endedRaw === 'yes' || endedRaw === 'true' || endedRaw === 'ended' || endedRaw === '1') {
          stockEnded = true;
        } else if (endedRaw === 'no' || endedRaw === 'false' || endedRaw === 'available' || endedRaw === 'active' || endedRaw === '0') {
          stockEnded = false;
        }

        const receivedRaw = colMap.receivedDisplay >= 0 ? cols[colMap.receivedDisplay] || '' : '';
        const arrivalIso = sequenceArrivalIsos[seqIdx] || parseRawMaterialDateToIso(receivedRaw);
        const arrivalDisplay = arrivalIso
          ? formatDateDdMmmYyyy(arrivalIso)
          : receivedRaw
            ? formatDateDdMmmYyyy(receivedRaw)
            : formatDateDdMmmYyyy(new Date(Date.now() + serverTimeOffsetMs));
        const qcNo = colMap.qcNo >= 0 ? cols[colMap.qcNo] || '' : '';

        parsedLots.push({
          id: makeSafeId(`imp_${grnFinal}`),
          rowNo: i,
          materialName: matName.slice(0, 180),
          category,
          mfrBatch,
          manufacturer: colMap.manufacturer >= 0 ? cols[colMap.manufacturer] || '' : '',
          supplier: colMap.supplier >= 0 ? cols[colMap.supplier] || '' : '',
          grn: grnFinal,
          grnOriginal: grnRaw,
          origin: colMap.origin >= 0 ? cols[colMap.origin] || '' : '',
          netWeight: colMap.netWeight >= 0 ? cols[colMap.netWeight] || '' : '',
          totalArrival: rcvStr || `${qtyReceived} ${unit}`,
          qtyReceived,
          qtyBalance,
          unit,
          receivedDate: arrivalIso,
          receivedDisplay: arrivalDisplay,
          mfgDisplay: mfgRaw ? formatDateDdMmmYyyy(mfgRaw) : '',
          expDate: expRaw,
          expDisplay: expRaw ? formatDateDdMmmYyyy(expRaw) : '',
          rawDateNote: expRaw,
          qcStatus,
          qcNo,
          qcDisplay: ((colMap.qcStatus >= 0 ? cols[colMap.qcStatus] : '') || qcStatus).slice(0, 40),
          flags,
          hasFormulaError: rowErrors.length > 0,
          ...(typeof stockEnded === 'boolean' ? { stockEnded } : {}),
        });
      }

      if (parsedLots.length === 0) {
        throw new Error('No valid material rows were found in the uploaded file.');
      }

      onProgress?.(`Comparing ${parsedLots.length} rows...`);

      // Compare against already loaded materialLots & liveLotsMap in memory (no per-row network getDoc loops)
      const existingByGrn = new Map<string, MaterialLot>();
      for (const lot of materialLots) {
        existingByGrn.set(lot.grn.trim().toUpperCase(), lot);
      }
      const existingLiveIds = new Set(Object.keys(liveLotsMap));

      let addedCount = 0;
      let updatedCount = 0;
      let unchangedCount = 0;
      const toCreate: MaterialLot[] = [];
      const toUpdate: Array<{ id: string; lot: MaterialLot }> = [];
      const seenCreateIds = new Set<string>();

      for (const lot of parsedLots) {
        const match = existingByGrn.get(lot.grn.trim().toUpperCase());
        if (match) {
          const qtyDiffers = Math.abs(Number(match.qtyBalance || 0) - Number(lot.qtyBalance || 0)) > 0.0001;
          const qcDiffers = match.qcStatus !== lot.qcStatus || (match.qcNo || '').trim() !== (lot.qcNo || '').trim();
          const hasExplicitEnded = typeof lot.stockEnded === 'boolean';
          const endedDiffers = hasExplicitEnded && Boolean(match.stockEnded) !== Boolean(lot.stockEnded);
          const arrivalDiffers =
            Boolean(lot.receivedDate) && getLotArrivalIso(match) !== lot.receivedDate;
          if (!qtyDiffers && !qcDiffers && !endedDiffers && !arrivalDiffers) {
            unchangedCount += 1;
            continue;
          }

          if (liveLotsMap[match.id]) {
            toUpdate.push({
              id: match.id,
              lot: {
                ...lot,
                id: match.id,
                stockEnded: hasExplicitEnded ? lot.stockEnded : match.stockEnded,
              },
            });
            updatedCount += 1;
          } else if (!seenCreateIds.has(match.id)) {
            seenCreateIds.add(match.id);
            toCreate.push({
              ...match,
              ...lot,
              id: match.id,
              stockEnded: hasExplicitEnded ? lot.stockEnded : match.stockEnded,
            });
            updatedCount += 1;
          }
          continue;
        }

        let uniqueId = lot.id;
        let suffix = 2;
        while (seenCreateIds.has(uniqueId) || existingLiveIds.has(uniqueId)) {
          uniqueId = makeSafeId(`${lot.id}_${suffix}`);
          suffix += 1;
        }
        seenCreateIds.add(uniqueId);
        toCreate.push({ ...lot, id: uniqueId });
        addedCount += 1;
      }

      const withCommitTimeout = <T,>(promise: Promise<T>, label: string): Promise<T> =>
        Promise.race([
          promise,
          new Promise<T>((_, reject) =>
            setTimeout(() => reject(new Error(`${label} timed out. Please check your connection and try again.`)), 30000),
          ),
        ]);

      try {
        for (let i = 0; i < toCreate.length; i += 250) {
          const chunk = toCreate.slice(i, i + 250);
          onProgress?.(`Saving ${Math.min(i + chunk.length, toCreate.length)}/${toCreate.length}...`);
          const wb = writeBatch(db);
          for (const lot of chunk) {
            wb.set(doc(db, 'material_lots', lot.id), pickMaterialLotCreatePayload(lot, firebaseUser.uid));
          }
          await withCommitTimeout(wb.commit(), 'Saving raw material lots');
        }

        for (let i = 0; i < toUpdate.length; i += 250) {
          const chunk = toUpdate.slice(i, i + 250);
          onProgress?.(`Updating ${Math.min(i + chunk.length, toUpdate.length)}/${toUpdate.length}...`);
          const wb = writeBatch(db);
          for (const item of chunk) {
            wb.update(doc(db, 'material_lots', item.id), {
              qtyBalance: Math.max(0, Number(item.lot.qtyBalance) || 0),
              qcStatus: item.lot.qcStatus,
              qcNo: item.lot.qcNo || '',
              qcDisplay: (item.lot.qcDisplay || '').slice(0, 40),
              ...(item.lot.receivedDate ? { receivedDate: item.lot.receivedDate, receivedDisplay: item.lot.receivedDisplay } : {}),
              ...(typeof item.lot.stockEnded === 'boolean' ? { stockEnded: item.lot.stockEnded } : {}),
              updatedAt: serverTimestamp(),
            });
          }
          await withCommitTimeout(wb.commit(), 'Updating raw material lots');
        }
      } catch (err) {
        throw handleFirestoreError(err, OperationType.WRITE, 'material_lots');
      }

      const report: RawMaterialsQualityReport = {
        totalRows: parsedLots.length,
        categories: cats,
        qcStatus: qcs,
        missingBatchNo,
        missingMfgOrExp,
        formulaErrors,
        unparsedDateCount,
        duplicateGrnCount,
      };

      setImportedQuality(report);
      if (addedCount > 0 || updatedCount > 0) {
        await writeAuditLog({
          tableName: 'material_lots',
          recordId: 'EXCEL_IMPORT',
          action: 'Import Raw Materials Excel/CSV',
          newValue: `${parsedLots.length} rows (${addedCount} added, ${updatedCount} updated, ${unchangedCount} unchanged)`,
        });
      }

      return { report, addedCount, updatedCount, unchangedCount };
    },
    [firebaseUser, materialLots, liveLotsMap, serverTimeOffsetMs, writeAuditLog],
  );

  const importRawMaterialsCsv = useCallback(
    async (csvText: string): Promise<RawMaterialsQualityReport> => {
      const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
      const parseLine = (line: string): string[] => {
        const cells: string[] = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i += 1) {
          const ch = line[i];
          if (ch === '"') {
            inQuotes = !inQuotes;
          } else if (ch === ',' && !inQuotes) {
            cells.push(cur.trim());
            cur = '';
          } else {
            cur += ch;
          }
        }
        cells.push(cur.trim());
        return cells;
      };
      const rows = lines.map(parseLine);
      const { report } = await importRawMaterialsRows(rows);
      return report;
    },
    [importRawMaterialsRows],
  );

  const exportFullJsonBackup = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      organization: 'Sindhco Nutraceuticals',
      settings,
      bmrCounter,
      batches,
      bmrTemplates,
      bmrRegister,
      materialLots,
      materialTransactions,
      regTasks,
      rndTasks,
      rndFormulations,
      qaSops,
      qaIssues,
      machines,
      productionTasks,
      auditLogs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SP_AI_Sindhco_Full_Backup_${formatDateDdMmmYyyy(new Date()).replace(/-/g, '_')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [
    settings,
    bmrCounter,
    batches,
    bmrTemplates,
    bmrRegister,
    materialLots,
    materialTransactions,
    regTasks,
    rndTasks,
    rndFormulations,
    qaSops,
    qaIssues,
    machines,
    productionTasks,
    auditLogs,
  ]);

  const exportWeeklyZipBackup = useCallback(async (): Promise<WeeklyBackupResult> => {
    const now = new Date(Date.now() + serverTimeOffsetMs);
    const batchBundles: FullBatchBackupBundle[] = [];
    const chunkSize = 15;
    for (let i = 0; i < rawBatches.length; i += chunkSize) {
      const slice = rawBatches.slice(i, i + chunkSize);
      const fetched = await Promise.all(
        slice.map(async (b) => {
          const details = await fetchBatchDetails(b.id);
          return {
            batch: b,
            ...details,
          };
        }),
      );
      batchBundles.push(...fetched);
    }

    const { generateWeeklyBackupZip } = await import('../utils/weeklyBackupZip');
    const result = await generateWeeklyBackupZip({
      exportedAtIso: now.toISOString(),
      exportedByEmail: firebaseUser?.email || 'staff',
      exportedByName: profile?.name,
      settings,
      bmrCounter,
      stageConfigs,
      productPrefixes: bmrRegisterSeed.productPrefixes,
      bmrRegister,
      bmrTemplates,
      materialLots,
      materialTransactions,
      batchBundles,
      regTasks,
      rndTasks,
      rndFormulations,
      qaSops,
      qaIssues,
      machines,
      productionTasks,
      uploadedDocuments,
      aiMessages,
      auditLogs,
    });

    const canUpdateSettings = isOwner || profile?.role === 'Administrator';
    if (canUpdateSettings && firebaseUser) {
      await updateSettings(
        {
          lastBackupIso: result.exportedAtIso,
          lastBackupDisplay: result.exportedAtDisplay,
        },
        `Downloaded cumulative weekly backup (${result.fileName})`,
      );
    }

    await writeAuditLog({
      tableName: 'system_state',
      recordId: 'weekly_backup',
      action: 'Download Weekly Full Backup ZIP',
      newValue: `${result.fileName} (${result.registerCount} BMR rows, ${result.lotCount} RM lots, ${result.batchCount} virtual batches)`,
    });

    return result;
  }, [
    serverTimeOffsetMs,
    rawBatches,
    fetchBatchDetails,
    firebaseUser,
    profile,
    settings,
    bmrCounter,
    stageConfigs,
    bmrRegister,
    bmrTemplates,
    materialLots,
    materialTransactions,
    regTasks,
    rndTasks,
    rndFormulations,
    qaSops,
    qaIssues,
    machines,
    productionTasks,
    uploadedDocuments,
    aiMessages,
    auditLogs,
    isOwner,
    updateSettings,
    writeAuditLog,
  ]);

  const value = useMemo<AppStateContextValue>(
    () => ({
      bootstrapping,
      lastSyncDisplay,
      serverTimeOffsetMs,
      settings,
      bmrCounter,
      nextRealBmrSlot,
      nextTrialBmrNo,
      stageConfigs,
      batches,
      bmrRegister,
      bmrTemplates,
      materialLots,
      materialQuality,
      materialTransactions,
      regTasks,
      rndTasks,
      rndFormulations,
      qaSops,
      qaIssues,
      machines,
      productionTasks,
      uploadedDocuments,
      aiMessages,
      auditLogs,
      alerts,
      productPrefixes: bmrRegisterSeed.productPrefixes,
      suggestNextBatchNo,
      updateSettings,
      updateStageConfig,
      createBatch,
      fetchBatchDetails,
      saveBatchStage,
      markStageNotRequired,
      recordCapsuleFillRun,
      addStockEntry,
      reverseStockEntry,
      closeBatchManually,
      deleteAllTrialData,
      importBmrLogRows,
      correctLockedStageField,
      changeBatchStatus,
      recordBatchIdleReason,
      addPackingRun,
      approveBmrRegisterRow,
      voidBmrRegisterRow,
      editBmrRegisterRow,
      deleteBmrRegisterRow,
      saveBmrTemplate,
      receiveMaterialLot,
      updateMaterialLot,
      updateMaterialQcStatus,
      toggleMaterialLotEnded,
      addRegTask,
      updateRegTask,
      addRndTask,
      updateRndTask,
      saveRndFormulation,
      saveQaSop,
      approveQaSop,
      saveQaIssue,
      updateMachineStatus,
      addProductionTask,
      toggleProductionTask,
      addUploadedDocument,
      askAiAssistant,
      generateSopWithAi,
      draftCapaWithAi,
      suggestDrapTasksWithAi,
      importRawMaterialsCsv,
      importRawMaterialsRows,
      exportFullJsonBackup,
      exportWeeklyZipBackup,
    }),
    [
      bootstrapping,
      lastSyncDisplay,
      serverTimeOffsetMs,
      settings,
      bmrCounter,
      nextRealBmrSlot,
      nextTrialBmrNo,
      stageConfigs,
      batches,
      bmrRegister,
      bmrTemplates,
      materialLots,
      materialQuality,
      materialTransactions,
      regTasks,
      rndTasks,
      rndFormulations,
      qaSops,
      qaIssues,
      machines,
      productionTasks,
      uploadedDocuments,
      aiMessages,
      auditLogs,
      alerts,
      suggestNextBatchNo,
      updateSettings,
      updateStageConfig,
      createBatch,
      fetchBatchDetails,
      saveBatchStage,
      markStageNotRequired,
      recordCapsuleFillRun,
      addStockEntry,
      reverseStockEntry,
      closeBatchManually,
      deleteAllTrialData,
      importBmrLogRows,
      correctLockedStageField,
      changeBatchStatus,
      recordBatchIdleReason,
      addPackingRun,
      approveBmrRegisterRow,
      voidBmrRegisterRow,
      editBmrRegisterRow,
      deleteBmrRegisterRow,
      saveBmrTemplate,
      receiveMaterialLot,
      updateMaterialLot,
      updateMaterialQcStatus,
      toggleMaterialLotEnded,
      addRegTask,
      updateRegTask,
      addRndTask,
      updateRndTask,
      saveRndFormulation,
      saveQaSop,
      approveQaSop,
      saveQaIssue,
      updateMachineStatus,
      addProductionTask,
      toggleProductionTask,
      addUploadedDocument,
      askAiAssistant,
      generateSopWithAi,
      draftCapaWithAi,
      suggestDrapTasksWithAi,
      importRawMaterialsCsv,
      importRawMaterialsRows,
      exportFullJsonBackup,
      exportWeeklyZipBackup,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
};

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used inside AppStateProvider');
  return ctx;
}
