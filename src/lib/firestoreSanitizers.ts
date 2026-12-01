import { serverTimestamp } from 'firebase/firestore';
import type {
  BatchRecord,
  BatchStageRecord,
  BmrRegisterEntry,
  BmrTemplate,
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
  StockLedgerEntry,
  UploadedDocument,
} from '../types/spai';

export function pickBatchCreatePayload(batch: BatchRecord, ownerUid: string) {
  return {
    id: batch.id,
    bmrNo: batch.bmrNo,
    productName: batch.productName.slice(0, 180),
    dosageForm: batch.dosageForm,
    batchSize: batch.batchSize,
    batchUnit: batch.batchUnit.slice(0, 20),
    unitSize: (batch.unitSize || '').slice(0, 40),
    unitWeightMg: Number(batch.unitWeightMg || 0),
    packSize: batch.packSize ?? 0,
    packConfig: (batch.packConfig || '').slice(0, 80),
    batchNo: batch.batchNo.slice(0, 60),
    status: batch.status,
    isTrial: Boolean(batch.isTrial),
    currentStageOrder: batch.currentStageOrder ?? 1,
    totalStages: batch.totalStages,
    completedStages: batch.completedStages,
    progressPercent: batch.progressPercent,
    idleReason: (batch.idleReason || '').slice(0, 500),
    intermediateLocation: (batch.intermediateLocation || '').slice(0, 120),
    intermediateQty: batch.intermediateQty ?? 0,
    intermediateUnit: (batch.intermediateUnit || '').slice(0, 30),
    ...(batch.stockSummary ? { stockSummary: batch.stockSummary } : {}),
    deleted: batch.deleted,
    orgId: 'sindhco',
    ownerUid,
    createdBy: batch.createdBy.slice(0, 200),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastActivityAt: serverTimestamp(),
  };
}

