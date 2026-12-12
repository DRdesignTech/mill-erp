import { createAsyncThunk } from '@reduxjs/toolkit';
import { addActivityLog, addNotification, pushToast, resetDemoAction } from '@/store/actions';
import { addApprovedPurchasesBatch, updateExcelImport, updatePurchaseStatus } from '@/store/slices/purchasesSlice';
import { updatePickupRecord } from '@/store/slices/pickupsSlice';
import { updateInvoiceStatus, updateReceiptStatus, updatePaymentStatus, updateExpenseStatus } from '@/store/slices/salesFinanceSlice';
import { updateBankRowMatch } from '@/store/slices/accountingSlice';
import { generateId, delay } from '@/services/apiClient';
import { toPaise, convertToKg } from '@/utils/formatters';

function actorMeta(getState) {
  const user = getState().auth.currentUser;
  return {
    userId: user?.id || 'usr-ow',
    userName: user?.name || 'System User',
    roleCode: user?.roleCode || 'OW',
  };
}

export const approveImportRowsThunk = createAsyncThunk(
  'app/approveImportRows',
  async ({ importId, rowIds }, { dispatch, getState }) => {
    await delay(280);
    const state = getState();
    const imp = state.purchases.excelImports.find((i) => i.id === importId);
    if (!imp) throw new Error('Import batch not found');

    const vendors = Object.values(state.masters.vendors.entities);
    const products = Object.values(state.masters.products.entities);
    const bagWeightKg = state.admin?.companySettings?.bagWeightKg || 50;
    const actor = actorMeta(getState);
    const nowIso = new Date().toISOString();

    const approvedPurchases = [];
    const updatedRows = imp.rows.map((r) => {
      if (!rowIds.includes(r.id) || r.status !== 'Valid') return r;

      const vendor =
        vendors.find((v) => v.name.toLowerCase() === (r.vendorName || '').trim().toLowerCase()) ||
        vendors.find((v) => v.id === imp.vendorId) ||
        vendors[0];
      const product =
        products.find((p) => p.name.toLowerCase() === (r.productName || '').trim().toLowerCase()) || products[0];

      const qty = Number(r.quantity) || 1;
      const unit = r.unit || 'Quintal';
      const weightKg = Number(r.weightKg) || convertToKg(qty, unit, bagWeightKg);
      const ratePaise = toPaise(r.rate);
      const linesTotalPaise = toPaise(r.totalAmount) || Math.round(qty * ratePaise);
      const commissionPaise = toPaise(r.commission || 0);
      const transportPaise = toPaise(r.transportation || 0);
      const otherExpensesPaise = toPaise(r.otherExpenses || 0);
      const chargesTotalPaise = commissionPaise + transportPaise + otherExpensesPaise;
      const finalAmountPaise = toPaise(r.netAmount) || linesTotalPaise + chargesTotalPaise;

      approvedPurchases.push({
        id: generateId('pur'),
        date: r.purchaseDate,
        dueDate: r.purchaseDate,
        vendorId: vendor.id,
        source: 'Excel',
        uploadId: imp.id,
        lines: [
          {
            id: generateId('pl'),
            productId: product.id,
            category: product.category,
            productName: product.name,
            quantity: qty,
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
        finalAmountPaise,
        status: 'Approved',
        paymentStatus: 'Unpaid',
        remarks: `Auto-created from Excel upload ${imp.fileName} (Row #${r.rowNo})`,
        billAttachment: { name: imp.fileName, size: imp.fileSize, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', uploadedAt: nowIso },
        createdBy: imp.uploadedBy || actor.userId,
        createdAt: imp.uploadedAt || nowIso,
        approvedBy: actor.userId,
        approvedAt: nowIso,
      });

      return { ...r, status: 'Approved' };
    });

    if (approvedPurchases.length === 0) {
      throw new Error('No valid rows selected for approval');
    }

    const remainingPending = updatedRows.some((r) => r.status === 'Valid' || r.status === 'Error' || r.status === 'Duplicate');
    dispatch(addApprovedPurchasesBatch(approvedPurchases));
    dispatch(
      updateExcelImport({
        id: imp.id,
        rows: updatedRows,
        status: remainingPending ? 'Ready for Review' : 'Completed',
      })
    );
    dispatch(
      addActivityLog({
        ...actor,
        module: 'Excel Import',
        action: 'Approved',
        details: `Approved ${approvedPurchases.length} purchase rows from ${imp.fileName}`,
      })
    );
    dispatch(
      addNotification({
        type: 'Purchase Approval',
        title: 'Excel rows converted to purchases',
        message: `${approvedPurchases.length} purchase voucher(s) created from ${imp.fileName}.`,
        route: '/purchases',
        roles: ['OW', 'PM', 'AC', 'SM'],
      })
    );
    dispatch(pushToast({ type: 'success', title: 'Import Approved', message: `${approvedPurchases.length} purchase entries created.` }));
    return approvedPurchases.length;
  }
);

export const approvePurchaseThunk = createAsyncThunk('app/approvePurchase', async (id, { dispatch, getState }) => {
  await delay(240);
  const actor = actorMeta(getState);
  const purchase = getState().purchases.purchases.find((p) => p.id === id);
  dispatch(updatePurchaseStatus({ id, status: 'Approved', approvedBy: actor.userId, approvedAt: new Date().toISOString() }));
  dispatch(
    addActivityLog({
      ...actor,
      module: 'Purchase',
      action: 'Approved',
      details: `Approved purchase ${purchase?.voucherNumber || id}`,
    })
  );
  dispatch(pushToast({ type: 'success', title: 'Purchase Approved', message: `${purchase?.voucherNumber || 'Purchase'} approved & posted to ledger.` }));
});

export const rejectPurchaseThunk = createAsyncThunk('app/rejectPurchase', async ({ id, reason }, { dispatch, getState }) => {
  await delay(240);
  const actor = actorMeta(getState);
  const purchase = getState().purchases.purchases.find((p) => p.id === id);
  dispatch(updatePurchaseStatus({ id, status: 'Rejected', rejectReason: reason }));
  dispatch(
    addActivityLog({
      ...actor,
      module: 'Purchase',
      action: 'Rejected',
      details: `Rejected purchase ${purchase?.voucherNumber || id}: ${reason}`,
    })
  );
  dispatch(pushToast({ type: 'warning', title: 'Purchase Rejected', message: `${purchase?.voucherNumber || 'Purchase'} marked as Rejected.` }));
});

export const cancelPurchaseThunk = createAsyncThunk('app/cancelPurchase', async ({ id, reason }, { dispatch, getState }) => {
  await delay(260);
  const actor = actorMeta(getState);
  const purchase = getState().purchases.purchases.find((p) => p.id === id);
  dispatch(updatePurchaseStatus({ id, status: 'Cancelled', cancelReason: reason }));
  dispatch(
    addActivityLog({
      ...actor,
      module: 'Purchase',
      action: 'Cancelled',
      details: `Cancelled purchase ${purchase?.voucherNumber || id}: ${reason}`,
    })
  );
  dispatch(pushToast({ type: 'info', title: 'Purchase Cancelled', message: `${purchase?.voucherNumber || 'Purchase'} cancelled and ledger reversed.` }));
});

export const markPickupDeliveredThunk = createAsyncThunk(
  'app/markPickupDelivered',
  async ({ id, actualWeightKg, weighbridgeSlip, remarks }, { dispatch, getState }) => {
    await delay(260);
    const actor = actorMeta(getState);
    const pkp = getState().pickups.pickups.find((p) => p.id === id);
    const nowIso = new Date().toISOString();
    dispatch(
      updatePickupRecord({
        id,
        status: 'Delivered',
        actualWeightKg: Number(actualWeightKg),
        deliveredAt: nowIso,
        weighbridgeSlip: weighbridgeSlip || pkp?.weighbridgeSlip,
        remarks: remarks ?? pkp?.remarks,
      })
    );
    dispatch(
      addActivityLog({
        ...actor,
        module: 'Pickup',
        action: 'Delivered',
        details: `Delivered ${pkp?.pickupNumber || id} (${Number(actualWeightKg).toFixed(3)} KG) to ${pkp?.deliveryLocation || 'godown'}`,
      })
    );
    dispatch(
      addNotification({
        type: 'Material Received',
        title: 'Material received at mill',
        message: `${pkp?.pickupNumber || 'Pickup'} delivered — ${Number(actualWeightKg).toFixed(3)} KG added to stock.`,
        route: `/pickups/${id}`,
        roles: ['OW', 'PM', 'PE', 'SM'],
      })
    );
    dispatch(pushToast({ type: 'success', title: 'Delivery Recorded', message: `Stock increased by ${Number(actualWeightKg).toFixed(3)} KG.` }));
  }
);

export const cancelInvoiceThunk = createAsyncThunk('app/cancelInvoice', async ({ id, reason }, { dispatch, getState }) => {
  await delay(240);
  const actor = actorMeta(getState);
  const inv = getState().salesFinance.invoices.find((i) => i.id === id);
  dispatch(updateInvoiceStatus({ id, status: 'Cancelled', cancelReason: reason }));
  dispatch(addActivityLog({ ...actor, module: 'Sales Invoice', action: 'Cancelled', details: `Cancelled ${inv?.invoiceNumber || id}: ${reason}` }));
  dispatch(pushToast({ type: 'info', title: 'Invoice Cancelled', message: `${inv?.invoiceNumber || 'Invoice'} cancelled & stock/ledger reversed.` }));
});

export const approveReceiptThunk = createAsyncThunk('app/approveReceipt', async (id, { dispatch, getState }) => {
  await delay(240);
  const actor = actorMeta(getState);
  const rct = getState().salesFinance.receipts.find((r) => r.id === id);
  dispatch(updateReceiptStatus({ id, status: 'Approved', approvedBy: actor.userId, approvedAt: new Date().toISOString() }));
  dispatch(addActivityLog({ ...actor, module: 'Receipt', action: 'Approved', details: `Approved receipt ${rct?.receiptNumber || id}` }));
  dispatch(pushToast({ type: 'success', title: 'Receipt Approved', message: `${rct?.receiptNumber || 'Receipt'} approved & customer balance updated.` }));
});

export const cancelReceiptThunk = createAsyncThunk('app/cancelReceipt', async ({ id, reason }, { dispatch, getState }) => {
  await delay(240);
  const actor = actorMeta(getState);
  const rct = getState().salesFinance.receipts.find((r) => r.id === id);
  dispatch(updateReceiptStatus({ id, status: 'Cancelled', cancelReason: reason }));
  dispatch(addActivityLog({ ...actor, module: 'Receipt', action: 'Cancelled', details: `Cancelled ${rct?.receiptNumber || id}: ${reason}` }));
  dispatch(pushToast({ type: 'info', title: 'Receipt Cancelled', message: `${rct?.receiptNumber || 'Receipt'} cancelled.` }));
});

export const approvePaymentThunk = createAsyncThunk('app/approvePayment', async (id, { dispatch, getState }) => {
  await delay(240);
  const actor = actorMeta(getState);
  const pay = getState().salesFinance.payments.find((p) => p.id === id);
  dispatch(updatePaymentStatus({ id, status: 'Approved', approvedBy: actor.userId, approvedAt: new Date().toISOString() }));
  dispatch(addActivityLog({ ...actor, module: 'Payment', action: 'Approved', details: `Approved payment ${pay?.voucherNumber || id}` }));
  dispatch(pushToast({ type: 'success', title: 'Payment Approved', message: `${pay?.voucherNumber || 'Payment'} approved.` }));
});

export const cancelPaymentThunk = createAsyncThunk('app/cancelPayment', async ({ id, reason }, { dispatch, getState }) => {
  await delay(240);
  const actor = actorMeta(getState);
  const pay = getState().salesFinance.payments.find((p) => p.id === id);
  dispatch(updatePaymentStatus({ id, status: 'Cancelled', cancelReason: reason }));
  dispatch(addActivityLog({ ...actor, module: 'Payment', action: 'Cancelled', details: `Cancelled ${pay?.voucherNumber || id}: ${reason}` }));
  dispatch(pushToast({ type: 'info', title: 'Payment Cancelled', message: `${pay?.voucherNumber || 'Payment'} cancelled.` }));
});

export const approveExpenseThunk = createAsyncThunk('app/approveExpense', async (id, { dispatch, getState }) => {
  await delay(240);
  const actor = actorMeta(getState);
  const exp = getState().salesFinance.expenses.find((e) => e.id === id);
  dispatch(updateExpenseStatus({ id, status: 'Approved', approvedBy: actor.userId }));
  dispatch(addActivityLog({ ...actor, module: 'Expense', action: 'Approved', details: `Approved expense ${exp?.voucherNumber || id}` }));
  dispatch(pushToast({ type: 'success', title: 'Expense Approved', message: `${exp?.voucherNumber || 'Expense'} approved.` }));
});

export const approveBankMatchThunk = createAsyncThunk(
  'app/approveBankMatch',
  async ({ statementId, rowId, matchedType, matchedId, matchedVoucherNumber, suggestedPartyName }, { dispatch, getState }) => {
    await delay(260);
    const actor = actorMeta(getState);
    dispatch(
      updateBankRowMatch({
        statementId,
        rowId,
        patch: {
          status: 'Matched',
          matchedType,
          matchedId,
          matchedVoucherNumber,
          suggestedPartyName,
          matchReason: `Reconciled & approved by ${actor.userName}`,
        },
      })
    );

    if (matchedType === 'receipt' && matchedId) {
      const rct = getState().salesFinance.receipts.find((r) => r.id === matchedId);
      if (rct) {
        dispatch(
          updateReceiptStatus({
            id: rct.id,
            status: 'Approved',
            reconciled: true,
            approvedBy: rct.approvedBy || actor.userId,
            approvedAt: rct.approvedAt || new Date().toISOString(),
          })
        );
      }
    } else if (matchedType === 'payment' && matchedId) {
      dispatch(updatePaymentStatus({ id: matchedId, reconciled: true }));
    } else if (matchedType === 'invoice' && matchedId) {
      // Also mark any matching receipt on that invoice as reconciled
      const matchingRct = getState().salesFinance.receipts.find((r) => r.invoiceId === matchedId && r.status !== 'Cancelled');
      if (matchingRct) {
        dispatch(
          updateReceiptStatus({
            id: matchingRct.id,
            status: 'Approved',
            reconciled: true,
            approvedBy: matchingRct.approvedBy || actor.userId,
            approvedAt: matchingRct.approvedAt || new Date().toISOString(),
          })
        );
      }
    }

    dispatch(
      addActivityLog({
        ...actor,
        module: 'Bank Reconciliation',
        action: 'Matched',
        details: `Approved bank match with ${matchedVoucherNumber || matchedId}`,
      })
    );
    dispatch(pushToast({ type: 'success', title: 'Bank Match Approved', message: `Matched against ${matchedVoucherNumber}.` }));
  }
);

export function resetAllDemoData(dispatch) {
  try {
    localStorage.removeItem('mill_erp_state_v1');
  } catch {
    // ignore storage errors
  }
  dispatch(resetDemoAction());
}
