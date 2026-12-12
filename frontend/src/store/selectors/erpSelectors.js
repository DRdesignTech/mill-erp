import { createSelector } from '@reduxjs/toolkit';
import { computeStockBalances } from '@/utils/stock';
import {
  ACCOUNT_IDS,
  buildPurchaseJournal,
  buildInvoiceJournal,
  buildReceiptJournal,
  buildPaymentJournal,
  buildExpenseJournal,
  buildPurchaseReturnJournal,
  buildSalesNoteJournal,
} from '@/utils/accounting';
import { TODAY_ISO } from '@/utils/constants';

const selectVendorsMap = (state) => state.masters.vendors.entities;
const selectCustomersMap = (state) => state.masters.customers.entities;
const selectProductsMap = (state) => state.masters.products.entities;
const selectWarehousesMap = (state) => state.masters.warehouses.entities;
const selectPurchases = (state) => state.purchases.purchases;
const selectPurchaseReturns = (state) => state.purchases.purchaseReturns;
const selectExcelImports = (state) => state.purchases.excelImports;
const selectPickups = (state) => state.pickups.pickups;
const selectOpeningStock = (state) => state.inventory.openingStock;
const selectStockMovements = (state) => state.inventory.stockMovements;
const selectProductionBatches = (state) => state.inventory.productionBatches;
const selectInvoices = (state) => state.salesFinance.invoices;
const selectSalesNotes = (state) => state.salesFinance.salesNotes;
const selectReceipts = (state) => state.salesFinance.receipts;
const selectPayments = (state) => state.salesFinance.payments;
const selectExpenses = (state) => state.salesFinance.expenses;
const selectAccounts = (state) => state.accounting.accounts;
const selectJournalVouchers = (state) => state.accounting.journalVouchers;
const selectBankStatements = (state) => state.accounting.bankStatements;
const selectBagWeight = (state) => state.admin?.companySettings?.bagWeightKg || 50;

export const selectStockData = createSelector(
  [
    selectProductsMap,
    selectWarehousesMap,
    selectOpeningStock,
    selectPickups,
    selectInvoices,
    selectStockMovements,
    selectPurchaseReturns,
    selectSalesNotes,
    selectProductionBatches,
    selectBagWeight,
  ],
  (productsMap, warehousesMap, openingStock, pickups, invoices, stockMovements, purchaseReturns, salesNotes, productionBatches, bagWeightKg) =>
    computeStockBalances({
      products: Object.values(productsMap),
      warehouses: Object.values(warehousesMap),
      openingStock,
      pickups,
      invoices,
      stockMovements,
      purchaseReturns,
      salesNotes,
      productionBatches,
      bagWeightKg,
    })
);

export const selectInvoiceBalances = createSelector([selectInvoices, selectReceipts], (invoices, receipts) => {
  const map = {};
  invoices.forEach((inv) => {
    const receivedPaise = receipts
      .filter((r) => r.invoiceId === inv.id && r.status === 'Approved')
      .reduce((s, r) => s + (Number(r.amountPaise) || 0), 0);
    const grandTotalPaise = Number(inv.grandTotalPaise) || 0;
    const balancePaise = Math.max(0, grandTotalPaise - receivedPaise);
    const isOverdue =
      inv.status !== 'Paid' &&
      inv.status !== 'Draft' &&
      inv.status !== 'Cancelled' &&
      balancePaise > 0 &&
      inv.dueDate < TODAY_ISO;
    map[inv.id] = { receivedPaise, balancePaise, isOverdue };
  });
  return map;
});