export function pickStageCreatePayload(stage: BatchStageRecord, ownerUid: string) {
  return {
    id: stage.id,
    batchId: stage.batchId,
    stageOrder: stage.stageOrder,
    stageName: stage.stageName.slice(0, 120),
    ...(stage.stageType ? { stageType: stage.stageType.slice(0, 40) } : {}),
    status: stage.status,
    lineClearanceDone: stage.lineClearanceDone || '',
    lineClearanceQaBy: (stage.lineClearanceQaBy || '').slice(0, 120),
    lineClearanceDate: (stage.lineClearanceDate || '').slice(0, 40),
    lineClearanceTime: (stage.lineClearanceTime || '').slice(0, 20),
    stageData: stage.stageData || {},
    locked: Boolean(stage.locked),
    completedBy: (stage.completedBy || '').slice(0, 160),
    completedAtIso: (stage.completedAtIso || '').slice(0, 40),
    completedAtDisplay: (stage.completedAtDisplay || '').slice(0, 40),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickRegisterCreatePayload(entry: BmrRegisterEntry, ownerUid: string) {
  return {
    bmrNo: entry.bmrNo,
    sr: entry.sr,
    dateDisplay: (entry.dateDisplay || '').slice(0, 40),
    ...(entry.dateIso ? { dateIso: entry.dateIso.slice(0, 20) } : {}),
    productName: (entry.productName || '').slice(0, 180),
    batchNo: (entry.batchNo || '').slice(0, 60),
    batchSize: (entry.batchSize || '').slice(0, 60),
    status: (entry.status || '').slice(0, 60),
    specialPrice: (entry.specialPrice || '').slice(0, 60),
    approvedBy: (entry.approvedBy || '').slice(0, 160),
    approvedDate: (entry.approvedDate || '').slice(0, 40),
    voidReason: (entry.voidReason || '').slice(0, 500),
    locked: Boolean(entry.locked),
    deleted: Boolean(entry.deleted),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickTemplateCreatePayload(tpl: BmrTemplate, ownerUid: string) {
  return {
    id: tpl.id,
    productName: tpl.productName.slice(0, 180),
    dosageForm: tpl.dosageForm,
    batchSize: tpl.batchSize,
    batchUnit: tpl.batchUnit.slice(0, 20),
    unitSize: tpl.unitSize,
    unitSizeUnit: tpl.unitSizeUnit,
    packSize: tpl.packSize,
    packConfig: tpl.packConfig,
    shelfLifeMonths: tpl.shelfLifeMonths,
    revision: tpl.revision,
    effectiveDate: tpl.effectiveDate,
    form7Ref: tpl.form7Ref,
    fileName: tpl.fileName,
    confirmed: Boolean(tpl.confirmed),
    ingredients: tpl.ingredients,
    mismatches: tpl.mismatches,
    manualReviewItems: tpl.manualReviewItems,
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickMaterialLotCreatePayload(lot: MaterialLot, ownerUid: string) {
  return {
    id: lot.id,
    materialName: lot.materialName.slice(0, 180),
    category: lot.category,
    mfrBatch: lot.mfrBatch || 'Missing',
    manufacturer: lot.manufacturer || '',
    supplier: lot.supplier || '',
    grn: lot.grn.slice(0, 80),
    origin: lot.origin || '',
    qtyReceived: Math.max(0, Number(lot.qtyReceived) || 0),
    qtyBalance: Math.max(0, Number(lot.qtyBalance) || 0),
    unit: (lot.unit || 'kg').slice(0, 30),
    receivedDate: (lot.receivedDate || '').slice(0, 20),
    receivedDisplay: (lot.receivedDisplay || '').slice(0, 40),
    mfgDisplay: (lot.mfgDisplay || '').slice(0, 40),
    expDate: (lot.expDate || '').slice(0, 40),
    expDisplay: (lot.expDisplay || '').slice(0, 40),
    rawDateNote: (lot.rawDateNote || '').slice(0, 200),
    qcStatus: lot.qcStatus,
    qcNo: (lot.qcNo || '').slice(0, 80),
    qcDisplay: (lot.qcDisplay || '').slice(0, 40),
    ...(typeof lot.stockEnded === 'boolean' ? { stockEnded: lot.stockEnded } : {}),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickMaterialTxCreatePayload(tx: MaterialTransaction, ownerUid: string) {
  return {
    id: tx.id,
    lotId: tx.lotId,
    grn: tx.grn.slice(0, 80),
    qcNo: (tx.qcNo || 'N/A').slice(0, 80),
    materialName: tx.materialName.slice(0, 180),
    batchId: tx.batchId,
    bmrNo: tx.bmrNo.slice(0, 40),
    batchNo: (tx.batchNo || '').slice(0, 60),
    productName: (tx.productName || '').slice(0, 180),
    quantity: Number(tx.quantity),
    unit: (tx.unit || 'kg').slice(0, 30),
    txType: tx.txType,
    userEmail: tx.userEmail.slice(0, 200),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
  };
}

export function pickPackingRunPayload(run: PackingRun, ownerUid: string) {
  return {
    id: run.id,
    batchId: run.batchId,
    orderRef: run.orderRef.slice(0, 120),
    quantity: Number(run.quantity),
    packConfig: run.packConfig.slice(0, 120),
    date: run.date.slice(0, 40),
    userEmail: run.userEmail.slice(0, 200),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
  };
}

export function pickStockEntryPayload(entry: StockLedgerEntry, ownerUid: string) {
  return {
    id: entry.id,
    batchId: entry.batchId,
    entryType: entry.entryType,
    date: entry.date.slice(0, 40),
    userEmail: entry.userEmail.slice(0, 200),
    userName: entry.userName.slice(0, 120),
    quantity: Number(entry.quantity),
    ...(entry.stockType ? { stockType: entry.stockType } : {}),
    ...(entry.blisterSize !== undefined ? { blisterSize: Number(entry.blisterSize) } : {}),
    ...(entry.unitsPerJar !== undefined ? { unitsPerJar: Number(entry.unitsPerJar) } : {}),
    ...(entry.blistersPerCarton !== undefined ? { blistersPerCarton: Number(entry.blistersPerCarton) } : {}),
    ...(entry.dispatchFormat ? { dispatchFormat: entry.dispatchFormat } : {}),
    ...(entry.deltaDirection !== undefined ? { deltaDirection: entry.deltaDirection } : {}),
    unitsAffected: Number(entry.unitsAffected || 0),
    ...(entry.bulkKgDelta !== undefined ? { bulkKgDelta: Number(entry.bulkKgDelta) } : {}),
    ...(entry.looseDelta !== undefined ? { looseDelta: Number(entry.looseDelta) } : {}),
    ...(entry.blisterDelta !== undefined ? { blisterDelta: Number(entry.blisterDelta) } : {}),
    ...(entry.jarDelta !== undefined ? { jarDelta: Number(entry.jarDelta) } : {}),
    ...(entry.cartonDelta !== undefined ? { cartonDelta: Number(entry.cartonDelta) } : {}),
    ...(entry.specKey ? { specKey: entry.specKey.slice(0, 40) } : {}),
    ...(entry.orderNote ? { orderNote: entry.orderNote.slice(0, 300) } : {}),
    ...(entry.reason ? { reason: entry.reason.slice(0, 500) } : {}),
    ...(entry.reversedEntryId ? { reversedEntryId: entry.reversedEntryId.slice(0, 128) } : {}),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
  };
}

export function pickRegTaskCreatePayload(task: RegTask, ownerUid: string) {
  return {
    id: task.id,
    title: task.title.slice(0, 220),
    ruleRef: task.ruleRef.slice(0, 100),
    pageRef: task.pageRef.slice(0, 60),
    evidenceNeeded: task.evidenceNeeded,
    dueDate: task.dueDate.slice(0, 40),
    owner: task.owner,
    status: task.status,
    acceptanceState: task.acceptanceState,
    evidenceNotes: task.evidenceNotes || '',
    deleted: Boolean(task.deleted),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickRndTaskCreatePayload(task: RndTask, ownerUid: string) {
  return {
    id: task.id,
    title: task.title.slice(0, 200),
    notes: task.notes || '',
    productLink: task.productLink || '',
    dueDate: task.dueDate || '',
    status: task.status,
    studyType: task.studyType,
    deleted: Boolean(task.deleted),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickRndFormulationCreatePayload(f: RndFormulation, ownerUid: string) {
  return {
    id: f.id,
    productName: f.productName.slice(0, 180),
    version: f.version.slice(0, 30),
    drapApproved: Boolean(f.drapApproved),
    form7Ref: f.form7Ref || '',
    dosageForm: f.dosageForm,
    perUnitFormula: f.perUnitFormula,
    trialNotes: f.trialNotes || '',
    stabilityStatus: f.stabilityStatus || '',
    deleted: Boolean(f.deleted),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickQaSopCreatePayload(sop: QaSop, ownerUid: string) {
  return {
    id: sop.id,
    sopNumber: sop.sopNumber.slice(0, 60),
    title: sop.title.slice(0, 200),
    department: sop.department.slice(0, 80),
    machineId: sop.machineId || '',
    machineName: sop.machineName || '',
    version: sop.version.slice(0, 20),
    effectiveDate: sop.effectiveDate || '',
    reviewDate: sop.reviewDate || '',
    status: sop.status,
    sections: sop.sections,
    approvedBy: sop.approvedBy || '',
    approvedDate: sop.approvedDate || '',
    deleted: Boolean(sop.deleted),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickQaIssueCreatePayload(iss: QaIssue, ownerUid: string) {
  return {
    id: iss.id,
    issueType: iss.issueType,
    title: iss.title.slice(0, 200),
    dateDisplay: iss.dateDisplay.slice(0, 40),
    description: iss.description.slice(0, 1200),
    impact: iss.impact || '',
    rootCause: iss.rootCause || '',
    correctiveAction: iss.correctiveAction || '',
    capaDraft: iss.capaDraft || '',
    owner: iss.owner || '',
    dueDate: iss.dueDate || '',
    status: iss.status,
    batchRef: iss.batchRef || '',
    deleted: Boolean(iss.deleted),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickMachineCreatePayload(m: MachineItem, ownerUid: string) {
  return {
    id: m.id,
    name: m.name.slice(0, 160),
    department: m.department.slice(0, 80),
    code: m.code.slice(0, 40),
    status: m.status,
    lastCalibration: m.lastCalibration || '',
    nextCalibration: m.nextCalibration || '',
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickProdTaskCreatePayload(t: ProductionTask, ownerUid: string) {
  return {
    id: t.id,
    title: t.title.slice(0, 220),
    batchId: t.batchId || '',
    bmrNo: t.bmrNo || '',
    dueDate: t.dueDate.slice(0, 40),
    status: t.status,
    deleted: Boolean(t.deleted),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function pickDocumentCreatePayload(docItem: UploadedDocument, ownerUid: string) {
  return {
    id: docItem.id,
    docType: docItem.docType,
    title: docItem.title.slice(0, 200),
    version: docItem.version.slice(0, 40),
    dateDisplay: docItem.dateDisplay,
    fileName: docItem.fileName.slice(0, 200),
    passages: docItem.passages.slice(0, 100),
    uploadedBy: docItem.uploadedBy,
    deleted: Boolean(docItem.deleted),
    orgId: 'sindhco',
    ownerUid,
    createdAt: serverTimestamp(),
  };
}

export function pickStageConfigPayload(dosageForm: string, stages: StageConfigItem[], ownerUid: string) {
  return {
    dosageForm,
    stages,
    orgId: 'sindhco',
    ownerUid,
    updatedAt: serverTimestamp(),
  };
}
