export type UserRole =
  | 'Administrator'
  | 'Production'
  | 'QA'
  | 'Regulatory'
  | 'R&D'
  | 'Store'
  | 'Viewer';

export type NavSection =
  | 'dashboard'
  | 'production'
  | 'rnd'
  | 'qa'
  | 'regulatory'
  | 'raw-materials'
  | 'bmr-register'
  | 'bmr-documents'
  | 'reports'
  | 'settings'
  | 'help';

export type DosageForm =
  | 'Tablet'
  | 'Capsule'
  | 'Sachet'
  | 'Syrup'
  | 'Lotion'
  | 'Drops'
  | 'Balm';

export type BatchStatus =
  | 'Active'
  | 'Manufactured'
  | 'On Hold'
  | 'Quarantine'
  | 'Intermediate Stock'
  | 'Completed'
  | 'Void';

export type StageStatus = 'Pending' | 'In Progress' | 'Completed' | 'Not Required';

export type StageType =
  | 'dispensing'
  | 'wet_granulation'
  | 'drying'
  | 'dry_granulation'
  | 'mixing'
  | 'compression'
  | 'coating'
  | 'capsule_filling'
  | 'filling'
  | 'packing'
  | 'process'
  | 'yield';

export interface StageFieldDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'textarea' | 'dispensing_rows';
  unit?: string;
  required: boolean;
}

export interface StageConfigItem {
  order: number;
  name: string;
  stageType: StageType;
  optional?: boolean;
  fields: StageFieldDef[];
}

export interface DispensingMaterialRow {
  materialName: string;
  grn: string;
  qcNo: string;
  lotId: string;
  requiredQty: number;
  issuedQty: number;
  unit: string;
}

export interface CompressionHourlyCheck {
  time: string;
  avgWeightMg: string;
  diameterMm: string;
  thicknessMm: string;
  hardnessKp: string;
  friabilityPct: string;
}

export interface CapsuleFillRun {
  id: string;
  runNumber: number;
  powderUsedKg: number;
  capsulesFilled: number;
  fillWeightMg: number;
  note?: string;
  recordedBy: string;
  recordedAtIso: string;
  recordedAtDisplay: string;
}

