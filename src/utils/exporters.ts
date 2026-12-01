import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import type { BmrRegisterEntry, BmrTemplate, QaSop } from '../types/spai';
import type { BmrScalingResult } from './bmrScaling';
import { formatDateDdMmmYyyy } from './formatters';

export function exportBmrRegisterExcel(entries: BmrRegisterEntry[], format: 'xlsx' | 'csv' = 'xlsx'): void {
  const rows = entries.map((e) => ({
    'Sr.': e.sr,
    Date: e.dateDisplay || '—',
    'BMR No:': e.bmrNo,
    'Product Name': e.productName,
    'Batch No.': e.batchNo,
    'Batch Size': e.batchSize,
    Status: e.status,
    'Special Price': e.specialPrice || '',
    'Approved By': e.approvedBy || '',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'BMR Register');

  const stamp = formatDateDdMmmYyyy(new Date()).replace(/-/g, '_');
  if (format === 'csv') {
    XLSX.writeFile(wb, `Sindhco_Master_BMR_Register_${stamp}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `Sindhco_Master_BMR_Register_${stamp}.xlsx`);
  }
}

export function exportMonthlyProductionExcel(
  batches: Array<{
    bmrNo: string;
    productName: string;
    dosageForm: string;
    batchNo: string;
    batchSize: number;
    batchUnit: string;
    status: string;
    progressPercent: number;
    lastActivityIso?: string;
  }>,
): void {
  const rows = batches.map((b, idx) => ({
    'Sr.': idx + 1,
    'BMR No.': b.bmrNo,
    'Product Name': b.productName,
    'Dosage Form': b.dosageForm,
    'Batch No.': b.batchNo,
    'Batch Size': `${b.batchSize} ${b.batchUnit}`,
    Status: b.status,
    'Progress %': `${b.progressPercent}%`,
    'Last Activity': formatDateDdMmmYyyy(b.lastActivityIso),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Production');
  const stamp = formatDateDdMmmYyyy(new Date()).replace(/-/g, '_');
  XLSX.writeFile(wb, `Sindhco_Production_Sheet_${stamp}.xlsx`);
}

export function downloadBmrPdf(params: {
  template: BmrTemplate;
  scaled: BmrScalingResult;
  bmrNo: string;
  batchNo: string;
  stages: string[];
}): void {
  const { template, scaled, bmrNo, batchNo, stages } = params;
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  let y = 44;

  pdf.setFontSize(10);
  pdf.setTextColor(185, 28, 28);
  pdf.text('DRAFT — NOT FOR PRODUCTION UNTIL QA APPROVED', 297, y, { align: 'center' });
  y += 22;

  pdf.setFontSize(15);
  pdf.setTextColor(11, 23, 64);
  pdf.text('SINDHCO NUTRACEUTICALS — BATCH MANUFACTURING RECORD', 297, y, { align: 'center' });
  y += 24;

  pdf.setFontSize(10);
  pdf.setTextColor(30, 41, 59);
  const metaLines = [
    `Product: ${template.productName} (${template.dosageForm})`,
    `BMR No.: ${bmrNo}   |   Batch No.: ${batchNo}`,
    `Batch Size: ${scaled.targetBatchSize} ${scaled.targetBatchUnit}   |   Pack: ${scaled.packConfig}`,
    `Form 7 Ref: ${template.form7Ref}   |   Revision: ${template.revision}   |   Effective: ${template.effectiveDate}`,
    `Shelf Life: ${template.shelfLifeMonths} months   |   Reconciliation: ${scaled.reconciliationNote}`,
  ];
  metaLines.forEach((line) => {
    pdf.text(line, 40, y);
    y += 15;
  });

  y += 8;
  pdf.setFontSize(11);
  pdf.setTextColor(11, 23, 64);
  pdf.text('1. Synchronized Master Formula & RMS Requisition Quantities', 40, y);
  y += 16;

  pdf.setFontSize(9);
  pdf.setTextColor(30, 41, 59);
  scaled.ingredients.forEach((ing, idx) => {
    if (y > 760) {
      pdf.addPage();
      y = 44;
    }
    pdf.text(
      `${idx + 1}. ${ing.name} (${ing.role}) — ${ing.scaledQty.toFixed(3)} ${ing.unit}  [Claim: ${ing.labelClaimPerUnit}]`,
      44,
      y,
    );
    y += 14;
  });

  y += 10;
  pdf.setFontSize(11);
  pdf.setTextColor(11, 23, 64);
  pdf.text('2. Manufacturing & Line Clearance Stages', 40, y);
  y += 16;

  pdf.setFontSize(9);
  pdf.setTextColor(30, 41, 59);
  stages.forEach((st, idx) => {
    if (y > 760) {
      pdf.addPage();
      y = 44;
    }
    pdf.text(`${idx + 1}. ${st} — Line Clearance QA: ____________  Date: ____________  Time: ______`, 44, y);
    y += 14;
  });

  y += 10;
  pdf.setFontSize(11);
  pdf.setTextColor(11, 23, 64);
  pdf.text('3. Manual Review Checklist', 40, y);
  y += 16;

  pdf.setFontSize(9);
  pdf.setTextColor(30, 41, 59);
  scaled.manualReviewChecklist.forEach((item) => {
    if (y > 760) {
      pdf.addPage();
      y = 44;
    }
    const split = pdf.splitTextToSize(`[ ] ${item}`, 500) as string[];
    pdf.text(split, 44, y);
    y += split.length * 12 + 4;
  });

  const safeName = template.productName.replace(/[^a-zA-Z0-9]+/g, '_');
  pdf.save(`BMR_for_${safeName}_${scaled.targetBatchSize}_${scaled.targetBatchUnit}_DRAFT.pdf`);
}

export function downloadSopPdf(sop: QaSop): void {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  let y = 44;

  pdf.setFontSize(10);
  pdf.setTextColor(sop.status === 'Approved' ? 21 : 185, sop.status === 'Approved' ? 128 : 28, sop.status === 'Approved' ? 61 : 28);
  pdf.text(
    sop.status === 'Approved' ? 'CONTROLLED QA COPY — SINDHCO NUTRACEUTICALS' : 'DRAFT SOP — PENDING QA APPROVAL',
    297,
    y,
    { align: 'center' },
  );
  y += 22;

  pdf.setFontSize(14);
  pdf.setTextColor(11, 23, 64);
  pdf.text(`${sop.sopNumber} — ${sop.title}`, 40, y);
  y += 18;

  pdf.setFontSize(9.5);
  pdf.setTextColor(51, 65, 85);
  pdf.text(
    `Department: ${sop.department} | Version: ${sop.version} | Status: ${sop.status} | Effective: ${sop.effectiveDate} | Review: ${sop.reviewDate}`,
    40,
    y,
  );
  y += 20;

  sop.sections.forEach((sec) => {
    if (y > 740) {
      pdf.addPage();
      y = 44;
    }
    pdf.setFontSize(11);
    pdf.setTextColor(11, 23, 64);
    pdf.text(sec.heading, 40, y);
    y += 14;

    pdf.setFontSize(9.5);
    pdf.setTextColor(30, 41, 59);
    const wrapped = pdf.splitTextToSize(sec.content, 510) as string[];
    wrapped.forEach((line) => {
      if (y > 765) {
        pdf.addPage();
        y = 44;
      }
      pdf.text(line, 44, y);
      y += 13;
    });
    y += 8;
  });

  if (sop.approvedBy) {
    pdf.setFontSize(9.5);
    pdf.text(`QA Approved By: ${sop.approvedBy} (${sop.approvedDate || sop.effectiveDate})`, 40, Math.min(y + 12, 780));
  }

  const safeSop = sop.sopNumber.replace(/[^a-zA-Z0-9]+/g, '_');
  pdf.save(`${safeSop}.pdf`);
}

export async function downloadDocxFromApi(
  endpoint: string,
  payload: unknown,
  idToken: string,
  fallbackFileName: string,
): Promise<void> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || 'Failed to generate Word document');
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const fileName = match ? match[1] : fallbackFileName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
