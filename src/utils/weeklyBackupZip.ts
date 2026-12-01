import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { formatLotArrivalDisplay, isMaterialLotEnded } from './materialLotHelpers';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type {
  AiChatMessage,
  AuditLogEntry,
  BatchRecord,
  BatchStageRecord,
  BatchStatusHistory,
  BmrRegisterEntry,
  BmrTemplate,
  CapsuleFillRun,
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
  StockLedgerEntry,
  SystemSettings,
  UploadedDocument,
} from '../types/spai';
import type { ProductPrefixItem } from '../contexts/AppStateContext';
import { formatDateDdMmmYyyy, formatTime24, parseTimestampToIso } from './formatters';

export interface FullBatchBackupBundle {
  batch: BatchRecord;
  stages: BatchStageRecord[];
  corrections: StageCorrection[];
  statusHistory: BatchStatusHistory[];
  packingRuns: PackingRun[];
  stockEntries: StockLedgerEntry[];
}

export interface WeeklyBackupDataset {
  exportedAtIso: string;
  exportedByEmail: string;
  exportedByName?: string;
  settings: SystemSettings;
  bmrCounter: { prefix: string; digits: number; lastNumber: number };
  stageConfigs: Record<DosageForm, StageConfigItem[]>;
  productPrefixes: ProductPrefixItem[];
  bmrRegister: BmrRegisterEntry[];
  bmrTemplates: BmrTemplate[];
  materialLots: MaterialLot[];
  materialTransactions: MaterialTransaction[];
  batchBundles: FullBatchBackupBundle[];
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
}

export interface WeeklyBackupResult {
  fileName: string;
  batchCount: number;
  lotCount: number;
  registerCount: number;
  sopCount: number;
  templateCount: number;
  exportedAtIso: string;
  exportedAtDisplay: string;
}

function safeFilePart(raw: string, maxLen = 48): string {
  const cleaned = (raw || 'Untitled')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return cleaned || 'Item';
}

function sanitizeCellVal(val: unknown): unknown {
  if (typeof val === 'string') {
    return val.length > 32000 ? `${val.slice(0, 32000)}...` : val;
  }
  if (val === undefined || val === null) return '';
  if (typeof val === 'object') {
    const s = JSON.stringify(val);
    return s.length > 32000 ? `${s.slice(0, 32000)}...` : s;
  }
  return val;
}

function addSafeSheet(
  wb: XLSX.WorkBook,
  rawName: string,
  rows: Array<Record<string, unknown>>,
  emptyNote = 'No records recorded till date',
): void {
  const cleanName = rawName.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Sheet';
  const safeRows =
    rows.length > 0
      ? rows.map((r) => {
          const out: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(r)) {
            out[k] = sanitizeCellVal(v);
          }
          return out;
        })
      : [{ Info: emptyNote }];
  const ws = XLSX.utils.json_to_sheet(safeRows);
  XLSX.utils.book_append_sheet(wb, ws, cleanName);
}