export const selectVendorBalances = createSelector(
  [selectVendorsMap, selectPurchases, selectPayments, selectPurchaseReturns, selectSalesNotes],
  (vendorsMap, purchases, payments, purchaseReturns, salesNotes) => {
    const map = {};
    Object.values(vendorsMap).forEach((v) => {
      map[v.id] = {
        openingPaise: Number(v.openingBalancePaise) || 0,
        purchasedPaise: 0,
        paidPaise: 0,
        returnsPaise: 0,
        balancePaise: Number(v.openingBalancePaise) || 0,
      };
    });

    purchases.forEach((p) => {
      if ((p.status === 'Approved' || p.status === 'Returned') && map[p.vendorId]) {
        map[p.vendorId].purchasedPaise += Number(p.finalAmountPaise) || 0;
      }
    });
    payments.forEach((pay) => {
      if (pay.status === 'Approved' && pay.partyType === 'vendor' && map[pay.partyId]) {
        map[pay.partyId].paidPaise += Number(pay.amountPaise) || 0;
      }
    });
    purchaseReturns.forEach((pr) => {
      if (pr.status === 'Approved' && map[pr.vendorId]) {
        map[pr.vendorId].returnsPaise += Number(pr.amountPaise) || 0;
      }
    });
    salesNotes.forEach((n) => {
      if (n.status === 'Approved' && n.partyType === 'vendor' && n.noteType === 'Debit Note' && map[n.partyId]) {
        map[n.partyId].returnsPaise += Number(n.amountPaise) || 0;
      }
    });

    Object.values(map).forEach((entry) => {
      entry.balancePaise = entry.openingPaise + entry.purchasedPaise - entry.paidPaise - entry.returnsPaise;
    });
    return map;
  }
);

export const selectCustomerBalances = createSelector(
  [selectCustomersMap, selectInvoices, selectReceipts, selectPayments, selectSalesNotes],
  (customersMap, invoices, receipts, payments, salesNotes) => {
    const map = {};
    Object.values(customersMap).forEach((c) => {
      map[c.id] = {
        openingPaise: Number(c.openingBalancePaise) || 0,
        invoicedPaise: 0,
        receivedPaise: 0,
        creditsPaise: 0,
        debitsPaise: 0,
        balancePaise: Number(c.openingBalancePaise) || 0,
      };
    });

    invoices.forEach((inv) => {
      if (inv.status !== 'Draft' && inv.status !== 'Cancelled' && map[inv.customerId]) {
        map[inv.customerId].invoicedPaise += Number(inv.grandTotalPaise) || 0;
      }
    });
    receipts.forEach((r) => {
      if (r.status === 'Approved' && map[r.customerId]) {
        map[r.customerId].receivedPaise += Number(r.amountPaise) || 0;
      }
    });
    payments.forEach((pay) => {
      if (pay.status === 'Approved' && pay.paymentType === 'Customer Refund' && map[pay.partyId]) {
        map[pay.partyId].debitsPaise += Number(pay.amountPaise) || 0;
      }
    });
    salesNotes.forEach((n) => {
      if (n.status === 'Approved' && n.partyType === 'customer' && map[n.partyId]) {
        if (n.noteType === 'Debit Note') map[n.partyId].debitsPaise += Number(n.amountPaise) || 0;
        else map[n.partyId].creditsPaise += Number(n.amountPaise) || 0;
      }
    });

    Object.values(map).forEach((entry) => {
      entry.balancePaise = entry.openingPaise + entry.invoicedPaise + entry.debitsPaise - entry.receivedPaise - entry.creditsPaise;
    });
    return map;
  }
);

export const selectAccountsMap = createSelector([selectAccounts], (accounts) => {
  const m = {};
  accounts.forEach((a) => {
    m[a.id] = a;
  });
  return m;
});

