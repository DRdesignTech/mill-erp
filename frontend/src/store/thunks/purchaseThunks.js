import { createAsyncThunk } from '@reduxjs/toolkit';
import { getActorMeta } from '@/store/thunks/actorHelper';
import { generateId, delay } from '@/services/apiClient';
import { toPaise, convertToKg } from '@/utils/formatters';

function buildPurchaseFromRow(row, imp, state, actorId, nowIso) {
  const vendors = Object.values(state.masters.vendors.entities);
  const products = Object.values(state.masters.products.entities);
  const bagWeightKg = state.admin?.companySettings?.bagWeightKg || 50;

  const vendorName = (row.vendorName || '').trim().toLowerCase();
  const vendor =
    vendors.find((v) => v.name.toLowerCase() === vendorName) ||
    vendors.find((v) => v.id === imp.vendorId) ||
    vendors[0];

  const productName = (row.productName || '').trim().toLowerCase();
  const product = products.find((p) => p.name.toLowerCase() === productName) || products[0];

  const quantity = Number(row.quantity) || 1;
  const unit = row.unit || 'Quintal';
  const weightKg = Number(row.weightKg) || convertToKg(quantity, unit, bagWeightKg);
  const ratePaise = toPaise(row.rate);
  const linesTotalPaise = toPaise(row.totalAmount) || Math.round(quantity * ratePaise);
  const commissionPaise = toPaise(row.commission || 0);
  const transportPaise = toPaise(row.transportation || 0);
  const otherExpensesPaise = toPaise(row.otherExpenses || 0);
  const chargesTotalPaise = commissionPaise + transportPaise + otherExpensesPaise;

  return {
    id: generateId('pur'),
    date: row.purchaseDate,
    dueDate: row.purchaseDate,
    vendorId: vendor.id,
    source: 'Excel',
    uploadId: imp.id,
    lines: [
      {
        id: generateId('pl'),
        productId: product.id,
        category: product.category,
        productName: product.name,
        quantity,
        unit,
        weightKg,
        ratePaise,
        amountPaise: linesTotalPaise,
      },
    ],
    linesTotalPaise,
    loadingPaise: 0,
    transportPaise,
    labourPaise: 0,
    commissionPaise,
    otherExpensesPaise,
    chargesTotalPaise,
    finalAmountPaise: toPaise(row.netAmount) || linesTotalPaise + chargesTotalPaise,
    status: 'Approved',
    paymentStatus: 'Unpaid',
    remarks: `Auto-created from Excel upload ${imp.fileName} (Row #${row.rowNo})`,
    billAttachment: {
      name: imp.fileName,
      size: imp.fileSize,
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      uploadedAt: nowIso,
    },
    createdBy: imp.uploadedBy || actorId,
    createdAt: imp.uploadedAt || nowIso,
    approvedBy: actorId,
    approvedAt: nowIso,
  };
}

export const approveImportRowsThunk = createAsyncThunk(
  'purchases/approveImportRows',
  async ({ importId, rowIds }, { getState, rejectWithValue }) => {
    try {
      await delay(280);
      const state = getState();
      const imp = state.purchases.excelImports.find((item) => item.id === importId);
      if (!imp) return rejectWithValue('Import batch not found');

      const actor = getActorMeta(getState);
      const nowIso = new Date().toISOString();
      const approvedPurchases = [];

      const updatedRows = imp.rows.map((row) => {
        if (!rowIds.includes(row.id) || row.status !== 'Valid') return row;
        approvedPurchases.push(buildPurchaseFromRow(row, imp, state, actor.userId, nowIso));
        return { ...row, status: 'Approved' };
      });

      if (approvedPurchases.length === 0) {
        return rejectWithValue('No valid rows selected for approval');
      }

      const hasPendingRows = updatedRows.some((r) => ['Valid', 'Error', 'Duplicate'].includes(r.status));
      const count = approvedPurchases.length;

      return {
        importId: imp.id,
        updatedRows,
        importStatus: hasPendingRows ? 'Ready for Review' : 'Completed',
        approvedPurchases,
        metaFeedback: {
          activityLog: { ...actor, module: 'Excel Import', action: 'Approved', details: `Approved ${count} purchase rows from ${imp.fileName}` },
          notification: {
            type: 'Purchase Approval',
            title: 'Excel rows converted to purchases',
            message: `${count} purchase voucher(s) created from ${imp.fileName}.`,
            route: '/purchases',
            roles: ['OW', 'PM', 'AC', 'SM'],
          },
          toast: { type: 'success', title: 'Import Approved', message: `${count} purchase entries created.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to approve import rows');
    }
  }
);

export const approvePurchaseThunk = createAsyncThunk(
  'purchases/approve',
  async (id, { getState, rejectWithValue }) => {
    try {
      await delay(240);
      const actor = getActorMeta(getState);
      const purchase = getState().purchases.purchases.find((p) => p.id === id);
      const label = purchase?.voucherNumber || 'Purchase';
      return {
        id,
        status: 'Approved',
        approvedBy: actor.userId,
        approvedAt: new Date().toISOString(),
        metaFeedback: {
          activityLog: { ...actor, module: 'Purchase', action: 'Approved', details: `Approved purchase ${purchase?.voucherNumber || id}` },
          toast: { type: 'success', title: 'Purchase Approved', message: `${label} approved & posted to ledger.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to approve purchase');
    }
  }
);

export const rejectPurchaseThunk = createAsyncThunk(
  'purchases/reject',
  async ({ id, reason }, { getState, rejectWithValue }) => {
    try {
      await delay(240);
      const actor = getActorMeta(getState);
      const purchase = getState().purchases.purchases.find((p) => p.id === id);
      const label = purchase?.voucherNumber || 'Purchase';
      return {
        id,
        status: 'Rejected',
        rejectReason: reason,
        metaFeedback: {
          activityLog: { ...actor, module: 'Purchase', action: 'Rejected', details: `Rejected purchase ${purchase?.voucherNumber || id}: ${reason}` },
          toast: { type: 'warning', title: 'Purchase Rejected', message: `${label} marked as Rejected.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to reject purchase');
    }
  }
);

export const cancelPurchaseThunk = createAsyncThunk(
  'purchases/cancel',
  async ({ id, reason }, { getState, rejectWithValue }) => {
    try {
      await delay(260);
      const actor = getActorMeta(getState);
      const purchase = getState().purchases.purchases.find((p) => p.id === id);
      const label = purchase?.voucherNumber || 'Purchase';
      return {
        id,
        status: 'Cancelled',
        cancelReason: reason,
        metaFeedback: {
          activityLog: { ...actor, module: 'Purchase', action: 'Cancelled', details: `Cancelled purchase ${purchase?.voucherNumber || id}: ${reason}` },
          toast: { type: 'info', title: 'Purchase Cancelled', message: `${label} cancelled and ledger reversed.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to cancel purchase');
    }
  }
);