function workbookToBytes(wb: XLSX.WorkBook): Uint8Array {
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

function makeDocxCell(text: string, bold = false, shaded = false): TableCell {
  return new TableCell({
    shading: shaded ? { fill: 'E2E8F0' } : undefined,
    margins: { top: 70, bottom: 70, left: 90, right: 90 },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    },
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text: text || '—',
            bold,
            size: 18,
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

async function docToBytes(doc: Document): Promise<Uint8Array> {
  const blob = await Packer.toBlob(doc);
  const ab = await blob.arrayBuffer();
  return new Uint8Array(ab);
}

function formatBreakdownMap(map?: Record<string, number>): string {
  const entries = Object.entries(map || {}).filter(([, v]) => Number(v) > 0);
  if (entries.length === 0) return '0';
  return entries
    .map(([spec, qty]) => (spec.includes('x') ? `${qty} (${spec})` : `${qty} (of ${spec})`))
    .join(', ');
}

function buildStageDetailsSummary(stage: BatchStageRecord): string {
  const data = stage.stageData || {};
  const parts: string[] = [];
  if (typeof data.weightAfterKg === 'number') parts.push(`Weight After: ${data.weightAfterKg} kg`);
  if (typeof data.volumeAfterLiters === 'number') parts.push(`Volume After: ${data.volumeAfterLiters} L`);
  if (typeof data.tabletWeightMg === 'number') parts.push(`Tablet Weight: ${data.tabletWeightMg} mg`);
  if (typeof data.tabletsProduced === 'number') parts.push(`Tablets Produced: ${data.tabletsProduced.toLocaleString()}`);
  if (typeof data.coatedTabletWeightMg === 'number') parts.push(`Coated Weight: ${data.coatedTabletWeightMg} mg`);
  if (typeof data.coatedTablets === 'number') parts.push(`Coated Tablets: ${data.coatedTablets.toLocaleString()}`);
  if (typeof data.totalCapsulesFilled === 'number') parts.push(`Total Capsules Filled: ${data.totalCapsulesFilled.toLocaleString()}`);
  if (typeof data.totalPowderUsedKg === 'number') parts.push(`Total Powder Used: ${data.totalPowderUsedKg} kg`);
  if (typeof data.remainingPowderKg === 'number') parts.push(`Remaining Powder: ${data.remainingPowderKg} kg`);
  if (typeof data.stageYieldPct === 'number') parts.push(`Stage Yield: ${data.stageYieldPct}%`);
  if (typeof data.overallYieldPct === 'number') parts.push(`Overall Yield: ${data.overallYieldPct}%`);
  if (typeof data.lossKg === 'number') parts.push(`Loss: ${data.lossKg} kg (${data.lossPct ?? 0}%)`);
  if (typeof data.note === 'string' && data.note.trim()) parts.push(`Note: ${data.note.trim()}`);
  if (typeof data.notRequiredReason === 'string' && data.notRequiredReason.trim()) {
    parts.push(`Not Required Reason: ${data.notRequiredReason.trim()}`);
  }
  return parts.join(' | ') || 'Completed';
}

async function buildBatchWordDoc(bundle: FullBatchBackupBundle): Promise<Uint8Array> {
  const { batch, stages, corrections, statusHistory, stockEntries } = bundle;
  const children: Array<Paragraph | Table> = [];

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: batch.isTrial
            ? 'TRIAL RECORD — VIRTUAL BMR ARCHIVE COPY'
            : 'SINDHCO NUTRACEUTICALS — VIRTUAL BATCH MANUFACTURING RECORD (BACKUP ARCHIVE)',
          bold: true,
          color: batch.isTrial ? 'B45309' : '0B1740',
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 160 },
      children: [
        new TextRun({
          text: `${batch.bmrNo} — ${batch.productName} (Batch ${batch.batchNo})`,
          bold: true,
          size: 26,
          color: '0B1740',
        }),
      ],
    }),
  );

  // Metadata Table
  const metaRows = [
    ['BMR No.', batch.bmrNo, 'Batch No.', batch.batchNo],
    ['Product Name', batch.productName, 'Dosage Form', batch.dosageForm],
    ['Batch Size', `${batch.batchSize} ${batch.batchUnit}`, 'Unit Weight (mg)', String(batch.unitWeightMg ?? '—')],
    ['Pack Config', batch.packConfig || '—', 'Current Status', batch.status],
    ['Manufacturing Progress', `${batch.completedStages}/${batch.totalStages} (${batch.progressPercent}%)`, 'Trial Batch?', batch.isTrial ? 'YES (TRIAL)' : 'No (Live)'],
    ['Created By', batch.createdBy || '—', 'Last Activity', batch.lastActivityIso ? `${formatDateDdMmmYyyy(batch.lastActivityIso)} ${formatTime24(batch.lastActivityIso)}` : '—'],
  ];

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: metaRows.map(
        ([k1, v1, k2, v2]) =>
          new TableRow({
            children: [
              makeDocxCell(k1, true, true),
              makeDocxCell(v1),
              makeDocxCell(k2, true, true),
              makeDocxCell(v2),
            ],
          }),
      ),
    }),
  );

  // Section 1: Manufacturing Stages
  children.push(
    new Paragraph({
      spacing: { before: 220, after: 100 },
      children: [new TextRun({ text: '1. Manufacturing Stages & Yield Record', bold: true, size: 22, color: '0B1740' })],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            makeDocxCell('#', true, true),
            makeDocxCell('Stage', true, true),
            makeDocxCell('Status', true, true),
            makeDocxCell('Completed By', true, true),
            makeDocxCell('Server Timestamp', true, true),
            makeDocxCell('Measurements, Yields & Notes', true, true),
          ],
        }),
        ...stages.map(
          (st) =>
            new TableRow({
              children: [
                makeDocxCell(String(st.stageOrder)),
                makeDocxCell(st.stageName),
                makeDocxCell(st.status),
                makeDocxCell(st.completedBy || '—'),
                makeDocxCell(st.completedAtDisplay || '—'),
                makeDocxCell(buildStageDetailsSummary(st)),
              ],
            }),
        ),
      ],
    }),
  );

  // Section 2: Capsule Filling Runs (if any)
  const capsuleStage = stages.find((s) => Array.isArray(s.stageData?.runs) && (s.stageData.runs as CapsuleFillRun[]).length > 0);
  if (capsuleStage) {
    const runs = capsuleStage.stageData.runs as CapsuleFillRun[];
    children.push(
      new Paragraph({
        spacing: { before: 220, after: 100 },
        children: [new TextRun({ text: '2. Capsule Filling Runs', bold: true, size: 22, color: '0B1740' })],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              makeDocxCell('Run #', true, true),
              makeDocxCell('Powder Used (kg)', true, true),
              makeDocxCell('Capsules Filled', true, true),
              makeDocxCell('Fill Weight (mg)', true, true),
              makeDocxCell('Recorded By & Time', true, true),
              makeDocxCell('Note', true, true),
            ],
          }),
          ...runs.map(
            (r) =>
              new TableRow({
                children: [
                  makeDocxCell(String(r.runNumber)),
                  makeDocxCell(String(r.powderUsedKg)),
                  makeDocxCell(r.capsulesFilled.toLocaleString()),
                  makeDocxCell(String(r.fillWeightMg)),
                  makeDocxCell(`${r.recordedBy} (${r.recordedAtDisplay})`),
                  makeDocxCell(r.note || '—'),
                ],
              }),
          ),
        ],
      }),
    );
  }

  // Section 3: Stock & Packing Summary + Ledger
  if (batch.stockSummary || stockEntries.length > 0) {
    const s = batch.stockSummary;
    children.push(
      new Paragraph({
        spacing: { before: 220, after: 80 },
        children: [new TextRun({ text: '3. Stock & Packing Summary and Ledger', bold: true, size: 22, color: '0B1740' })],
      }),
    );

    if (s) {
      children.push(
        new Paragraph({
          spacing: { after: 100 },
          children: [
            new TextRun({
              text:
                `Bulk Powder: ${s.bulkPowderKg} kg | Loose Units: ${s.looseUnits.toLocaleString()} | ` +
                `Blisters: ${formatBreakdownMap(s.blisterDetails)} | Jars: ${formatBreakdownMap(s.jarDetails)} | ` +
                `Unit Cartons: ${formatBreakdownMap(s.cartonDetails)} | Total Accounted: ${s.totalUnitsAccounted.toLocaleString()} | ` +
                `Last Movement: ${s.lastMovementDate || '—'}`,
              size: 19,
            }),
          ],
        }),
      );
    }

    if (stockEntries.length > 0) {
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                makeDocxCell('Date', true, true),
                makeDocxCell('Entry Type', true, true),
                makeDocxCell('Qty', true, true),
                makeDocxCell('Units Affected', true, true),
                makeDocxCell('User', true, true),
                makeDocxCell('Order Note / Reason', true, true),
              ],
            }),
            ...stockEntries.map(
              (se) =>
                new TableRow({
                  children: [
                    makeDocxCell(se.date),
                    makeDocxCell(se.entryType),
                    makeDocxCell(String(se.quantity)),
                    makeDocxCell(se.unitsAffected.toLocaleString()),
                    makeDocxCell(se.userName || se.userEmail),
                    makeDocxCell([se.orderNote, se.reason].filter(Boolean).join(' — ') || '—'),
                  ],
                }),
            ),
          ],
        }),
      );
    }
  }

  // Section 4: Stage Corrections (if any)
  if (corrections.length > 0) {
    children.push(
      new Paragraph({
        spacing: { before: 220, after: 100 },
        children: [new TextRun({ text: '4. Locked Stage Corrections Log', bold: true, size: 22, color: '0B1740' })],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              makeDocxCell('Stage', true, true),
              makeDocxCell('Field', true, true),
              makeDocxCell('Old Value', true, true),
              makeDocxCell('New Value', true, true),
              makeDocxCell('Reason', true, true),
              makeDocxCell('User', true, true),
            ],
          }),
          ...corrections.map(
            (c) =>
              new TableRow({
                children: [
                  makeDocxCell(c.stageName),
                  makeDocxCell(c.field),
                  makeDocxCell(c.oldValue),
                  makeDocxCell(c.newValue),
                  makeDocxCell(c.reason),
                  makeDocxCell(c.userEmail),
                ],
              }),
          ),
        ],
      }),
    );
  }

  // Section 5: Status Transition History (if any)
  if (statusHistory.length > 0) {
    children.push(
      new Paragraph({
        spacing: { before: 220, after: 100 },
        children: [new TextRun({ text: '5. Batch Status History', bold: true, size: 22, color: '0B1740' })],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              makeDocxCell('From', true, true),
              makeDocxCell('To', true, true),
              makeDocxCell('Reason', true, true),
              makeDocxCell('User', true, true),
            ],
          }),
          ...statusHistory.map(
            (h) =>
              new TableRow({
                children: [
                  makeDocxCell(h.fromStatus),
                  makeDocxCell(h.toStatus),
                  makeDocxCell(h.reason),
                  makeDocxCell(h.userEmail),
                ],
              }),
          ),
        ],
      }),
    );
  }

  const doc = new Document({
    sections: [{ children }],
  });
  return docToBytes(doc);
}