export interface BatchStageRecord {
  id: string;
  batchId: string;
  stageOrder: number;
  stageName: string;
  stageType?: StageType;
  status: StageStatus;
  lineClearanceDone: '' | 'Yes' | 'No';
  lineClearanceQaBy: string;
  lineClearanceDate: string;
  lineClearanceTime: string;
  stageData: Record<string, unknown>;
  locked: boolean;
  completedBy?: string;
  completedAtIso?: string;
  completedAtDisplay?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StageCorrection {
  id: string;
  batchId: string;
  stageId: string;
  stageName: string;
  field: string;
  oldValue: string;
  newValue: string;
  reason: string;
  userEmail: string;
  createdAt?: unknown;
}

export interface BatchStatusHistory {
  id: string;
  batchId: string;
  fromStatus: string;
  toStatus: string;
  reason: string;
  userEmail: string;
  createdAt?: unknown;
}

export interface PackingRun {
  id: string;
  batchId: string;
  orderRef: string;
  quantity: number;
  packConfig: string;
  date: string;
  userEmail: string;
  createdAt?: unknown;
}

export type StockEntryType =
  | 'initial_bulk'
  | 'capsule_fill_run'
  | 'initial_loose'
  | 'pack_blisters_stock'
  | 'pack_jars_stock'
  | 'pack_cartons_from_blisters'
  | 'pack_and_dispatch'
  | 'dispatch_packed'
  | 'wastage'
  | 'correction'
  | 'reversal';

export type StockBalanceType =
  | 'bulkPowderKg'
  | 'looseUnits'
  | 'blisters'
  | 'jars'
  | 'unitCartons';

export interface BatchStockSummary {
  bulkPowderKg: number;
  looseUnits: number;
  blisters: number;
  blisterDetails: Record<string, number>; // e.g. { "10": 500, "20": 0 }
  jars: number;
  jarDetails: Record<string, number>; // e.g. { "30": 100, "50": 100 }
  unitCartons: number;
  cartonDetails: Record<string, number>; // e.g. { "2x10": 100 }
  totalUnitsAccounted: number;
  packedAndLooseUnits: number;
  lastMovementDate: string;
  closedManually?: boolean;
  closedReason?: string;
}

export interface StockLedgerEntry {
  id: string;
  batchId: string;
  entryType: StockEntryType;
  date: string; // DD-MMM-YYYY
  userEmail: string;
  userName: string;
  quantity: number;
  stockType?: StockBalanceType;
  blisterSize?: number; // 10 | 20 | 30
  unitsPerJar?: number;
  blistersPerCarton?: number;
  dispatchFormat?: 'jars' | 'blisters' | 'unitCartons' | 'looseUnits';
  deltaDirection?: 1 | -1;
  unitsAffected: number;
  bulkKgDelta?: number;
  looseDelta?: number;
  blisterDelta?: number;
  jarDelta?: number;
  cartonDelta?: number;
  specKey?: string;
  orderNote?: string;
  reason?: string;
  reversedEntryId?: string;
  createdAt?: unknown;
}

export interface BatchRecord {
  id: string;
  bmrNo: string;
  productName: string;
  dosageForm: DosageForm;
  batchSize: number;
  batchUnit: string;
  unitSize?: string;
  unitWeightMg?: number;
  packSize?: number;
  packConfig?: string;
  batchNo: string;
  status: BatchStatus;
  isTrial?: boolean;
  currentStageOrder?: number;
  totalStages: number;
  completedStages: number;
  progressPercent: number;
  idleReason?: string;
  intermediateLocation?: string;
  intermediateQty?: number;
  intermediateUnit?: string;
  stockSummary?: BatchStockSummary;
  deleted: boolean;
  deleteReason?: string;
  orgId: string;
  ownerUid: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  lastActivityAt?: unknown;
  lastActivityIso?: string;
}

export interface BmrRegisterEntry {
  id?: string;
  sr: number;
  dateDisplay: string;
  dateIso?: string;
  bmrNo: string;
  productName: string;
  batchNo: string;
  batchSize: string;
  status: string;
  specialPrice?: string;
  approvedBy?: string;
  approvedDate?: string;
  voidReason?: string;
  locked?: boolean;
  deleted?: boolean;
  isLiveOverride?: boolean;
}

export interface TemplateIngredient {
  name: string;
  role: 'Active' | 'Excipient' | 'Solvent' | 'Flavor/Color';
  qtyPerBatch: number;
  unit: string;
  labelClaimPerUnit?: string;
  mgPer10ml?: number;
  perUnitQty?: number;
  perUnitUnit?: string;
  rmsQty?: number;
}

export interface TemplateMismatch {
  field: string;
  bmrValue: string;
  rmsOrFileValue: string;
  form7Reference: string;
  resolution?: 'Use BMR Value' | 'Use RMS/File Value' | 'Use Form 7 Reference' | 'Pending';
}

export interface BmrTemplate {
  id: string;
  productName: string;
  dosageForm: DosageForm;
  batchSize: number;
  batchUnit: string;
  unitSize: number;
  unitSizeUnit: string;
  packSize: number;
  packConfig: string;
  shelfLifeMonths: number;
  revision: string;
  effectiveDate: string;
  form7Ref: string;
  fileName: string;
  confirmed: boolean;
  scalingMode: 'liquid_10ml' | 'per_unit' | 'ratio';
  ingredients: TemplateIngredient[];
  mismatches: TemplateMismatch[];
  manualReviewItems: string[];
}

export type MaterialCategory = 'API' | 'Excipient' | 'Packing Material' | 'Uncategorized';
export type QcStatus = 'Quarantine' | 'Pass' | 'Rejected' | 'Blank' | 'Not Required' | 'Sample Not Sent';

export interface MaterialLot {
  id: string;
  rowNo: number;
  materialName: string;
  category: MaterialCategory;
  mfrBatch: string;
  manufacturer: string;
  supplier: string;
  grn: string;
  grnOriginal?: string;
  origin: string;
  netWeight: string;
  totalArrival: string;
  qtyReceived: number;
  qtyBalance: number;
  unit: string;
  receivedDate?: string;
  receivedDisplay: string;
  mfgDisplay: string;
  expDate: string;
  expDisplay: string;
  rawDateNote: string;
  qcStatus: QcStatus;
  qcNo: string;
  qcDisplay: string;
  flags: string[];
  hasFormulaError?: boolean;
  stockEnded?: boolean;
}

export interface MaterialTransaction {
  id: string;
  lotId: string;
  grn: string;
  qcNo: string;
  materialName: string;
  batchId: string;
  bmrNo: string;
  batchNo: string;
  productName: string;
  quantity: number;
  unit: string;
  txType: 'Issue' | 'Return' | 'Adjustment';
  userEmail: string;
  createdAt?: unknown;
  createdIso?: string;
}

export interface DrapPassage {
  id: string;
  docTitle: string;
  fileName: string;
  part: string;
  ruleRef: string;
  originalPage: string;
  pdfPage: string;
  text: string;
}

export interface RegTask {
  id: string;
  title: string;
  ruleRef: string;
  pageRef: string;
  evidenceNeeded: string;
  dueDate: string;
  owner: string;
  status: 'Pending' | 'In Progress' | 'Done';
  acceptanceState: 'Suggested' | 'Accepted' | 'Rejected';
  evidenceNotes: string;
  deleted: boolean;
}

export interface RndTask {
  id: string;
  title: string;
  notes: string;
  productLink: string;
  dueDate: string;
  status: 'Open' | 'In Progress' | 'Done';
  studyType: 'Task' | 'Stability Study' | 'Formulation Trial';
  deleted: boolean;
}

export interface RndFormulation {
  id: string;
  productName: string;
  version: string;
  drapApproved: boolean;
  form7Ref: string;
  dosageForm: DosageForm;
  perUnitFormula: Array<{ ingredient: string; quantity: string; role: string }>;
  trialNotes: string;
  stabilityStatus: string;
  deleted: boolean;
}

export interface SopSection {
  heading: string;
  content: string;
}

export interface QaSop {
  id: string;
  sopNumber: string;
  title: string;
  department: string;
  machineId?: string;
  machineName?: string;
  version: string;
  effectiveDate: string;
  reviewDate: string;
  status: 'Draft' | 'Under review' | 'Approved';
  sections: SopSection[];
  approvedBy?: string;
  approvedDate?: string;
  deleted: boolean;
}

export interface QaIssue {
  id: string;
  issueType: 'Deviation' | 'Complaint' | 'OOS' | 'CAPA';
  title: string;
  dateDisplay: string;
  description: string;
  impact: string;
  rootCause: string;
  correctiveAction: string;
  capaDraft: string;
  owner: string;
  dueDate: string;
  status: 'Open' | 'Under Investigation' | 'CAPA Drafted' | 'Closed';
  batchRef: string;
  deleted: boolean;
}

export interface MachineItem {
  id: string;
  name: string;
  department: string;
  code: string;
  status: 'Operational' | 'Cleaning' | 'Maintenance' | 'Calibration Due';
  lastCalibration: string;
  nextCalibration: string;
}

export interface ProductionTask {
  id: string;
  title: string;
  batchId: string;
  bmrNo: string;
  dueDate: string;
  status: 'Pending' | 'Done';
  deleted: boolean;
}

export interface UploadedDocument {
  id: string;
  docType: 'DRAP Rule' | 'Form 7' | 'SOP Format' | 'Pharmacopoeia' | 'Guideline' | 'Production History';
  title: string;
  version: string;
  dateDisplay: string;
  fileName: string;
  passages: Array<{ page: string; text: string }>;
  uploadedBy: string;
  deleted: boolean;
}

export interface AiChatMessage {
  id: string;
  department: string;
  role: 'user' | 'assistant';
  text: string;
  model: string;
  sources?: Array<{ fileName: string; page: string; ruleRef?: string }>;
  createdAt?: unknown;
  createdDisplay?: string;
}

export interface AuditLogEntry {
  id: string;
  tableName: string;
  recordId: string;
  action: string;
  oldValue?: string;
  newValue?: string;
  reason?: string;
  userEmail: string;
  userName?: string;
  createdAt?: unknown;
  createdDisplay?: string;
}

export interface SystemSettings {
  aiReadFormulationData: boolean;
  idleBatchDays: number;
  intermediateIdleDays: number;
  expiryAlertDays: number;
  inspectionDate: string;
  goLiveDate: string; // ISO YYYY-MM-DD, default '2026-12-01'
  trialMode: boolean; // Default true until switched off at go-live
  theme: 'light' | 'dark';
  recordRetentionYears: number;
  lastBackupIso?: string;
  lastBackupDisplay?: string;
  postNov2026ResetDone?: boolean;
}
