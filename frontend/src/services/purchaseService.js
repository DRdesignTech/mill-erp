import { simulateApi, generateId } from '@/services/apiClient';
import { SAMPLE_EXCEL_FORMATS } from '@/dummyData/excelImports';
import { COLUMN_SYNONYMS } from '@/utils/constants';
import { validateImportRow } from '@/utils/validators';

export function autoMapHeaders(headers = []) {
  const mapping = {};
  headers.forEach((header) => {
    const clean = String(header || '').trim().toLowerCase();
    for (const [erpKey, synonyms] of Object.entries(COLUMN_SYNONYMS)) {
      if (!mapping[erpKey] && (synonyms.includes(clean) || clean === erpKey.toLowerCase())) {
        mapping[erpKey] = header;
      }
    }
  });
  return mapping;
}

export function extractRowsFromSample({ fileName, formatId, vendors = [], products = [], templates = [], existingPurchases = [] }) {
  const lower = String(fileName || '').toLowerCase();
  let format = SAMPLE_EXCEL_FORMATS.find((f) => f.id === formatId);
  if (!format) {
    if (lower.includes('narmada') || lower.includes('format_b')) format = SAMPLE_EXCEL_FORMATS[1];
    else if (lower.includes('vidarbha') || lower.includes('format_c')) format = SAMPLE_EXCEL_FORMATS[2];
    else format = SAMPLE_EXCEL_FORMATS[0];
  }

  const vendorId = format.suggestedVendorId;
  const savedTpl = templates.find((t) => t.vendorId === vendorId);
  const mapping = savedTpl ? { ...savedTpl.mapping } : autoMapHeaders(format.headers);

  const fingerprints = existingPurchases.map((p) => {
    const line = p.lines?.[0] || {};
    const vName = vendors.find((v) => v.id === p.vendorId)?.name || '';
    return `${p.date}|${vName.toLowerCase()}|${(line.productName || '').toLowerCase()}|${line.quantity}|${Math.round((line.ratePaise || 0) / 100)}`;
  });

  const rows = format.rows.map((cells, idx) => {
    const rowObj = {};
    format.headers.forEach((h, colIdx) => {
      rowObj[h] = cells[colIdx];
    });
    const getMapped = (key, fallback = '') => (mapping[key] ? rowObj[mapping[key]] : fallback);
    const rawRow = {
      id: generateId('row'),
      rowNo: idx + 1,
      purchaseDate: String(getMapped('purchaseDate', '')),
      vendorName: String(getMapped('vendorName', '')),
      productName: String(getMapped('productName', '')),
      quantity: Number(getMapped('quantity', 0)),
      unit: String(getMapped('unit', 'Quintal') || 'Quintal'),
      weightKg: Number(getMapped('weightKg', 0)) || Number(getMapped('quantity', 0)) * 100,
      rate: Number(getMapped('rate', 0)),
      totalAmount: Number(getMapped('totalAmount', 0)),
      commission: Number(getMapped('commission', 0)) || 0,
      transportation: Number(getMapped('transportation', 0)) || 0,
      otherExpenses: Number(getMapped('otherExpenses', 0)) || 0,
      netAmount: Number(getMapped('netAmount', 0)),
      rawCells: rowObj,
    };
    const { errors, status, fingerprint } = validateImportRow(rawRow, fingerprints, vendors, products);
    fingerprints.push(fingerprint);
    return { ...rawRow, errors, status };
  });

  return {
    formatId: format.id,
    vendorId,
    templateId: savedTpl?.id || null,
    headers: format.headers,
    previewRows: format.rows,
    mapping,
    rows,
  };
}

export const purchaseService = {
  savePurchase: (purchase) =>
    simulateApi(() => ({
      ...purchase,
      id: purchase.id || generateId('pur'),
    })),

  savePurchaseReturn: (ret) =>
    simulateApi(() => ({
      ...ret,
      id: ret.id || generateId('pr'),
    })),

  processExcelUpload: (payload) =>
    simulateApi(() => {
      const extracted = extractRowsFromSample(payload);
      return {
        id: generateId('imp'),
        fileName: payload.fileName,
        fileSize: payload.fileSize || 42500,
        uploadedBy: payload.uploadedBy,
        uploadedAt: new Date().toISOString(),
        status: extracted.templateId ? 'Ready for Review' : 'Needs Mapping',
        ...extracted,
      };
    }, 380),

  saveMappingTemplate: (tpl) =>
    simulateApi(() => ({
      ...tpl,
      id: tpl.id || generateId('tpl'),
      updatedAt: new Date().toISOString(),
    })),
};