async function buildTemplateWordDoc(tpl: BmrTemplate): Promise<Uint8Array> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: 'SINDHCO NUTRACEUTICALS — MASTER BMR TEMPLATE BACKUP',
                bold: true,
                size: 20,
                color: '0B1740',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 160 },
            children: [
              new TextRun({
                text: `${tpl.productName} (${tpl.dosageForm}) — ${tpl.batchSize} ${tpl.batchUnit}`,
                bold: true,
                size: 26,
                color: '0B1740',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 140 },
            children: [
              new TextRun({
                text:
                  `Form 7 Ref: ${tpl.form7Ref || '—'} | Revision: ${tpl.revision || '—'} | Effective: ${tpl.effectiveDate || '—'} | ` +
                  `Unit Size: ${tpl.unitSize} ${tpl.unitSizeUnit} | Pack: ${tpl.packConfig || '—'} | Shelf Life: ${tpl.shelfLifeMonths} months | ` +
                  `Confirmed: ${tpl.confirmed ? 'Yes' : 'No'}`,
                size: 19,
              }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  makeDocxCell('#', true, true),
                  makeDocxCell('Ingredient', true, true),
                  makeDocxCell('Role', true, true),
                  makeDocxCell('Qty / Batch', true, true),
                  makeDocxCell('Unit', true, true),
                  makeDocxCell('Label Claim / Unit', true, true),
                ],
              }),
              ...tpl.ingredients.map(
                (ing, idx) =>
                  new TableRow({
                    children: [
                      makeDocxCell(String(idx + 1)),
                      makeDocxCell(ing.name),
                      makeDocxCell(ing.role),
                      makeDocxCell(String(ing.qtyPerBatch)),
                      makeDocxCell(ing.unit),
                      makeDocxCell(ing.labelClaimPerUnit || '—'),
                    ],
                  }),
              ),
            ],
          }),
        ],
      },
    ],
  });
  return docToBytes(doc);
}