/** Master double-entry ledger derived dynamically from all approved transactions */
export const selectLedgerPostings = createSelector(
  [
    selectAccounts,
    selectAccountsMap,
    selectVendorsMap,
    selectCustomersMap,
    selectPurchases,
    selectPurchaseReturns,
    selectInvoices,
    selectSalesNotes,
    selectReceipts,
    selectPayments,
    selectExpenses,
    selectJournalVouchers,
  ],
  (
    accounts,
    accountsMap,
    vendorsMap,
    customersMap,
    purchases,
    purchaseReturns,
    invoices,
    salesNotes,
    receipts,
    payments,
    expenses,
    journalVouchers
  ) => {
    const postings = [];
    let openingNetCreditMinusDebit = 0;

    // 1. Account Opening Balances
    accounts.forEach((acc) => {
      const op = Number(acc.openingPaise) || 0;
      if (!op) return;
      const isDr = acc.normalBalance === 'Dr';
      const debitPaise = isDr ? op : 0;
      const creditPaise = isDr ? 0 : op;
      openingNetCreditMinusDebit += debitPaise - creditPaise;
      postings.push({
        id: `op-acc-${acc.id}`,
        date: '2026-04-01',
        voucherNumber: 'OPENING',
        voucherType: 'Opening',
        accountId: acc.id,
        accountName: acc.name,
        narration: 'Opening Balance FY 2026-27',
        debitPaise,
        creditPaise,
      });
    });

    // 2. Customer & Vendor Opening Balances
    Object.values(customersMap).forEach((c) => {
      const op = Number(c.openingBalancePaise) || 0;
      if (!op) return;
      openingNetCreditMinusDebit += op;
      postings.push({
        id: `op-cust-${c.id}`,
        date: '2026-04-01',
        voucherNumber: 'OPENING',
        voucherType: 'Opening',
        accountId: ACCOUNT_IDS.RECEIVABLE,
        accountName: `Accounts Receivable (${c.name})`,
        partyType: 'customer',
        partyId: c.id,
        partyName: c.name,
        narration: `Customer opening balance — ${c.name}`,
        debitPaise: op,
        creditPaise: 0,
      });
    });

    Object.values(vendorsMap).forEach((v) => {
      const op = Number(v.openingBalancePaise) || 0;
      if (!op) return;
      openingNetCreditMinusDebit -= op;
      postings.push({
        id: `op-vnd-${v.id}`,
        date: '2026-04-01',
        voucherNumber: 'OPENING',
        voucherType: 'Opening',
        accountId: ACCOUNT_IDS.PAYABLE,
        accountName: `Accounts Payable (${v.name})`,
        partyType: 'vendor',
        partyId: v.id,
        partyName: v.name,
        narration: `Vendor opening balance — ${v.name}`,
        debitPaise: 0,
        creditPaise: op,
      });
    });

    // Balancing entry in Opening Balance Equity so Trial Balance always starts balanced
    if (openingNetCreditMinusDebit !== 0) {
      postings.push({
        id: 'op-bal-equity',
        date: '2026-04-01',
        voucherNumber: 'OPENING',
        voucherType: 'Opening',
        accountId: ACCOUNT_IDS.OPENING_EQUITY,
        accountName: 'Opening Balance Equity',
        narration: 'Balancing opening equity offset',
        debitPaise: openingNetCreditMinusDebit < 0 ? Math.abs(openingNetCreditMinusDebit) : 0,
        creditPaise: openingNetCreditMinusDebit > 0 ? openingNetCreditMinusDebit : 0,
      });
    }

    const pushJournal = (date, voucherNumber, voucherType, narration, refType, refId, lines) => {
      lines.forEach((line, idx) => {
        postings.push({
          id: `${voucherNumber}-${idx}-${line.accountId}`,
          date,
          voucherNumber,
          voucherType,
          narration,
          refType,
          refId,
          ...line,
        });
      });
    };

    purchases.forEach((p) => {
      const vName = vendorsMap[p.vendorId]?.name || p.vendorId;
      pushJournal(p.date, p.voucherNumber, 'Purchase', `Purchase from ${vName}`, 'purchase', p.id, buildPurchaseJournal(p, vName));
    });

    purchaseReturns.forEach((pr) => {
      const vName = vendorsMap[pr.vendorId]?.name || pr.vendorId;
      pushJournal(pr.date, pr.returnNumber, 'Purchase Return', `Return to ${vName}`, 'purchaseReturn', pr.id, buildPurchaseReturnJournal(pr, vName));
    });

    invoices.forEach((inv) => {
      const cName = customersMap[inv.customerId]?.name || inv.customerId;
      pushJournal(inv.date, inv.invoiceNumber, 'Sales Invoice', `Sale to ${cName}`, 'invoice', inv.id, buildInvoiceJournal(inv, cName));
    });

    salesNotes.forEach((note) => {
      const partyName =
        note.partyType === 'vendor'
          ? vendorsMap[note.partyId]?.name || note.partyId
          : customersMap[note.partyId]?.name || note.partyId;
      pushJournal(note.date, note.noteNumber, note.noteType, note.reason || note.noteType, 'salesNote', note.id, buildSalesNoteJournal(note, partyName));
    });

    receipts.forEach((r) => {
      const cName = customersMap[r.customerId]?.name || r.customerId;
      pushJournal(r.date, r.receiptNumber, 'Receipt', `Receipt from ${cName} (${r.mode})`, 'receipt', r.id, buildReceiptJournal(r, cName, accountsMap));
    });

    payments.forEach((pay) => {
      const pName =
        pay.partyType === 'customer'
          ? customersMap[pay.partyId]?.name || pay.partyId
          : vendorsMap[pay.partyId]?.name || pay.partyId;
      pushJournal(pay.date, pay.voucherNumber, pay.paymentType || 'Payment', `${pay.paymentType} — ${pName}`, 'payment', pay.id, buildPaymentJournal(pay, pName, accountsMap));
    });

    expenses.forEach((exp) => {
      pushJournal(exp.date, exp.voucherNumber, 'Expense', `${exp.category} — ${exp.payeeName}`, 'expense', exp.id, buildExpenseJournal(exp, accountsMap));
    });

    journalVouchers.forEach((jv) => {
      if (jv.status !== 'Approved') return;
      const lines = (jv.lines || []).map((l) => ({
        accountId: l.accountId,
        accountName: accountsMap[l.accountId]?.name || l.accountId,
        debitPaise: Number(l.debitPaise) || 0,
        creditPaise: Number(l.creditPaise) || 0,
      }));
      pushJournal(jv.date, jv.voucherNumber, jv.voucherType, jv.narration, 'journal', jv.id, lines);
    });

    return postings.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
);

export const selectFinancialStatements = createSelector(
  [selectAccounts, selectLedgerPostings],
  (accounts, postings) => {
    const totalsByAcc = {};
    accounts.forEach((a) => {
      totalsByAcc[a.id] = { account: a, debitPaise: 0, creditPaise: 0 };
    });

    postings.forEach((p) => {
      if (!totalsByAcc[p.accountId]) {
        totalsByAcc[p.accountId] = {
          account: { id: p.accountId, code: '9999', name: p.accountName, group: 'Expenses', subGroup: 'Other', normalBalance: 'Dr' },
          debitPaise: 0,
          creditPaise: 0,
        };
      }
      totalsByAcc[p.accountId].debitPaise += Number(p.debitPaise) || 0;
      totalsByAcc[p.accountId].creditPaise += Number(p.creditPaise) || 0;
    });

    const trialRows = Object.values(totalsByAcc)
      .map((row) => {
        const net = row.debitPaise - row.creditPaise;
        return {
          ...row.account,
          totalDebitPaise: row.debitPaise,
          totalCreditPaise: row.creditPaise,
          closingDebitPaise: net > 0 ? net : 0,
          closingCreditPaise: net < 0 ? Math.abs(net) : 0,
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code));

    const sumDr = trialRows.reduce((s, r) => s + r.closingDebitPaise, 0);
    const sumCr = trialRows.reduce((s, r) => s + r.closingCreditPaise, 0);

    const incomeRows = trialRows.filter((r) => r.group === 'Income');
    const expenseRows = trialRows.filter((r) => r.group === 'Expenses');

    const totalIncomePaise = incomeRows.reduce((s, r) => s + (r.closingCreditPaise - r.closingDebitPaise), 0);
    const totalExpensePaise = expenseRows.reduce((s, r) => s + (r.closingDebitPaise - r.closingCreditPaise), 0);
    const netProfitPaise = totalIncomePaise - totalExpensePaise;

    const assetRows = trialRows.filter((r) => r.group === 'Assets');
    const liabilityRows = trialRows.filter((r) => r.group === 'Liabilities');
    const equityRows = trialRows.filter((r) => r.group === 'Equity');

    const totalAssetsPaise = assetRows.reduce((s, r) => s + (r.closingDebitPaise - r.closingCreditPaise), 0);
    const totalLiabilitiesPaise = liabilityRows.reduce((s, r) => s + (r.closingCreditPaise - r.closingDebitPaise), 0);
    const totalEquityBeforeProfitPaise = equityRows.reduce((s, r) => s + (r.closingCreditPaise - r.closingDebitPaise), 0);
    const totalLiabilitiesAndEquityPaise = totalLiabilitiesPaise + totalEquityBeforeProfitPaise + netProfitPaise;

    return {
      trialRows,
      sumDr,
      sumCr,
      isBalanced: sumDr === sumCr,
      incomeRows,
      expenseRows,
      totalIncomePaise,
      totalExpensePaise,
      netProfitPaise,
      assetRows,
      liabilityRows,
      equityRows,
      totalAssetsPaise,
      totalLiabilitiesPaise,
      totalEquityBeforeProfitPaise,
      totalLiabilitiesAndEquityPaise,
      balanceSheetTallies: totalAssetsPaise === totalLiabilitiesAndEquityPaise,
    };
  }
);

export const selectDashboardMetrics = createSelector(
  [
    selectPurchases,
    selectInvoices,
    selectReceipts,
    selectPayments,
    selectExpenses,
    selectPickups,
    selectCustomerBalances,
    selectVendorBalances,
    selectStockData,
    selectExcelImports,
  ],
  (purchases, invoices, receipts, payments, expenses, pickups, customerBalances, vendorBalances, stockData, excelImports) => {
    const approvedPurchases = purchases.filter((p) => p.status === 'Approved' || p.status === 'Returned');
    const activeInvoices = invoices.filter((i) => i.status !== 'Draft' && i.status !== 'Cancelled');

    const totalPurchasesPaise = approvedPurchases.reduce((s, p) => s + (Number(p.finalAmountPaise) || 0), 0);
    const totalSalesPaise = activeInvoices.reduce((s, i) => s + (Number(i.grandTotalPaise) || 0), 0);
    const customerOutstandingPaise = Object.values(customerBalances).reduce((s, b) => s + Math.max(0, b.balancePaise), 0);
    const vendorOutstandingPaise = Object.values(vendorBalances).reduce((s, b) => s + Math.max(0, b.balancePaise), 0);

    const todayPurchasesPaise = approvedPurchases.filter((p) => p.date === TODAY_ISO).reduce((s, p) => s + p.finalAmountPaise, 0);
    const todaySalesPaise = activeInvoices.filter((i) => i.date === TODAY_ISO).reduce((s, i) => s + i.grandTotalPaise, 0);
    const todayReceiptsPaise = receipts.filter((r) => r.status === 'Approved' && r.date === TODAY_ISO).reduce((s, r) => s + r.amountPaise, 0);
    const todayPaymentsPaise = payments.filter((p) => p.status === 'Approved' && p.date === TODAY_ISO).reduce((s, p) => s + p.amountPaise, 0);

    const totalStockKg = stockData.productStocks.reduce((s, p) => s + p.qtyKg, 0);
    const totalStockValuePaise = stockData.productStocks.reduce((s, p) => s + p.stockValuePaise, 0);
    const lowStockItems = stockData.productStocks.filter((p) => p.isLowStock);

    const pendingPickupsCount = pickups.filter((p) => p.status !== 'Delivered').length;
    const pendingPurchaseApprovalsCount = purchases.filter((p) => p.status === 'Pending Approval').length;
    const pendingReceiptApprovalsCount = receipts.filter((r) => r.status === 'Pending Approval').length;
    const pendingPaymentApprovalsCount = payments.filter((p) => p.status === 'Pending Approval').length;
    const pendingApprovalsTotal = pendingPurchaseApprovalsCount + pendingReceiptApprovalsCount + pendingPaymentApprovalsCount;
    const overdueInvoicesCount = activeInvoices.filter((i) => i.status !== 'Paid' && i.dueDate < TODAY_ISO).length;
    const pendingVendorPaymentsCount = approvedPurchases.filter((p) => p.paymentStatus === 'Overdue' || p.paymentStatus === 'Unpaid').length;
    const pendingImportsCount = excelImports.filter((imp) => imp.status === 'Needs Mapping' || imp.status === 'Ready for Review').length;

    // Monthly series (Jun..Dec 2026)
    const months = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
    const monthLabels = { '2026-06': 'Jun', '2026-07': 'Jul', '2026-08': 'Aug', '2026-09': 'Sep', '2026-10': 'Oct', '2026-11': 'Nov', '2026-12': 'Dec' };
    const monthlyChart = months.map((ym) => {
      const pur = approvedPurchases.filter((p) => p.date.startsWith(ym)).reduce((s, p) => s + p.finalAmountPaise, 0);
      const sal = activeInvoices.filter((i) => i.date.startsWith(ym)).reduce((s, i) => s + i.grandTotalPaise, 0);
      const exp = expenses.filter((e) => e.status === 'Approved' && e.date.startsWith(ym)).reduce((s, e) => s + e.amountPaise, 0);
      return {
        month: monthLabels[ym],
        purchases: Math.round(pur / 100),
        sales: Math.round(sal / 100),
        expenses: Math.round((pur + exp) / 100),
        income: Math.round(sal / 100),
      };
    });

    // Stock by category
    const catMap = {};
    stockData.productStocks.forEach((p) => {
      catMap[p.category] = (catMap[p.category] || 0) + p.qtyKg;
    });
    const stockByCategory = Object.entries(catMap).map(([category, qtyKg]) => ({
      category,
      qtyQuintals: Math.round((qtyKg / 100) * 10) / 10,
    }));

    return {
      totalPurchasesPaise,
      totalSalesPaise,
      customerOutstandingPaise,
      vendorOutstandingPaise,
      todayPurchasesPaise,
      todaySalesPaise,
      todayReceiptsPaise,
      todayPaymentsPaise,
      totalStockKg,
      totalStockValuePaise,
      lowStockItems,
      pendingPickupsCount,
      pendingPurchaseApprovalsCount,
      pendingApprovalsTotal,
      overdueInvoicesCount,
      pendingVendorPaymentsCount,
      pendingImportsCount,
      monthlyChart,
      stockByCategory,
    };
  }
);

export const selectAllDocuments = createSelector(
  [selectPurchases, selectExcelImports, selectPickups, selectInvoices, selectReceipts, selectPayments, selectExpenses, selectBankStatements],
  (purchases, excelImports, pickups, invoices, receipts, payments, expenses, bankStatements) => {
    const docs = [];

    excelImports.forEach((imp) => {
      docs.push({
        id: `doc-imp-${imp.id}`,
        docType: 'Excel Sheet',
        fileName: imp.fileName,
        size: imp.fileSize || 38000,
        date: (imp.uploadedAt || '').slice(0, 10),
        reference: imp.id.toUpperCase(),
        route: `/purchase-imports/${imp.id}/review`,
        sensitive: false,
      });
    });

    purchases.forEach((p) => {
      if (p.billAttachment) {
        docs.push({
          id: `doc-pur-${p.id}`,
          docType: 'Vendor Bill',
          fileName: p.billAttachment.name,
          size: p.billAttachment.size,
          date: p.date,
          reference: p.voucherNumber,
          route: `/purchases/${p.id}`,
          sensitive: false,
        });
      }
    });

    pickups.forEach((pkp) => {
      if (pkp.weighbridgeSlip) {
        docs.push({
          id: `doc-pkp-${pkp.id}`,
          docType: 'Weighbridge Slip',
          fileName: pkp.weighbridgeSlip.name,
          size: pkp.weighbridgeSlip.size,
          date: pkp.pickupDate,
          reference: pkp.pickupNumber,
          route: `/pickups/${pkp.id}`,
          sensitive: false,
        });
      }
    });

    invoices.forEach((inv) => {
      if (inv.status !== 'Draft') {
        docs.push({
          id: `doc-inv-${inv.id}`,
          docType: 'Sales Invoice',
          fileName: `${inv.invoiceNumber.replace(/\//g, '-')}.pdf`,
          size: 92400,
          date: inv.date,
          reference: inv.invoiceNumber,
          route: `/sales/invoices/${inv.id}`,
          sensitive: false,
        });
      }
    });

    receipts.forEach((r) => {
      (r.screenshots || []).forEach((s, idx) => {
        docs.push({
          id: `doc-rct-${r.id}-${idx}`,
          docType: 'Payment Screenshot',
          fileName: s.name,
          size: s.size,
          date: r.date,
          reference: r.receiptNumber,
          route: `/receipts/${r.id}`,
          dataUrl: s.dataUrl,
          sensitive: true,
        });
      });
    });

    payments.forEach((pay) => {
      if (pay.supportingDoc) {
        docs.push({
          id: `doc-pay-${pay.id}`,
          docType: 'Other',
          fileName: pay.supportingDoc.name,
          size: pay.supportingDoc.size,
          date: pay.date,
          reference: pay.voucherNumber,
          route: '/payments',
          sensitive: true,
        });
      }
    });

    expenses.forEach((exp) => {
      if (exp.supportingDoc) {
        docs.push({
          id: `doc-exp-${exp.id}`,
          docType: 'Other',
          fileName: exp.supportingDoc.name,
          size: exp.supportingDoc.size,
          date: exp.date,
          reference: exp.voucherNumber,
          route: '/expenses',
          sensitive: true,
        });
      }
    });

    bankStatements.forEach((stmt) => {
      docs.push({
        id: `doc-stmt-${stmt.id}`,
        docType: 'Bank Statement',
        fileName: stmt.fileName,
        size: 64000,
        date: (stmt.uploadedAt || '').slice(0, 10),
        reference: stmt.bankName,
        route: `/bank/reconcile/${stmt.id}`,
        sensitive: true,
      });
    });

    return docs.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
);