async function buildSopWordDoc(sop: QaSop): Promise<Uint8Array> {
  const children: Array<Paragraph> = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: sop.status === 'Approved' ? 'CONTROLLED QA COPY — SINDHCO NUTRACEUTICALS' : 'SOP DRAFT — SINDHCO NUTRACEUTICALS',
          bold: true,
          color: sop.status === 'Approved' ? '15803D' : 'B91C1C',
          size: 20,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 120, after: 80 },
      children: [new TextRun({ text: `${sop.sopNumber} — ${sop.title}`, bold: true, size: 26, color: '0B1740' })],
    }),
    new Paragraph({
      spacing: { after: 160 },
      children: [
        new TextRun({
          text:
            `Department: ${sop.department} | Machine: ${sop.machineName || 'General'} | Version: ${sop.version} | ` +
            `Status: ${sop.status} | Effective: ${sop.effectiveDate} | Review: ${sop.reviewDate}` +
            (sop.approvedBy ? ` | Approved By: ${sop.approvedBy} (${sop.approvedDate || sop.effectiveDate})` : ''),
          size: 19,
          color: '334155',
        }),
      ],
    }),
  ];

  sop.sections.forEach((sec) => {
    children.push(
      new Paragraph({
        spacing: { before: 120, after: 60 },
        children: [new TextRun({ text: sec.heading, bold: true, size: 22, color: '0B1740' })],
      }),
      new Paragraph({
        spacing: { after: 80 },
        children: [new TextRun({ text: sec.content, size: 20 })],
      }),
    );
  });

  const doc = new Document({ sections: [{ children }] });
  return docToBytes(doc);
}

function uniqueZipPath(used: Set<string>, folder: string, baseName: string, ext: string): string {
  let candidate = `${folder}/${baseName}${ext}`;
  let idx = 2;
  while (used.has(candidate)) {
    candidate = `${folder}/${baseName}_${idx}${ext}`;
    idx += 1;
  }
  used.add(candidate);
  return candidate;
}

export async function generateWeeklyBackupZip(dataset: WeeklyBackupDataset): Promise<WeeklyBackupResult> {
  const zip = new JSZip();
  const usedPaths = new Set<string>();
  const nowDate = new Date(dataset.exportedAtIso);
  const stamp = formatDateDdMmmYyyy(nowDate).replace(/-/g, '_');
  const exportedAtDisplay = `${formatDateDdMmmYyyy(nowDate)} ${formatTime24(nowDate)}`;

  // 1. 01_BMR_Register
  const wbRegister = XLSX.utils.book_new();
  addSafeSheet(
    wbRegister,
    'BMR_Register',
    [...dataset.bmrRegister]
      .sort((a, b) => a.sr - b.sr)
      .map((r) => ({
        'Sr.': r.sr,
        Date: r.dateDisplay || '',
        'ISO Date': r.dateIso || '',
        'BMR No.': r.bmrNo,
        'Product Name': r.productName,
        'Batch No.': r.batchNo,
        'Batch Size': r.batchSize,
        Status: r.status,
        'Special Price': r.specialPrice || '',
        'Approved By': r.approvedBy || '',
        'Approved Date': r.approvedDate || '',
        'Void Reason': r.voidReason || '',
        Locked: r.locked ? 'Yes' : 'No',
      })),
  );
  addSafeSheet(
    wbRegister,
    'Product_Prefixes',
    dataset.productPrefixes.map((p) => ({
      'Product Name': p.productName,
      Prefix: p.prefix,
      'Last Sequence': p.lastSeq,
      'Sample Batch': p.sampleBatch,
      'Last Size': p.lastSize,
    })),
  );
  zip.file('01_BMR_Register/BMR_Register_Till_Date.xlsx', workbookToBytes(wbRegister));

  // 2. 02_Raw_Materials
  const wbMaterials = XLSX.utils.book_new();
  addSafeSheet(
    wbMaterials,
    'Material_Lots',
    dataset.materialLots.map((l) => ({
      'Lot ID': l.id,
      'Row No.': l.rowNo,
      'Material Name': l.materialName,
      Category: l.category,
      'Mfr Batch': l.mfrBatch,
      Manufacturer: l.manufacturer,
      Supplier: l.supplier,
      GRN: l.grn,
      Origin: l.origin,
      'Net Weight': l.netWeight,
      'Total Arrival': l.totalArrival,
      'Qty Received': l.qtyReceived,
      'Qty Balance': l.qtyBalance,
      Unit: l.unit,
      'Received Date': formatLotArrivalDisplay(l),
      'Date of Arrival': formatLotArrivalDisplay(l),
      'Mfg Date': l.mfgDisplay,
      'Exp Date ISO': l.expDate,
      'Exp Date Display': l.expDisplay,
      'QC Status': l.qcStatus,
      'QC No.': l.qcNo,
      'QC Date': l.qcDisplay,
      'Stock Status': isMaterialLotEnded(l) ? 'Ended' : 'Available',
      Flags: Array.isArray(l.flags) ? l.flags.join('; ') : '',
    })),
  );
  addSafeSheet(
    wbMaterials,
    'Material_Transactions',
    dataset.materialTransactions.map((tx) => ({
      'Transaction ID': tx.id,
      Timestamp: tx.createdIso || parseTimestampToIso(tx.createdAt),
      Type: tx.txType,
      'Material Name': tx.materialName,
      GRN: tx.grn,
      'QC No.': tx.qcNo,
      'Lot ID': tx.lotId,
      'BMR No.': tx.bmrNo,
      'Batch No.': tx.batchNo,
      'Product Name': tx.productName,
      Quantity: tx.quantity,
      Unit: tx.unit,
      'Recorded By': tx.userEmail,
    })),
  );
  zip.file('02_Raw_Materials/Raw_Materials_Inventory_and_Ledger.xlsx', workbookToBytes(wbMaterials));

  // 3. 03_Production_and_Stock
  const wbProd = XLSX.utils.book_new();
  const batchRows: Array<Record<string, unknown>> = [];
  const stageRows: Array<Record<string, unknown>> = [];
  const capsuleRunRows: Array<Record<string, unknown>> = [];
  const stockBalanceRows: Array<Record<string, unknown>> = [];
  const stockLedgerRows: Array<Record<string, unknown>> = [];
  const correctionRows: Array<Record<string, unknown>> = [];
  const statusHistoryRows: Array<Record<string, unknown>> = [];
  const trialBatchRows: Array<Record<string, unknown>> = [];

  for (const bundle of dataset.batchBundles) {
    const { batch, stages, corrections, statusHistory, stockEntries } = bundle;
    const s = batch.stockSummary;
    const rowObj: Record<string, unknown> = {
      'Batch ID': batch.id,
      'BMR No.': batch.bmrNo,
      'Batch No.': batch.batchNo,
      'Product Name': batch.productName,
      'Dosage Form': batch.dosageForm,
      'Batch Size': batch.batchSize,
      'Batch Unit': batch.batchUnit,
      'Unit Weight (mg)': batch.unitWeightMg ?? '',
      'Pack Config': batch.packConfig || '',
      Status: batch.status,
      'Is Trial': batch.isTrial ? 'Yes' : 'No',
      'Stages Completed': `${batch.completedStages}/${batch.totalStages}`,
      'Progress %': batch.progressPercent,
      'Idle Reason': batch.idleReason || '',
      'Loose Units': s?.looseUnits ?? 0,
      'Bulk Powder (kg)': s?.bulkPowderKg ?? 0,
      'Blisters Breakdown': s ? formatBreakdownMap(s.blisterDetails) : '0',
      'Jars Breakdown': s ? formatBreakdownMap(s.jarDetails) : '0',
      'Unit Cartons Breakdown': s ? formatBreakdownMap(s.cartonDetails) : '0',
      'Total Units Accounted': s?.totalUnitsAccounted ?? 0,
      'Last Stock Movement': s?.lastMovementDate || '',
      'Created By': batch.createdBy,
      'Last Activity': batch.lastActivityIso || '',
    };
    batchRows.push(rowObj);
    if (batch.isTrial) {
      trialBatchRows.push(rowObj);
    }

    for (const st of stages) {
      const sd = st.stageData || {};
      stageRows.push({
        'BMR No.': batch.bmrNo,
        'Batch No.': batch.batchNo,
        'Product Name': batch.productName,
        'Is Trial': batch.isTrial ? 'Yes' : 'No',
        'Stage Order': st.stageOrder,
        'Stage Name': st.stageName,
        'Stage Type': st.stageType || '',
        Status: st.status,
        Locked: st.locked ? 'Yes' : 'No',
        'Completed By': st.completedBy || '',
        'Completed At': st.completedAtDisplay || '',
        'Weight After (kg)': sd.weightAfterKg ?? '',
        'Volume After (L)': sd.volumeAfterLiters ?? '',
        'Tablet Weight (mg)': sd.tabletWeightMg ?? '',
        'Tablets Produced': sd.tabletsProduced ?? sd.coatedTablets ?? '',
        'Stage Yield %': sd.stageYieldPct ?? '',
        'Overall Yield %': sd.overallYieldPct ?? '',
        'Loss (kg)': sd.lossKg ?? '',
        'Loss %': sd.lossPct ?? '',
        'Note / Reason': sd.note || sd.notRequiredReason || '',
        'Stage Data JSON': JSON.stringify(sd),
      });

      if (Array.isArray(sd.runs)) {
        for (const r of sd.runs as CapsuleFillRun[]) {
          capsuleRunRows.push({
            'BMR No.': batch.bmrNo,
            'Batch No.': batch.batchNo,
            'Product Name': batch.productName,
            'Run #': r.runNumber,
            'Powder Used (kg)': r.powderUsedKg,
            'Capsules Filled': r.capsulesFilled,
            'Fill Weight (mg)': r.fillWeightMg,
            'Recorded By': r.recordedBy,
            'Recorded At': r.recordedAtDisplay,
            Note: r.note || '',
          });
        }
      }
    }

    if (s) {
      stockBalanceRows.push({
        'BMR No.': batch.bmrNo,
        'Batch No.': batch.batchNo,
        'Product Name': batch.productName,
        'Dosage Form': batch.dosageForm,
        Status: batch.status,
        'Is Trial': batch.isTrial ? 'Yes' : 'No',
        'Bulk Powder (kg)': s.bulkPowderKg,
        'Loose Units': s.looseUnits,
        'Blisters Total': s.blisters,
        'Blisters Detail': formatBreakdownMap(s.blisterDetails),
        'Jars Total': s.jars,
        'Jars Detail': formatBreakdownMap(s.jarDetails),
        'Unit Cartons Total': s.unitCartons,
        'Cartons Detail': formatBreakdownMap(s.cartonDetails),
        'Total Units Accounted': s.totalUnitsAccounted,
        'Last Movement Date': s.lastMovementDate,
        'Closed Manually': s.closedManually ? 'Yes' : 'No',
        'Closed Reason': s.closedReason || '',
      });
    }

    for (const se of stockEntries) {
      stockLedgerRows.push({
        'Entry ID': se.id,
        Date: se.date,
        'BMR No.': batch.bmrNo,
        'Batch No.': batch.batchNo,
        'Product Name': batch.productName,
        'Is Trial': batch.isTrial ? 'Yes' : 'No',
        'Entry Type': se.entryType,
        Quantity: se.quantity,
        'Units Affected': se.unitsAffected,
        'Bulk kg Delta': se.bulkKgDelta ?? 0,
        'Loose Delta': se.looseDelta ?? 0,
        'Blister Delta': se.blisterDelta ?? 0,
        'Jar Delta': se.jarDelta ?? 0,
        'Carton Delta': se.cartonDelta ?? 0,
        Spec: se.specKey || '',
        'Order / Customer Note': se.orderNote || '',
        Reason: se.reason || '',
        'Reversed Entry ID': se.reversedEntryId || '',
        User: se.userName || se.userEmail,
        'User Email': se.userEmail,
      });
    }

    for (const c of corrections) {
      correctionRows.push({
        'BMR No.': batch.bmrNo,
        'Batch No.': batch.batchNo,
        Stage: c.stageName,
        Field: c.field,
        'Old Value': c.oldValue,
        'New Value': c.newValue,
        Reason: c.reason,
        User: c.userEmail,
        Timestamp: parseTimestampToIso(c.createdAt),
      });
    }

    for (const h of statusHistory) {
      statusHistoryRows.push({
        'BMR No.': batch.bmrNo,
        'Batch No.': batch.batchNo,
        'From Status': h.fromStatus,
        'To Status': h.toStatus,
        Reason: h.reason,
        User: h.userEmail,
        Timestamp: parseTimestampToIso(h.createdAt),
      });
    }
  }

  addSafeSheet(wbProd, 'Batches', batchRows, 'No virtual BMR batches created till date');
  addSafeSheet(wbProd, 'Stages_Execution', stageRows, 'No batch stages recorded till date');
  addSafeSheet(wbProd, 'Capsule_Filling_Runs', capsuleRunRows, 'No capsule filling runs recorded till date');
  addSafeSheet(wbProd, 'Stock_Balances', stockBalanceRows, 'No tablet/capsule stock balances recorded till date');
  addSafeSheet(wbProd, 'Stock_Ledger_History', stockLedgerRows, 'No stock movements recorded till date');
  addSafeSheet(wbProd, 'Stage_Corrections', correctionRows, 'No locked stage corrections recorded till date');
  addSafeSheet(wbProd, 'Status_History', statusHistoryRows, 'No status transitions recorded till date');
  if (trialBatchRows.length > 0) {
    addSafeSheet(wbProd, 'Trial_Batches', trialBatchRows);
  }
  zip.file('03_Production_and_Stock/Production_Batches_and_Stock.xlsx', workbookToBytes(wbProd));

  // 4. 04_Virtual_BMR_Word_Docs & 04_BMR_Templates
  for (const bundle of dataset.batchBundles) {
    const b = bundle.batch;
    const prefix = b.isTrial ? 'TRIAL_' : '';
    const baseName = `${prefix}${safeFilePart(b.bmrNo, 24)}_${safeFilePart(b.productName, 32)}_${safeFilePart(b.batchNo, 20)}`;
    const docPath = uniqueZipPath(usedPaths, '04_Virtual_BMR_Word_Docs', baseName, '.docx');
    const bytes = await buildBatchWordDoc(bundle);
    zip.file(docPath, bytes);
  }

  const wbTemplates = XLSX.utils.book_new();
  addSafeSheet(
    wbTemplates,
    'Templates_Overview',
    dataset.bmrTemplates.map((t) => ({
      ID: t.id,
      'Product Name': t.productName,
      'Dosage Form': t.dosageForm,
      'Batch Size': t.batchSize,
      'Batch Unit': t.batchUnit,
      'Unit Size': `${t.unitSize} ${t.unitSizeUnit}`,
      'Pack Config': t.packConfig,
      'Shelf Life (Months)': t.shelfLifeMonths,
      Revision: t.revision,
      'Effective Date': t.effectiveDate,
      'Form 7 Ref': t.form7Ref,
      Confirmed: t.confirmed ? 'Yes' : 'No',
    })),
  );
  addSafeSheet(
    wbTemplates,
    'Template_Ingredients',
    dataset.bmrTemplates.flatMap((t) =>
      t.ingredients.map((ing, idx) => ({
        'Template Product': t.productName,
        'Dosage Form': t.dosageForm,
        'Sr.': idx + 1,
        Ingredient: ing.name,
        Role: ing.role,
        'Qty Per Batch': ing.qtyPerBatch,
        Unit: ing.unit,
        'Label Claim': ing.labelClaimPerUnit || '',
      })),
    ),
  );
  zip.file('04_BMR_Templates/BMR_Master_Templates.xlsx', workbookToBytes(wbTemplates));

  for (const tpl of dataset.bmrTemplates) {
    const tplPath = uniqueZipPath(
      usedPaths,
      '04_BMR_Templates',
      `${safeFilePart(tpl.productName, 40)}_${safeFilePart(tpl.dosageForm, 16)}`,
      '.docx',
    );
    zip.file(tplPath, await buildTemplateWordDoc(tpl));
  }

  // 5. 05_QA_RnD_DRAP_and_Logs
  const wbQa = XLSX.utils.book_new();
  addSafeSheet(
    wbQa,
    'QA_SOPs',
    dataset.qaSops.map((s) => ({
      'SOP No.': s.sopNumber,
      Title: s.title,
      Department: s.department,
      Machine: s.machineName || '',
      Version: s.version,
      Status: s.status,
      'Effective Date': s.effectiveDate,
      'Review Date': s.reviewDate,
      'Approved By': s.approvedBy || '',
      'Approved Date': s.approvedDate || '',
    })),
  );
  addSafeSheet(
    wbQa,
    'QA_Issues_CAPA',
    dataset.qaIssues.map((i) => ({
      ID: i.id,
      Type: i.issueType,
      Title: i.title,
      Date: i.dateDisplay,
      Status: i.status,
      'Batch Ref': i.batchRef,
      Owner: i.owner,
      'Due Date': i.dueDate,
      Description: i.description,
      Impact: i.impact,
      'Root Cause': i.rootCause,
      'Corrective Action': i.correctiveAction,
      'CAPA Draft': i.capaDraft,
    })),
  );
  addSafeSheet(
    wbQa,
    'Machines',
    dataset.machines.map((m) => ({
      Code: m.code,
      Name: m.name,
      Department: m.department,
      Status: m.status,
      'Last Calibration': m.lastCalibration,
      'Next Calibration': m.nextCalibration,
    })),
  );
  zip.file('05_QA_RnD_DRAP_and_Logs/QA_SOPs_Issues_Machines.xlsx', workbookToBytes(wbQa));

  for (const sop of dataset.qaSops) {
    const sopPath = uniqueZipPath(
      usedPaths,
      '05_QA_RnD_DRAP_and_Logs/SOP_Word_Docs',
      `${safeFilePart(sop.sopNumber, 24)}_${safeFilePart(sop.title, 36)}`,
      '.docx',
    );
    zip.file(sopPath, await buildSopWordDoc(sop));
  }

  const wbRnd = XLSX.utils.book_new();
  addSafeSheet(
    wbRnd,
    'RnD_Tasks',
    dataset.rndTasks.map((t) => ({
      ID: t.id,
      Title: t.title,
      Type: t.studyType,
      Status: t.status,
      'Product Link': t.productLink,
      'Due Date': t.dueDate,
      Notes: t.notes,
    })),
  );
  addSafeSheet(
    wbRnd,
    'RnD_Formulations',
    dataset.rndFormulations.map((f) => ({
      ID: f.id,
      'Product Name': f.productName,
      Version: f.version,
      'Dosage Form': f.dosageForm,
      'DRAP Approved': f.drapApproved ? 'Yes' : 'No',
      'Form 7 Ref': f.form7Ref,
      'Stability Status': f.stabilityStatus,
      'Per-Unit Formula': JSON.stringify(f.perUnitFormula),
      'Trial Notes': f.trialNotes,
    })),
  );
  zip.file('05_QA_RnD_DRAP_and_Logs/RnD_Tasks_and_Formulations.xlsx', workbookToBytes(wbRnd));

  const wbDrap = XLSX.utils.book_new();
  addSafeSheet(
    wbDrap,
    'DRAP_Tasks',
    dataset.regTasks.map((t) => ({
      ID: t.id,
      Title: t.title,
      'Rule Ref': t.ruleRef,
      'Page Ref': t.pageRef,
      'Acceptance State': t.acceptanceState,
      Status: t.status,
      Owner: t.owner,
      'Due Date': t.dueDate,
      'Evidence Needed': t.evidenceNeeded,
      'Evidence Notes': t.evidenceNotes,
    })),
  );
  addSafeSheet(
    wbDrap,
    'Uploaded_Documents',
    dataset.uploadedDocuments.map((d) => ({
      ID: d.id,
      Type: d.docType,
      Title: d.title,
      Version: d.version,
      Date: d.dateDisplay,
      'File Name': d.fileName,
      'Uploaded By': d.uploadedBy,
      Passages: d.passages.length,
    })),
  );
  zip.file('05_QA_RnD_DRAP_and_Logs/DRAP_Compliance_Tasks.xlsx', workbookToBytes(wbDrap));

  const wbTasks = XLSX.utils.book_new();
  addSafeSheet(
    wbTasks,
    'Production_Tasks',
    dataset.productionTasks.map((t) => ({
      ID: t.id,
      Title: t.title,
      'BMR No.': t.bmrNo,
      'Batch ID': t.batchId,
      'Due Date': t.dueDate,
      Status: t.status,
    })),
  );
  addSafeSheet(
    wbTasks,
    'Stage_Configs',
    (Object.entries(dataset.stageConfigs) as Array<[DosageForm, StageConfigItem[]]>).flatMap(([df, list]) =>
      list.map((st) => ({
        'Dosage Form': df,
        Order: st.order,
        'Stage Name': st.name,
        'Stage Type': st.stageType,
        Optional: st.optional ? 'Yes' : 'No',
      })),
    ),
  );
  zip.file('05_QA_RnD_DRAP_and_Logs/Production_Daily_Tasks.xlsx', workbookToBytes(wbTasks));

  const wbAudit = XLSX.utils.book_new();
  addSafeSheet(
    wbAudit,
    'Audit_Log',
    dataset.auditLogs.map((l) => ({
      ID: l.id,
      'Timestamp (24h)': l.createdDisplay || parseTimestampToIso(l.createdAt),
      Table: l.tableName,
      'Record ID': l.recordId,
      Action: l.action,
      'Old Value': l.oldValue || '',
      'New Value': l.newValue || '',
      Reason: l.reason || '',
      'User Email': l.userEmail,
      'User Name': l.userName || '',
    })),
  );
  zip.file('05_QA_RnD_DRAP_and_Logs/Audit_Log_Till_Date.xlsx', workbookToBytes(wbAudit));

  // 6. 06_Full_Restore_JSON
  const fullRestorePayload = {
    schemaVersion: 'sp-ai-cumulative-backup-v1',
    exportedAt: dataset.exportedAtIso,
    exportedAtDisplay,
    exportedBy: dataset.exportedByEmail,
    organization: 'Sindhco Nutraceuticals',
    settings: dataset.settings,
    bmrCounter: dataset.bmrCounter,
    stageConfigs: dataset.stageConfigs,
    productPrefixes: dataset.productPrefixes,
    bmrRegister: dataset.bmrRegister,
    bmrTemplates: dataset.bmrTemplates,
    materialLots: dataset.materialLots,
    materialTransactions: dataset.materialTransactions,
    batchesWithDetails: dataset.batchBundles,
    regTasks: dataset.regTasks,
    rndTasks: dataset.rndTasks,
    rndFormulations: dataset.rndFormulations,
    qaSops: dataset.qaSops,
    qaIssues: dataset.qaIssues,
    machines: dataset.machines,
    productionTasks: dataset.productionTasks,
    uploadedDocuments: dataset.uploadedDocuments,
    aiMessages: dataset.aiMessages,
    auditLogs: dataset.auditLogs,
  };
  zip.file(
    `06_Full_Restore_JSON/SP_AI_Complete_Database_${stamp}.json`,
    JSON.stringify(fullRestorePayload, null, 2),
  );

  // 7. README_Backup_Manifest.txt
  const liveBatchesCount = dataset.batchBundles.filter((b) => !b.batch.isTrial).length;
  const trialBatchesCount = dataset.batchBundles.filter((b) => b.batch.isTrial).length;
  const manifestLines = [
    'SP AI — SINDHCO PRODUCTION AI — CUMULATIVE FULL BACKUP ARCHIVE',
    '================================================================',
    `Exported At       : ${exportedAtDisplay} (${dataset.exportedAtIso})`,
    `Exported By       : ${dataset.exportedByName ? `${dataset.exportedByName} (${dataset.exportedByEmail})` : dataset.exportedByEmail}`,
    `Go-Live Cutoff    : ${dataset.settings.goLiveDate || '2026-12-01'}`,
    `Trial Mode        : ${dataset.settings.trialMode ? 'ON' : 'OFF'}`,
    `BMR Counter       : ${dataset.bmrCounter.prefix}${String(dataset.bmrCounter.lastNumber).padStart(dataset.bmrCounter.digits, '0')}`,
    '',
    'CUMULATIVE RECORD COUNTS (TILL DATE):',
    `- BMR Register Rows         : ${dataset.bmrRegister.length}`,
    `- Raw Material Lots         : ${dataset.materialLots.length}`,
    `- Raw Material Transactions : ${dataset.materialTransactions.length}`,
    `- Virtual BMR Batches       : ${dataset.batchBundles.length} (Live: ${liveBatchesCount}, Trial: ${trialBatchesCount})`,
    `- BMR Master Templates      : ${dataset.bmrTemplates.length}`,
    `- QA SOPs                   : ${dataset.qaSops.length}`,
    `- QA Deviations/OOS/CAPA    : ${dataset.qaIssues.length}`,
    `- Machines                  : ${dataset.machines.length}`,
    `- R&D Tasks & Formulations  : ${dataset.rndTasks.length} tasks, ${dataset.rndFormulations.length} formulations`,
    `- DRAP Compliance Tasks     : ${dataset.regTasks.length}`,
    `- Daily Production Tasks    : ${dataset.productionTasks.length}`,
    `- Immutable Audit Log Rows  : ${dataset.auditLogs.length}`,
    '',
    'FOLDER CONTENTS:',
    '01_BMR_Register/BMR_Register_Till_Date.xlsx',
    '    -> Complete BMR Register (all legacy + live + newly imported rows) and Product Prefixes.',
    '02_Raw_Materials/Raw_Materials_Inventory_and_Ledger.xlsx',
    '    -> Sheet 1: Material_Lots (all GRN/QC lots & balances) | Sheet 2: Material_Transactions.',
    '03_Production_and_Stock/Production_Batches_and_Stock.xlsx',
    '    -> Multi-sheet workbook: Batches, Stages_Execution, Capsule_Filling_Runs, Stock_Balances,',
    '       Stock_Ledger_History, Stage_Corrections, Status_History (+ Trial_Batches if any).',
    '04_Virtual_BMR_Word_Docs/*.docx',
    '    -> Individual Word (.docx) BMR sheet for every batch with stages, yields, stock & history.',
    '04_BMR_Templates/',
    '    -> BMR_Master_Templates.xlsx + Word (.docx) copy of every BMR Master Template.',
    '05_QA_RnD_DRAP_and_Logs/',
    '    -> Excel files for QA SOPs/Issues/Machines, SOP_Word_Docs/*.docx, R&D, DRAP, Tasks & Audit Log.',
    `06_Full_Restore_JSON/SP_AI_Complete_Database_${stamp}.json`,
    '    -> Complete 1:1 database snapshot (including all batch subcollections) for full app restoration.',
  ];
  zip.file('README_Backup_Manifest.txt', manifestLines.join('\n'));

  const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const fileName = `Sindhco_SP_AI_Weekly_Backup_Till_${stamp}.zip`;
  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  return {
    fileName,
    batchCount: dataset.batchBundles.length,
    lotCount: dataset.materialLots.length,
    registerCount: dataset.bmrRegister.length,
    sopCount: dataset.qaSops.length,
    templateCount: dataset.bmrTemplates.length,
    exportedAtIso: dataset.exportedAtIso,
    exportedAtDisplay,
  };
}
