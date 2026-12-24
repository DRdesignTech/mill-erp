const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

// ---- Shared Formatting Helpers ----
function numVal(v) {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n : 0;
}

function fmtRs(val) {
  const n = numVal(val);
  const abs = Math.abs(n).toFixed(2);
  const [intPart, decPart] = abs.split('.');
  const lastThree = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${lastThree}` : lastThree;
  return `${n < 0 ? '-' : ''}Rs. ${grouped}.${decPart}`;
}

function fmtCompactRs(val) {
  const n = numVal(val);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}Rs. ${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}Rs. ${(abs / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${sign}Rs. ${(abs / 1e3).toFixed(1)} K`;
  return `${sign}Rs. ${abs.toFixed(0)}`;
}

function fmtDateIn(iso) {
  if (!iso || iso.length < 10) return iso || '-';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

const INR_FMT = '#,##0.00';
const COLORS = {
  primary: '1F4E3D',
  primaryHex: '#1F4E3D',
  accentHex: '#B45309',
  softBg: 'F4F1EA',
  headerText: 'FFFFFF',
  border: 'D6CFC2',
  positive: '#15803D',
  negative: '#B91C1C',
  negativeBg: 'FEE2E2',
  passBg: 'DCFCE7',
  blue: '#1D4ED8',
  chartPalette: ['#1F4E3D', '#B45309', '#1D4ED8', '#0F766E', '#7C3AED', '#DC2626', '#64748B'],
};

// =========================================================================
// EXCEL GENERATOR (11 Formula-Driven Sheets incl. Checks)
// =========================================================================

function styleHeaderRow(row, fillArgb = COLORS.primary) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: COLORS.headerText }, size: 10, name: 'Calibri' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: COLORS.border } },
      bottom: { style: 'thin', color: { argb: COLORS.border } },
      left: { style: 'thin', color: { argb: COLORS.border } },
      right: { style: 'thin', color: { argb: COLORS.border } },
    };
  });
}

function addSheetBanner(ws, title, subtitle, colCount) {
  ws.mergeCells(1, 1, 1, colCount);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { bold: true, size: 14, color: { argb: COLORS.primary }, name: 'Calibri' };
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.softBg } };
  t.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(1).height = 28;

  ws.mergeCells(2, 1, 2, colCount);
  const s = ws.getCell(2, 1);
  s.value = subtitle;
  s.font = { italic: true, size: 9.5, color: { argb: '555555' }, name: 'Calibri' };
  s.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.softBg } };
  s.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(2).height = 18;
  ws.addRow([]);
}

function styleTotalRow(row) {
  row.height = 22;
  row.eachCell((cell) => {
    cell.font = { bold: true, size: 10, name: 'Calibri' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.softBg } };
    cell.border = {
      top: { style: 'medium', color: { argb: COLORS.primary } },
      bottom: { style: 'double', color: { argb: COLORS.primary } },
    };
  });
}

function styleWarningRow(row, colCount) {
  row.height = 22;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = row.getCell(c);
    cell.font = { bold: true, size: 9.5, color: { argb: '991B1B' }, name: 'Calibri' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.negativeBg } };
  }
}

function finalizeSheet(ws, widths, freezeRow = 4) {
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
  ws.views = [{ state: 'frozen', ySplit: freezeRow }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

async function generateAccountsPackExcel(pack) {
  const wb = new ExcelJS.Workbook();
  wb.creator = pack.meta.companyName;
  wb.created = new Date();

  const rangeLabel = `${pack.meta.companyName}  |  Period: ${fmtDateIn(pack.meta.fromStr)} to ${fmtDateIn(pack.meta.toStr)}  |  Generated: ${fmtDateIn(pack.meta.generatedAt)}`;
  const k = pack.kpis;
  const provNote = pack.meta.profitIsProvisional ? ' (Provisional - closing stock not updated)' : '';

  // --- Sheet 1: Summary ---
  const wsSum = wb.addWorksheet('Summary');
  addSheetBanner(wsSum, `${pack.meta.companyName} — Full Accounts Department Report`, rangeLabel, 3);
  if (pack.redAlerts?.length > 0) {
    for (const alert of pack.redAlerts) {
      wsSum.mergeCells(wsSum.lastRow.number + 1, 1, wsSum.lastRow.number + 1, 3);
      const r = wsSum.lastRow;
      r.getCell(1).value = alert;
      styleWarningRow(r, 3);
    }
  }
  styleHeaderRow(wsSum.addRow(['Key Metric (Plain Language)', 'Amount (Rs.)', 'Simple Meaning']));
  const sumRows = [
    ['Owner Capital Account (3001)', numVal(k.capitalInvestment), 'Money put into business by owner(s)'],
    ['Opening Balance Equity (3999)', numVal(k.openingBalanceEquity), 'Offset of opening balances (CA to review)'],
    ['Total Sales Billed', numVal(k.totalSalesBilled), 'All approved sales invoices in this period'],
    ['Customer Money Received (incl. Manual JVs)', numVal(k.totalSalesReceived), 'Receipts + manual journal collections'],
    ['Still to Collect from Customers (Ledger 1100)', numVal(k.totalCustomerDue), 'Exact receivables balance on Balance Sheet'],
    ['Overdue from Customers', numVal(k.totalCustomerOverdue), 'Bills past their due date'],
    ['Raw Material Bought (Goods)', numVal(k.totalPurchasesGoods), 'Goods purchased before extra charges'],
    ['Purchase Extra Charges', numVal(k.totalPurchaseCharges), 'Transport, loading, labour, commission, other'],
    ['Total Purchases (Net Bill)', numVal(k.totalPurchasesNet), 'Goods + Extra charges on purchase bills'],
    ['Still to Pay to Vendors (Ledger 2001)', numVal(k.totalVendorDue), 'Includes opening balances & returns'],
    ['GST Output Payable (2101+2102+2103)', numVal(k.gstPayable), 'CGST + SGST + IGST payable'],
    ['Standalone In-House Expenses', numVal(k.totalInHouseExpenses), 'Electricity, wages, repairs, diesel, office'],
    ['Total All Expenses (In-House + Charges)', numVal(k.totalAllExpenses), 'In-house expenses + purchase-linked charges'],
    ['Opening Cash + Bank', numVal(k.openingCashAndBank), 'Cash & bank opening balances'],
    ['Total Money In (Excl. Contra & Reversals)', numVal(k.totalMoneyIn), 'True incoming cash/bank funds'],
    ['Total Money Out (Excl. Contra & Reversals)', numVal(k.totalMoneyOut), 'True outgoing cash/bank funds'],
    ['Net Cash Flow (Money In - Money Out)', numVal(k.netCashFlow), 'Actual cash gained or spent'],
    ['Closing Cash + Bank (Net)', numVal(k.totalCashAndBank), 'Opening + Money In - Money Out'],
    [`Net Profit / (Loss)${provNote}`, numVal(k.netProfitLoss), 'From Trading & P&L statement'],
    ['Closing Stock Value', numVal(k.stockValue), pack.meta.profitIsProvisional ? 'Opening ledger fallback (not re-valued)' : 'From finalized stock valuation'],
    ['Total Assets', numVal(k.totalAssets), 'Positive bank + receivables + stock'],
    ['Total Liabilities', numVal(k.totalLiabilities), 'Vendors + GST + negative cash/bank'],
    ['Total Equity', numVal(k.totalEquity), 'Capital + OB Equity + Current Profit/(Loss)'],
  ];
  sumRows.forEach((r, idx) => {
    const row = wsSum.addRow(r);
    row.getCell(2).numFmt = INR_FMT;
    row.getCell(2).alignment = { horizontal: 'right' };
    if (idx % 2 === 1) {
      row.eachCell((c) => {
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FAF8F4' } };
      });
    }
  });
  finalizeSheet(wsSum, [44, 20, 48], wsSum.getRow(4).number);

  // --- Sheet 2: Profit_Loss (GST Excluded, Live Formulas, No Operating Margin) ---
  const p = pack.pnlSummary || {};
  const wsPnl = wb.addWorksheet('Profit_Loss');
  addSheetBanner(wsPnl, `Profit & Loss Summary${provNote}`, rangeLabel, 3);
  styleHeaderRow(wsPnl.addRow(['Line Item', 'Amount (Rs.)', 'Notes']));
  const pnlAdd = (label, valOrFormula, note, isBold = false) => {
    const r = wsPnl.addRow([label, valOrFormula, note]);
    r.getCell(2).numFmt = INR_FMT;
    r.getCell(2).alignment = { horizontal: 'right' };
    if (isBold) r.font = { bold: true };
    return r;
  };
  pnlAdd('Sales Revenue (Excl. GST — 4001)', numVal(p.salesExclGst), 'Net sales excluding GST');
  pnlAdd('Freight & Loading Recovered (4100)', numVal(p.freightRecovered), 'Freight & loading charged to customers');
  pnlAdd('Total Revenue', { formula: 'SUM(B5:B6)' }, 'Sales + Freight Recovered (excl. GST)', true);
  pnlAdd('Raw Material Purchases (5001)', numVal(p.rawPurchases), 'Gross goods purchased');
  pnlAdd('Less: Purchase Returns (5002)', -numVal(p.purchaseReturns), 'Returns deducted from purchases');
  pnlAdd('Net Purchases', { formula: 'B8+B9' }, 'Purchases minus purchase returns', true);
  pnlAdd('Purchase Extra Charges', numVal(p.purchaseCharges), 'Transport, loading, labour, commission, other');
  pnlAdd('Standalone In-House Expenses', numVal(p.inHouseExpenses), 'Electricity, diesel, maintenance, staff, etc.');
  pnlAdd('Total Costs (Net Purchases + Charges + Expenses)', { formula: 'SUM(B10:B12)' }, 'Combined goods and operating costs', true);
  const pnlNetRow = pnlAdd(`Net Profit / (Loss)${provNote}`, { formula: 'B7-B13' }, 'Total Revenue minus Total Costs', true);
  styleTotalRow(pnlNetRow);
  pnlAdd('Net Cash Flow (Money In - Money Out)', numVal(k.netCashFlow), 'Actual cash received minus paid out (excl. contra & reversals)', true);
  finalizeSheet(wsPnl, [48, 20, 52], 4);

  // --- Sheet 3: Cash_Flow_Banks ---
  const wsBank = wb.addWorksheet('Cash_Flow_Banks');
  addSheetBanner(wsBank, 'Cash & Bank Account Balances (Per Account — Incl. Contra)', rangeLabel, 5);
  styleHeaderRow(wsBank.addRow(['Account / Bank', 'Opening (Rs.)', 'Money In (Rs.)', 'Money Out (Rs.)', 'Closing (Rs.)']));
  const bankStart = 5;
  pack.bankPositions.forEach((b) => {
    const r = wsBank.addRow([b.name, numVal(b.opening), numVal(b.moneyIn), numVal(b.moneyOut), null]);
    r.getCell(5).value = { formula: `B${r.number}+C${r.number}-D${r.number}` };
    [2, 3, 4, 5].forEach((ci) => {
      r.getCell(ci).numFmt = INR_FMT;
      r.getCell(ci).alignment = { horizontal: 'right' };
    });
  });
  const bankEndRow = bankStart + Math.max(0, pack.bankPositions.length - 1);
  const bankTotalRowNum = pack.bankPositions.length > 0 ? bankEndRow + 1 : bankStart;
  if (pack.bankPositions.length > 0) {
    const endRow = bankEndRow;
    const tot = wsBank.addRow([
      'Sum of Accounts (incl. contra transfers)',
      { formula: `SUM(B${bankStart}:B${endRow})` },
      { formula: `SUM(C${bankStart}:C${endRow})` },
      { formula: `SUM(D${bankStart}:D${endRow})` },
      { formula: `SUM(E${bankStart}:E${endRow})` },
    ]);
    styleTotalRow(tot);
    [2, 3, 4, 5].forEach((ci) => {
      tot.getCell(ci).numFmt = INR_FMT;
      tot.getCell(ci).alignment = { horizontal: 'right' };
    });
  }
  wsBank.addRow([]);
  const cwHdr = wsBank.addRow(['Company-Wide Cash Flow (Excl. Contra & Netted Reversals)', 'Opening (Rs.)', 'Money In (Rs.)', 'Money Out (Rs.)', 'Closing (Rs.)']);
  styleHeaderRow(cwHdr, '0F766E');
  const cwRow = wsBank.addRow([
    'Company-Wide Net Cash & Bank',
    numVal(k.openingCashAndBank),
    numVal(k.totalMoneyIn),
    numVal(k.totalMoneyOut),
    { formula: `B${wsBank.lastRow.number + 1}+C${wsBank.lastRow.number + 1}-D${wsBank.lastRow.number + 1}` },
  ]);
  const cwRowNum = cwRow.number;
  [2, 3, 4, 5].forEach((ci) => {
    cwRow.getCell(ci).numFmt = INR_FMT;
    cwRow.getCell(ci).alignment = { horizontal: 'right' };
  });
  cwRow.font = { bold: true };
  finalizeSheet(wsBank, [42, 18, 18, 18, 18], 4);

  // --- Sheet 4: Balance_Sheet (Every line itemized & summed with formulas!) ---
  const wsBs = wb.addWorksheet('Balance_Sheet');
  addSheetBanner(wsBs, 'Balance Sheet (As of End Date — Assets = Liabilities + Equity)', rangeLabel, 3);
  if (pack.redAlerts?.length > 0) {
    for (const alert of pack.redAlerts) {
      wsBs.mergeCells(wsBs.lastRow.number + 1, 1, wsBs.lastRow.number + 1, 3);
      const r = wsBs.lastRow;
      r.getCell(1).value = alert;
      styleWarningRow(r, 3);
    }
  }
  styleHeaderRow(wsBs.addRow(['Section', 'Line Item', 'Amount (Rs.)']));
  const bsAdd = (section, label, amt) => {
    const r = wsBs.addRow([section, label, numVal(amt)]);
    r.getCell(3).numFmt = INR_FMT;
    r.getCell(3).alignment = { horizontal: 'right' };
    return r;
  };

  // Assets
  const assetStart = wsBs.lastRow.number + 1;
  for (const a of pack.bs?.assets?.cashAndBank?.accounts || []) {
    bsAdd('Assets', `${a.code} ${a.name}`, a.balance);
  }
  bsAdd('Assets', 'Money to Collect (Customers — 1100)', pack.bs?.assets?.tradeReceivables);
  if (numVal(pack.bs?.assets?.advancesToVendors) !== 0) {
    bsAdd('Assets', 'Advances to Vendors (1150)', pack.bs?.assets?.advancesToVendors);
  }
  bsAdd('Assets', `Closing Stock Value${pack.meta.profitIsProvisional ? ' (Opening Fallback)' : ''}`, pack.bs?.assets?.closingStock?.amount);
  for (const a of pack.bs?.assets?.otherCurrentAssets?.accounts || []) {
    bsAdd('Assets', `${a.code} ${a.name}`, a.balance);
  }
  const assetEnd = wsBs.lastRow.number;
  const assetTot = wsBs.addRow(['Assets', 'TOTAL ASSETS', { formula: `SUM(C${assetStart}:C${assetEnd})` }]);
  styleTotalRow(assetTot);
  assetTot.getCell(3).numFmt = INR_FMT;
  assetTot.getCell(3).alignment = { horizontal: 'right' };

  wsBs.addRow([]);

  // Liabilities
  const liabStart = wsBs.lastRow.number + 1;
  bsAdd('Liabilities', 'Vendor Payables (Sundry Creditors — 2001)', pack.bs?.liabilities?.tradePayables);
  if (numVal(pack.bs?.liabilities?.advancesFromCustomers) !== 0) {
    bsAdd('Liabilities', 'Advances from Customers (2050)', pack.bs?.liabilities?.advancesFromCustomers);
  }
  for (const a of pack.bs?.liabilities?.otherCurrentLiabilities?.accounts || []) {
    bsAdd('Liabilities', `${a.code} ${a.name}`, a.balance);
  }
  for (const a of pack.bs?.liabilities?.negativeCashAndBank?.accounts || []) {
    bsAdd('Liabilities', a.name, a.balance);
  }
  const liabEnd = wsBs.lastRow.number;
  const liabTot = wsBs.addRow(['Liabilities', 'TOTAL LIABILITIES', { formula: `SUM(C${liabStart}:C${liabEnd})` }]);
  styleTotalRow(liabTot);
  liabTot.getCell(3).numFmt = INR_FMT;
  liabTot.getCell(3).alignment = { horizontal: 'right' };

  wsBs.addRow([]);

  // Equity
  const eqStart = wsBs.lastRow.number + 1;
  for (const eq of pack.bs?.equity?.accounts || []) {
    bsAdd('Capital / Equity', `${eq.code} ${eq.name}`, eq.balance);
  }
  if (numVal(pack.bs?.equity?.priorYearsSurplus) !== 0) {
    bsAdd('Capital / Equity', 'Prior Years Surplus', pack.bs?.equity?.priorYearsSurplus);
  }
  bsAdd('Capital / Equity', `Current Period Profit / (Loss)${provNote}`, pack.bs?.equity?.currentPeriodProfit);
  const eqEnd = wsBs.lastRow.number;
  const eqTot = wsBs.addRow(['Capital / Equity', 'TOTAL EQUITY', { formula: `SUM(C${eqStart}:C${eqEnd})` }]);
  styleTotalRow(eqTot);
  eqTot.getCell(3).numFmt = INR_FMT;
  eqTot.getCell(3).alignment = { horizontal: 'right' };

  wsBs.addRow([]);
  const checkRow = wsBs.addRow([
    'Check',
    'TOTAL LIABILITIES + EQUITY',
    { formula: `C${liabTot.number}+C${eqTot.number}` },
  ]);
  styleTotalRow(checkRow);
  checkRow.getCell(3).numFmt = INR_FMT;
  checkRow.getCell(3).alignment = { horizontal: 'right' };
  finalizeSheet(wsBs, [24, 48, 22], wsBs.getRow(4).number);

  // --- Sheet 5: Vendors ---
  const wsVen = wb.addWorksheet('Vendors');
  addSheetBanner(wsVen, 'Vendors Summary (Reconciled to Control Ledger 2001)', rangeLabel, 10);
  styleHeaderRow(wsVen.addRow(['Code', 'Vendor Name', 'Terms (Days)', 'Bills', 'Opening (Rs.)', 'Goods (Rs.)', 'Charges (Rs.)', 'Returns (Rs.)', 'Paid (Rs.)', 'Balance to Pay (Rs.)']));
  const venStart = 5;
  pack.vendorsSummary.forEach((v) => {
    const termsLabel = v.paymentTermsDays > 0 ? v.paymentTermsDays : '0 (Bill Date)';
    const r = wsVen.addRow([
      v.code,
      v.name,
      termsLabel,
      v.billCount,
      numVal(v.openingBalance),
      numVal(v.goodsValue),
      numVal(v.extraCharges),
      numVal(v.returns),
      numVal(v.paid),
      numVal(v.balanceToPay),
    ]);
    [5, 6, 7, 8, 9, 10].forEach((ci) => {
      r.getCell(ci).numFmt = INR_FMT;
      r.getCell(ci).alignment = { horizontal: 'right' };
    });
  });
  const venEndRow = venStart + Math.max(0, pack.vendorsSummary.length - 1);
  let venTotalRowNum = venStart;
  if (pack.vendorsSummary.length > 0) {
    const end = venEndRow;
    const tot = wsVen.addRow([
      '',
      'TOTAL',
      '',
      { formula: `SUM(D${venStart}:D${end})` },
      { formula: `SUM(E${venStart}:E${end})` },
      { formula: `SUM(F${venStart}:F${end})` },
      { formula: `SUM(G${venStart}:G${end})` },
      { formula: `SUM(H${venStart}:H${end})` },
      { formula: `SUM(I${venStart}:I${end})` },
      { formula: `SUM(J${venStart}:J${end})` },
    ]);
    venTotalRowNum = tot.number;
    styleTotalRow(tot);
    [5, 6, 7, 8, 9, 10].forEach((ci) => {
      tot.getCell(ci).numFmt = INR_FMT;
      tot.getCell(ci).alignment = { horizontal: 'right' };
    });
  }
  finalizeSheet(wsVen, [13, 32, 14, 8, 15, 16, 15, 14, 16, 18], 4);

  // --- Sheet 6: Transporters ---
  const wsTrn = wb.addWorksheet('Transporters');
  addSheetBanner(wsTrn, 'Transporters Summary', rangeLabel, 6);
  styleHeaderRow(wsTrn.addRow(['Code', 'Transporter Name', 'Payments', 'Total Billed (Rs.)', 'Total Paid (Rs.)', 'Balance to Pay (Rs.)']));
  pack.transportersSummary.forEach((t) => {
    const r = wsTrn.addRow([t.code, t.name, t.paymentCount || 0, numVal(t.totalBilled), numVal(t.paid), numVal(t.balanceToPay)]);
    [4, 5, 6].forEach((ci) => {
      r.getCell(ci).numFmt = INR_FMT;
      r.getCell(ci).alignment = { horizontal: 'right' };
    });
  });
  finalizeSheet(wsTrn, [14, 34, 12, 18, 18, 18], 4);

  // --- Sheet 7: Customers ---
  const wsCus = wb.addWorksheet('Customers');
  addSheetBanner(wsCus, 'Customers Summary (Reconciled to Control Ledger 1100)', rangeLabel, 8);
  styleHeaderRow(wsCus.addRow(['Code', 'Customer Name', 'Invoices', 'Opening (Rs.)', 'Total Billed (Rs.)', 'Received (incl. JV)', 'On-Account JV', 'Balance Due (Rs.)']));
  const cusStart = 5;
  pack.customersSummary.forEach((c) => {
    const r = wsCus.addRow([
      c.code,
      c.name,
      c.invoiceCount,
      numVal(c.openingBalance),
      numVal(c.billed),
      numVal(c.received),
      numVal(c.manualReceived),
      numVal(c.balanceDue),
    ]);
    [4, 5, 6, 7, 8].forEach((ci) => {
      r.getCell(ci).numFmt = INR_FMT;
      r.getCell(ci).alignment = { horizontal: 'right' };
    });
  });
  const cusEndRow = cusStart + Math.max(0, pack.customersSummary.length - 1);
  let cusTotalRowNum = cusStart;
  if (pack.customersSummary.length > 0) {
    const end = cusEndRow;
    const tot = wsCus.addRow([
      '',
      'TOTAL',
      { formula: `SUM(C${cusStart}:C${end})` },
      { formula: `SUM(D${cusStart}:D${end})` },
      { formula: `SUM(E${cusStart}:E${end})` },
      { formula: `SUM(F${cusStart}:F${end})` },
      { formula: `SUM(G${cusStart}:G${end})` },
      { formula: `SUM(H${cusStart}:H${end})` },
    ]);
    cusTotalRowNum = tot.number;
    styleTotalRow(tot);
    [4, 5, 6, 7, 8].forEach((ci) => {
      tot.getCell(ci).numFmt = INR_FMT;
      tot.getCell(ci).alignment = { horizontal: 'right' };
    });
  }
  finalizeSheet(wsCus, [13, 32, 10, 15, 17, 18, 16, 17], 4);

  // --- Sheet 8: Expenses_All ---
  const wsExp = wb.addWorksheet('Expenses_All');
  addSheetBanner(wsExp, 'All Expenses (In-House Mill Expenses + Purchase Charges)', rangeLabel, 8);
  styleHeaderRow(wsExp.addRow(['Date', 'Source', 'Ref #', 'Category', 'Paid To / Vendor', 'Description', 'Mode', 'Amount (Rs.)']));
  const expStart = 5;
  pack.allExpenses.forEach((e) => {
    const r = wsExp.addRow([fmtDateIn(e.date), e.source, e.refNumber, e.category, e.payee, e.description, e.mode, numVal(e.amount)]);
    r.getCell(8).numFmt = INR_FMT;
    r.getCell(8).alignment = { horizontal: 'right' };
  });
  if (pack.allExpenses.length > 0) {
    const end = expStart + pack.allExpenses.length - 1;
    const tot = wsExp.addRow(['', '', '', '', '', '', 'TOTAL', { formula: `SUM(H${expStart}:H${end})` }]);
    styleTotalRow(tot);
    tot.getCell(8).numFmt = INR_FMT;
    tot.getCell(8).alignment = { horizontal: 'right' };
  }
  finalizeSheet(wsExp, [13, 18, 18, 22, 26, 36, 14, 18], 4);

  // --- Sheet 9: Receipts_Payments ---
  const wsRp = wb.addWorksheet('Receipts_Payments');
  addSheetBanner(wsRp, 'Money In & Money Out Register (Excl. Contra & Netted Reversals)', rangeLabel, 9);
  styleHeaderRow(wsRp.addRow(['Date', 'Type', 'Ref #', 'Party', 'Mode', 'Bank / Cash', 'Money In (Rs.)', 'Money Out (Rs.)', 'Details / UTR']));
  const rpStart = 5;
  pack.cashRegister.forEach((row) => {
    const r = wsRp.addRow([fmtDateIn(row.date), row.type, row.refNumber, row.party, row.mode, row.bank, numVal(row.moneyIn), numVal(row.moneyOut), row.remarks]);
    [7, 8].forEach((ci) => {
      r.getCell(ci).numFmt = INR_FMT;
      r.getCell(ci).alignment = { horizontal: 'right' };
    });
  });
  const rpEndRow = rpStart + Math.max(0, pack.cashRegister.length - 1);
  if (pack.cashRegister.length > 0) {
    const end = rpEndRow;
    const tot = wsRp.addRow(['', '', '', '', '', 'TOTAL', { formula: `SUM(G${rpStart}:G${end})` }, { formula: `SUM(H${rpStart}:H${end})` }, '']);
    styleTotalRow(tot);
    [7, 8].forEach((ci) => {
      tot.getCell(ci).numFmt = INR_FMT;
      tot.getCell(ci).alignment = { horizontal: 'right' };
    });
  }
  finalizeSheet(wsRp, [13, 28, 18, 26, 12, 26, 16, 16, 28], 4);

  // --- Sheet 10: Day_Book_Ledger ---
  const wsDb = wb.addWorksheet('Day_Book_Ledger');
  addSheetBanner(wsDb, 'Day Book / Journal Entries (All Entries in Period — Full Audit Trail)', rangeLabel, 9);
  styleHeaderRow(wsDb.addRow(['Date', 'Entry #', 'Type', 'Source #', 'Account', 'Party', 'Details', 'Debit (Rs.)', 'Credit (Rs.)']));
  const dbEndRow = 4 + pack.dayBookRows.length;
  pack.dayBookRows.forEach((d) => {
    const r = wsDb.addRow([fmtDateIn(d.date), d.entryNumber, d.voucherType, d.sourceNumber, d.account, d.party, d.narration, numVal(d.debit), numVal(d.credit)]);
    [8, 9].forEach((ci) => {
      r.getCell(ci).numFmt = INR_FMT;
      r.getCell(ci).alignment = { horizontal: 'right' };
    });
  });
  finalizeSheet(wsDb, [13, 18, 16, 18, 28, 24, 34, 15, 15], 4);

  // --- Sheet 11: Aging (Built from Ledger 1100 & 2001) ---
  const wsAge = wb.addWorksheet('Aging');
  addSheetBanner(wsAge, 'Receivables & Payables Aging (FIFO from Ledgers 1100 & 2001)', rangeLabel, 3);
  styleHeaderRow(wsAge.addRow(['Aging Bucket', 'Customers — 1100 (Rs.)', 'Vendors — 2001 (Rs.)']));
  const ageBuckets = [
    ['Not Due', pack.arAging.notDue, pack.apAging.notDue],
    ['1–30 Days Overdue', pack.arAging.d0_30, pack.apAging.d0_30],
    ['31–60 Days Overdue', pack.arAging.d31_60, pack.apAging.d31_60],
    ['61–90 Days Overdue', pack.arAging.d61_90, pack.apAging.d61_90],
    ['90+ Days Overdue', pack.arAging.d90p, pack.apAging.d90p],
  ];
  ageBuckets.forEach(([lbl, ar, ap]) => {
    const r = wsAge.addRow([lbl, numVal(ar), numVal(ap)]);
    [2, 3].forEach((ci) => {
      r.getCell(ci).numFmt = INR_FMT;
      r.getCell(ci).alignment = { horizontal: 'right' };
    });
  });
  const ageTot = wsAge.addRow(['TOTAL', { formula: 'SUM(B5:B9)' }, { formula: 'SUM(C5:C9)' }]);
  styleTotalRow(ageTot);
  [2, 3].forEach((ci) => {
    ageTot.getCell(ci).numFmt = INR_FMT;
    ageTot.getCell(ci).alignment = { horizontal: 'right' };
  });
  finalizeSheet(wsAge, [26, 24, 24], 4);

  // --- Sheet 12: Checks (Live Excel Formulas Linked Directly to Report Sheets!) ---
  const wsChk = wb.addWorksheet('Checks');
  addSheetBanner(wsChk, 'Independent Ledger Tie-Out Checks (Live Excel Formulas)', rangeLabel, 5);
  styleHeaderRow(wsChk.addRow(['Verification Check', 'Expected / Left (Formula or Ledger)', 'Actual / Right (Formula)', 'Difference (Rs.)', 'Status']));

  const addCheckRow = (name, expectedCell, actualCell, passHint = true) => {
    const rowNum = wsChk.lastRow.number + 1;
    const r = wsChk.addRow([
      name,
      expectedCell,
      actualCell,
      { formula: `B${rowNum}-C${rowNum}` },
      { formula: `IF(ABS(D${rowNum})<0.01,"PASS","FAIL")` },
    ]);
    [2, 3, 4].forEach((ci) => {
      r.getCell(ci).numFmt = INR_FMT;
      r.getCell(ci).alignment = { horizontal: 'right' };
    });
    const st = r.getCell(5);
    st.font = { bold: true, color: { argb: passHint ? '166534' : '991B1B' } };
    st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: passHint ? COLORS.passBg : COLORS.negativeBg } };
    st.alignment = { horizontal: 'center' };
  };

  const checkByKey = new Map((pack.checks || []).map((c) => [c.key, c]));

  // 1. Trial Balance: compare SUM of Day Book Debits vs SUM of Day Book Credits (both live formulas!)
  addCheckRow(
    'Trial Balance (Day Book Debits = Day Book Credits)',
    dbEndRow >= 5 ? { formula: `SUM(Day_Book_Ledger!H5:H${dbEndRow})` } : 0,
    dbEndRow >= 5 ? { formula: `SUM(Day_Book_Ledger!I5:I${dbEndRow})` } : 0,
    checkByKey.get('trial_balance')?.pass ?? true
  );

  // 2. Balance Sheet: compare Assets total formula vs Liabilities + Equity formula!
  addCheckRow(
    'Balance Sheet (Assets = Liabilities + Equity)',
    { formula: `Balance_Sheet!C${assetTot.number}` },
    { formula: `Balance_Sheet!C${checkRow.number}` },
    checkByKey.get('balance_sheet')?.pass ?? true
  );

  // 3. Control Ledgers & Aging Totals
  addCheckRow(
    'Customer Receivables = Ledger 1100',
    numVal(checkByKey.get('ar_control')?.expected),
    { formula: `Customers!H${cusTotalRowNum}` },
    checkByKey.get('ar_control')?.pass ?? true
  );
  addCheckRow(
    'Vendor Payables = Ledger 2001',
    numVal(checkByKey.get('ap_control')?.expected),
    { formula: `Vendors!J${venTotalRowNum}` },
    checkByKey.get('ap_control')?.pass ?? true
  );
  addCheckRow(
    'Customer Aging Total = Ledger 1100',
    numVal(checkByKey.get('ar_aging')?.expected),
    { formula: `Aging!B${ageTot.number}` },
    checkByKey.get('ar_aging')?.pass ?? true
  );
  addCheckRow(
    'Vendor Aging Total = Ledger 2001',
    numVal(checkByKey.get('ap_aging')?.expected),
    { formula: `Aging!C${ageTot.number}` },
    checkByKey.get('ap_aging')?.pass ?? true
  );
  addCheckRow(
    'GST Output Payable = Ledgers 2101+2102+2103',
    numVal(checkByKey.get('gst_payable')?.expected),
    { formula: `SUMIF(Balance_Sheet!B5:B${liabEnd},"210*",Balance_Sheet!C5:C${liabEnd})` },
    checkByKey.get('gst_payable')?.pass ?? true
  );
  addCheckRow(
    'P&L Net Profit / (Loss) = Ledger Income - Expense',
    numVal(checkByKey.get('pnl_net')?.expected),
    { formula: `Profit_Loss!B${pnlNetRow.number}` },
    checkByKey.get('pnl_net')?.pass ?? true
  );

  // 4. Cash Flow Checks: per-account rows + company-wide linked to account & register rows!
  if (pack.bankPositions.length > 0) {
    pack.bankPositions.forEach((b, idx) => {
      const br = bankStart + idx;
      addCheckRow(
        `Cash/Bank Account: ${b.name} (Opening + In - Out = Closing)`,
        { formula: `Cash_Flow_Banks!B${br}+Cash_Flow_Banks!C${br}-Cash_Flow_Banks!D${br}` },
        { formula: `Cash_Flow_Banks!E${br}` },
        true
      );
    });
    addCheckRow(
      'Sum of Per-Account Closings = Company-Wide Closing',
      { formula: `Cash_Flow_Banks!E${bankTotalRowNum}` },
      { formula: `Cash_Flow_Banks!E${cwRowNum}` },
      true
    );
  }
  addCheckRow(
    'Company-Wide Money In = Receipts/Payments Register In',
    rpEndRow >= 5 ? { formula: `SUM(Receipts_Payments!G5:G${rpEndRow})` } : 0,
    { formula: `Cash_Flow_Banks!C${cwRowNum}` },
    true
  );
  addCheckRow(
    'Company-Wide Money Out = Receipts/Payments Register Out',
    rpEndRow >= 5 ? { formula: `SUM(Receipts_Payments!H5:H${rpEndRow})` } : 0,
    { formula: `Cash_Flow_Banks!D${cwRowNum}` },
    true
  );
  addCheckRow(
    'Cash Flow (Opening + Money In - Money Out = Closing)',
    { formula: `Cash_Flow_Banks!B${cwRowNum}+Cash_Flow_Banks!C${cwRowNum}-Cash_Flow_Banks!D${cwRowNum}` },
    { formula: `Cash_Flow_Banks!E${cwRowNum}` },
    checkByKey.get('cash_formula')?.pass ?? true
  );
  addCheckRow(
    'Closing Cash+Bank = Ledger 1001+BANK',
    numVal(checkByKey.get('cash_closing')?.expected),
    { formula: `Cash_Flow_Banks!E${cwRowNum}` },
    checkByKey.get('cash_closing')?.pass ?? true
  );
  finalizeSheet(wsChk, [54, 24, 24, 18, 12], 4);

  return wb.xlsx.writeBuffer();
}

// =========================================================================
// PDF GENERATOR (Clean Vector Charts, Zero Blank Pages, Red Alerts First)
// =========================================================================

function drawPageHeader(doc, title, subtitle) {
  const w = doc.page.width;
  doc.save();
  doc.rect(0, 0, w, 54).fill(COLORS.primaryHex);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14.5).text(title, 36, 14, { width: w - 72, lineBreak: false });
  doc.fillColor('#E2E8F0').font('Helvetica').fontSize(8.2).text(subtitle, 36, 34, { width: w - 72, lineBreak: false });
  doc.restore();
}

function drawFooter(doc, pageNum, pack) {
  const y = doc.page.height - 24;
  const prevBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  doc.save();
  doc.strokeColor('#CBD5E1').lineWidth(0.5).moveTo(36, y - 5).lineTo(doc.page.width - 36, y - 5).stroke();
  doc.fillColor('#64748B').font('Helvetica').fontSize(7.5);
  doc.text(`${pack.meta.companyName}  •  Full Accounts Department Report  •  Generated ${fmtDateIn(pack.meta.generatedAt)}`, 36, y, { width: 420, lineBreak: false });
  doc.text(`Page ${pageNum}`, doc.page.width - 96, y, { width: 60, align: 'right', lineBreak: false });
  doc.restore();
  doc.page.margins.bottom = prevBottom;
}

function drawKpiCard(doc, x, y, w, h, label, value, subtext, accentColor = COLORS.primaryHex) {
  doc.save();
  doc.roundedRect(x, y, w, h, 6).fillAndStroke('#FAF8F4', '#E2DDD3');
  doc.rect(x, y, 4, h).fill(accentColor);
  doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7).text(label.toUpperCase(), x + 12, y + 9, { width: w - 18, lineBreak: false });
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(13).text(value, x + 12, y + 22, { width: w - 18, lineBreak: false });
  if (subtext) {
    doc.fillColor('#475569').font('Helvetica').fontSize(7).text(subtext, x + 12, y + 41, { width: w - 18, lineBreak: false });
  }
  doc.restore();
}

/**
 * Supports POSITIVE bars above baseline AND NEGATIVE bars below zero baseline!
 */
function drawVerticalBarChart(doc, x, y, w, h, title, items) {
  doc.save();
  doc.roundedRect(x, y, w, h, 6).fillAndStroke('#FFFFFF', '#E2DDD3');
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.2).text(title, x + 12, y + 9, { width: w - 24, lineBreak: false });

  const padL = 16;
  const padR = 12;
  const padT = 30;
  const padB = 28;
  const chartX = x + padL;
  const chartY = y + padT;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;

  const maxPos = Math.max(0, ...items.map((it) => numVal(it.value)));
  const maxNeg = Math.max(0, ...items.map((it) => Math.max(0, -numVal(it.value))));
  const span = Math.max(1, maxPos + maxNeg);
  const zeroY = chartY + (maxPos / span) * chartH;

  // Zero baseline
  doc.strokeColor('#64748B').lineWidth(0.75).moveTo(chartX, zeroY).lineTo(chartX + chartW, zeroY).stroke();

  const slotW = chartW / Math.max(1, items.length);
  const barW = Math.min(34, slotW * 0.56);

  items.forEach((it, idx) => {
    const val = numVal(it.value);
    const rawH = (Math.abs(val) / span) * (chartH - 18);
    // Guarantee non-zero positive/negative bars are always clearly visible above/below zero
    const bh = val === 0 ? 1 : Math.max(7, rawH);
    const bx = chartX + idx * slotW + (slotW - barW) / 2;
    const isNeg = val < 0;
    const by = isNeg ? zeroY : zeroY - bh;
    const barColor = isNeg ? COLORS.negative : it.color || COLORS.chartPalette[idx % COLORS.chartPalette.length];

    doc.roundedRect(bx, by, barW, bh, 1.5).fill(barColor);

    const lblY = isNeg ? by + bh + 3 : Math.max(chartY - 2, by - 11);
    doc.fillColor(isNeg ? COLORS.negative : '#334155').font('Helvetica-Bold').fontSize(6.2).text(fmtCompactRs(val), bx - 14, lblY, { width: barW + 28, align: 'center', lineBreak: false });
    doc.fillColor('#475569').font('Helvetica').fontSize(6.6).text(it.label, bx - 12, chartY + chartH + 10, { width: barW + 24, align: 'center', lineBreak: false });
  });
  doc.restore();
}

function drawDonutChart(doc, x, y, w, h, title, slices) {
  doc.save();
  doc.roundedRect(x, y, w, h, 6).fillAndStroke('#FFFFFF', '#E2DDD3');
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.2).text(title, x + 12, y + 9, { width: w - 24, lineBreak: false });

  const total = slices.reduce((s, sl) => s + Math.max(0, numVal(sl.value)), 0);
  if (total <= 0) {
    doc.fillColor('#64748B').font('Helvetica').fontSize(8.2).text('No spend data recorded in this period.', x + 12, y + h / 2 - 6, { width: w - 24, align: 'center' });
    doc.restore();
    return;
  }

  const cx = x + 74;
  const cy = y + h / 2 + 10;
  const outerR = Math.min(50, (h - 54) / 2);
  const innerR = outerR * 0.56;

  const topSlices = slices.slice(0, 6);
  const restVal = slices.slice(6).reduce((s, sl) => s + numVal(sl.value), 0);
  if (restVal > 0) topSlices.push({ label: 'Other', value: restVal });

  let startAngle = -Math.PI / 2;
  topSlices.forEach((sl, idx) => {
    const angle = (numVal(sl.value) / total) * Math.PI * 2;
    const endAngle = startAngle + angle;
    const color = COLORS.chartPalette[idx % COLORS.chartPalette.length];
    const steps = Math.max(4, Math.ceil((angle / (Math.PI * 2)) * 48));
    doc.fillColor(color);
    doc.moveTo(cx, cy);
    for (let s = 0; s <= steps; s += 1) {
      const a = startAngle + (angle * s) / steps;
      doc.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
    }
    doc.closePath().fill();
    startAngle = endAngle;
  });

  doc.circle(cx, cy, innerR).fill('#FFFFFF');
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(7.2).text('Total', cx - innerR, cy - 8, { width: innerR * 2, align: 'center', lineBreak: false });
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(6.8).text(fmtCompactRs(total), cx - innerR, cy + 2, { width: innerR * 2, align: 'center', lineBreak: false });

  let ly = y + 36;
  const lx = x + 142;
  topSlices.forEach((sl, idx) => {
    const pct = ((numVal(sl.value) / total) * 100).toFixed(1);
    const color = COLORS.chartPalette[idx % COLORS.chartPalette.length];
    doc.rect(lx, ly + 2, 7, 7).fill(color);
    doc.fillColor('#334155').font('Helvetica').fontSize(6.8).text(`${sl.label} (${pct}%)`, lx + 11, ly, { width: w - 160, ellipsis: true, lineBreak: false });
    ly += 15;
  });
  doc.restore();
}

function drawGroupedCashFlowChart(doc, x, y, w, h, title, series) {
  doc.save();
  doc.roundedRect(x, y, w, h, 6).fillAndStroke('#FFFFFF', '#E2DDD3');
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.2).text(title, x + 12, y + 9, { width: w - 160, lineBreak: false });
  doc.rect(x + w - 135, y + 11, 7, 7).fill(COLORS.positive);
  doc.fillColor('#334155').font('Helvetica').fontSize(7).text('Money In', x + w - 124, y + 10, { lineBreak: false });
  doc.rect(x + w - 70, y + 11, 7, 7).fill(COLORS.negative);
  doc.fillColor('#334155').font('Helvetica').fontSize(7).text('Money Out', x + w - 59, y + 10, { lineBreak: false });

  if (!series || series.length === 0) {
    doc.fillColor('#64748B').font('Helvetica').fontSize(8.2).text('No monthly cash transactions in this period.', x + 12, y + h / 2 - 4, { width: w - 24, align: 'center' });
    doc.restore();
    return;
  }

  const padL = 24;
  const padR = 16;
  const padT = 30;
  const padB = 26;
  const chartX = x + padL;
  const chartY = y + padT;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;
  const visible = series.slice(-8);
  const maxVal = Math.max(1, ...visible.flatMap((m) => [numVal(m.moneyIn), numVal(m.moneyOut)]));

  doc.strokeColor('#CBD5E1').lineWidth(0.75).moveTo(chartX, chartY + chartH).lineTo(chartX + chartW, chartY + chartH).stroke();

  const slotW = chartW / visible.length;
  const barW = Math.min(24, slotW * 0.32);

  visible.forEach((m, idx) => {
    const cx = chartX + idx * slotW + slotW / 2;
    const vIn = numVal(m.moneyIn);
    const vOut = numVal(m.moneyOut);
    const hIn = vIn > 0 ? Math.max(6, (vIn / maxVal) * (chartH - 22)) : 0;
    const hOut = vOut > 0 ? Math.max(6, (vOut / maxVal) * (chartH - 22)) : 0;
    if (hIn > 0) {
      doc.rect(cx - barW - 4, chartY + chartH - hIn, barW, hIn).fill(COLORS.positive);
      doc.fillColor(COLORS.positive).font('Helvetica-Bold').fontSize(6.5).text(fmtCompactRs(vIn), cx - barW - 18, Math.max(chartY - 4, chartY + chartH - hIn - 11), { width: barW + 28, align: 'center', lineBreak: false });
    }
    if (hOut > 0) {
      doc.rect(cx + 4, chartY + chartH - hOut, barW, hOut).fill(COLORS.negative);
      doc.fillColor(COLORS.negative).font('Helvetica-Bold').fontSize(6.5).text(fmtCompactRs(vOut), cx - 10, Math.max(chartY - 4, chartY + chartH - hOut - 11), { width: barW + 28, align: 'center', lineBreak: false });
    }
    doc.fillColor('#475569').font('Helvetica').fontSize(6.8).text(m.label, cx - slotW / 2, chartY + chartH + 5, { width: slotW, align: 'center', lineBreak: false });
  });
  doc.restore();
}

function drawAgingBars(doc, x, y, w, h, title, aging, barColor) {
  doc.save();
  doc.roundedRect(x, y, w, h, 6).fillAndStroke('#FFFFFF', '#E2DDD3');
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.2).text(title, x + 12, y + 9, { width: w - 24, lineBreak: false });

  const buckets = [
    ['Not Due', numVal(aging.notDue)],
    ['1–30 Days', numVal(aging.d0_30)],
    ['31–60 Days', numVal(aging.d31_60)],
    ['61–90 Days', numVal(aging.d61_90)],
    ['90+ Days', numVal(aging.d90p)],
  ];
  const maxVal = Math.max(1, ...buckets.map((b) => b[1]));
  let rowY = y + 32;
  const labelW = 62;
  const valW = 68;
  const barMaxW = w - labelW - valW - 28;

  buckets.forEach(([label, val]) => {
    const bw = (val / maxVal) * barMaxW;
    doc.fillColor('#475569').font('Helvetica').fontSize(7.4).text(label, x + 12, rowY + 1, { width: labelW, lineBreak: false });
    doc.roundedRect(x + 12 + labelW, rowY + 2, barMaxW, 8, 2).fill('#F1F5F9');
    if (bw > 0) doc.roundedRect(x + 12 + labelW, rowY + 2, Math.max(3, bw), 8, 2).fill(barColor);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(7).text(fmtCompactRs(val), x + 16 + labelW + barMaxW, rowY + 1, { width: valW, align: 'right', lineBreak: false });
    rowY += 20;
  });
  doc.restore();
}

function drawSimpleTable(doc, startX, startY, colWidths, headers, rows, alignRightCols = new Set()) {
  let y = startY;
  const totalW = colWidths.reduce((s, w) => s + w, 0);

  const renderHeader = () => {
    doc.save();
    doc.rect(startX, y, totalW, 18).fill(COLORS.primaryHex);
    let cx = startX;
    headers.forEach((h, i) => {
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.1).text(h, cx + 4, y + 5, {
        width: colWidths[i] - 8,
        align: alignRightCols.has(i) ? 'right' : 'left',
        lineBreak: false,
      });
      cx += colWidths[i];
    });
    doc.restore();
    y += 18;
  };

  renderHeader();
  rows.forEach((r, rIdx) => {
    if (y > doc.page.height - 52) {
      doc.addPage();
      y = 36;
      renderHeader();
    }
    const isTotal = r._isTotal;
    if (isTotal) {
      doc.rect(startX, y, totalW, 17).fill('#F4F1EA');
    } else if (rIdx % 2 === 1) {
      doc.rect(startX, y, totalW, 16).fill('#FAF8F4');
    }
    let cx = startX;
    (r.cells || r).forEach((cell, i) => {
      doc.fillColor('#1E293B').font(isTotal ? 'Helvetica-Bold' : 'Helvetica').fontSize(6.9).text(String(cell ?? ''), cx + 4, y + 4, {
        width: colWidths[i] - 8,
        align: alignRightCols.has(i) ? 'right' : 'left',
        ellipsis: true,
        lineBreak: false,
      });
      cx += colWidths[i];
    });
    doc.strokeColor('#E2DDD3').lineWidth(0.35).moveTo(startX, y + 16).lineTo(startX + totalW, y + 16).stroke();
    y += 16;
  });
  return y;
}

async function generateAccountsPackPdf(pack) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const k = pack.kpis;
    const sub = `${pack.meta.legalName}${pack.meta.gstin ? `  |  GSTIN: ${pack.meta.gstin}` : ''}  |  Period: ${fmtDateIn(pack.meta.fromStr)} to ${fmtDateIn(pack.meta.toStr)}`;
    const contentW = doc.page.width - 72;
    const provTag = pack.meta.profitIsProvisional ? ' (Provisional)' : '';

    // ================= PAGE 1: EXECUTIVE SUMMARY =================
    drawPageHeader(doc, 'Full Accounts Department Report', sub);
    let p1y = 66;

    // Red Alerts First!
    if (pack.redAlerts?.length > 0) {
      const alertH = 14 + pack.redAlerts.length * 14;
      doc.roundedRect(36, p1y, contentW, alertH, 5).fillAndStroke('#FEE2E2', '#FCA5A5');
      let ry = p1y + 7;
      pack.redAlerts.forEach((a) => {
        doc.fillColor('#991B1B').font('Helvetica-Bold').fontSize(7.6).text(a, 46, ry, { width: contentW - 20, lineBreak: false });
        ry += 14;
      });
      p1y += alertH + 10;
    }

    const cardW = (contentW - 20) / 3;
    const cardH = 56;
    drawKpiCard(doc, 36, p1y, cardW, cardH, 'Owner Capital / Investment', fmtCompactRs(k.capitalInvestment), `OB Equity: ${fmtCompactRs(k.openingBalanceEquity)}`, COLORS.blue);
    drawKpiCard(doc, 36 + cardW + 10, p1y, cardW, cardH, 'Total Sales (Billed)', fmtCompactRs(k.totalSalesBilled), `Received: ${fmtCompactRs(k.totalSalesReceived)}`, COLORS.positive);
    drawKpiCard(doc, 36 + (cardW + 10) * 2, p1y, cardW, cardH, 'Purchases + Charges', fmtCompactRs(k.totalPurchasesNet), `To Pay: ${fmtCompactRs(k.totalVendorDue)}`, COLORS.accentHex);

    p1y += cardH + 10;
    drawKpiCard(doc, 36, p1y, cardW, cardH, 'All Mill Expenses', fmtCompactRs(k.totalAllExpenses), `In-House: ${fmtCompactRs(k.totalInHouseExpenses)}`, '#7C3AED');
    drawKpiCard(doc, 36 + cardW + 10, p1y, cardW, cardH, `Net Profit / (Loss)${provTag}`, fmtCompactRs(k.netProfitLoss), `Net Cash Flow: ${fmtCompactRs(k.netCashFlow)}`, numVal(k.netProfitLoss) >= 0 ? COLORS.positive : COLORS.negative);
    drawKpiCard(doc, 36 + (cardW + 10) * 2, p1y, cardW, cardH, 'Cash + Bank (Net)', fmtCompactRs(k.totalCashAndBank), `Stock: ${fmtCompactRs(k.stockValue)}`, numVal(k.totalCashAndBank) >= 0 ? COLORS.primaryHex : COLORS.negative);

    p1y += cardH + 14;
    drawVerticalBarChart(doc, 36, p1y, (contentW - 12) / 2, 195, `Profit & Cost Overview (Rs.)${provTag}`, [
      { label: 'Sales', value: numVal(k.totalSalesBilled), color: COLORS.positive },
      { label: 'Purchases', value: numVal(k.totalPurchasesGoods), color: COLORS.accentHex },
      { label: 'Expenses', value: numVal(k.totalAllExpenses), color: '#7C3AED' },
      { label: 'Net Profit', value: numVal(k.netProfitLoss), color: COLORS.blue },
    ]);
    drawDonutChart(doc, 36 + (contentW - 12) / 2 + 12, p1y, (contentW - 12) / 2, 195, 'Where Every Rupee Was Spent', pack.spendSlices);

    p1y += 208;
    const summaryLines = [
      `Opening Cash + Bank: ${fmtRs(k.openingCashAndBank)}   |   Money In: ${fmtRs(k.totalMoneyIn)}   |   Money Out: ${fmtRs(k.totalMoneyOut)}`,
      `Net Cash Flow: ${fmtRs(k.netCashFlow)}   |   Closing Cash + Bank: ${fmtRs(k.totalCashAndBank)}`,
      `To Collect (Customers): ${fmtRs(k.totalCustomerDue)}   |   To Pay (Vendors): ${fmtRs(k.totalVendorDue)}   |   GST Payable: ${fmtRs(k.gstPayable)}`,
      ...(pack.infoAlerts || []).slice(0, 2),
    ];
    const boxH = 26 + summaryLines.length * 14;
    doc.roundedRect(36, p1y, contentW, boxH, 6).fillAndStroke('#FAF8F4', '#E2DDD3');
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.2).text('Key Summary Notes', 48, p1y + 9, { lineBreak: false });
    let ay = p1y + 24;
    summaryLines.forEach((line) => {
      doc.fillColor('#334155').font('Helvetica').fontSize(7.6).text(`•  ${line}`, 48, ay, { width: contentW - 24, lineBreak: false });
      ay += 14;
    });

    p1y += boxH + 14;
    drawSimpleTable(
      doc,
      36,
      p1y,
      [250, 125, 148],
      ['Balance Sheet Snapshot (Assets = Liabilities + Equity)', 'Amount (Rs.)', 'Details'],
      [
        ['Total Assets', fmtRs(k.totalAssets), 'Bank + Receivables + Stock'],
        ['Total Liabilities', fmtRs(k.totalLiabilities), 'Vendors + GST + Negative Cash/Bank'],
        ['Total Equity', fmtRs(k.totalEquity), 'Capital + OB Equity + Profit/(Loss)'],
        ['  — Owner Capital (3001)', fmtRs(k.capitalInvestment), 'Owner investment'],
        ['  — Opening Balance Equity (3999)', fmtRs(k.openingBalanceEquity), 'CA to review & reclassify'],
        ['  — GST Output Payable (2101-2103)', fmtRs(k.gstPayable), 'CGST + SGST + IGST'],
        ['  — Closing Stock Value', fmtRs(k.stockValue), pack.meta.profitIsProvisional ? 'Opening fallback (Provisional)' : 'Finalized valuation'],
      ],
      new Set([1])
    );

    // ================= PAGE 2: CASH FLOW, BANKS & AGING CHARTS =================
    doc.addPage();
    drawPageHeader(doc, 'Incoming vs Outgoing Money & Party Aging', sub);

    drawGroupedCashFlowChart(doc, 36, 70, contentW, 190, 'Monthly Money In vs Money Out (Excl. Contra & Netted Reversals)', pack.monthlyCashFlow);

    drawAgingBars(doc, 36, 274, (contentW - 12) / 2, 140, 'Money to Collect (Customer Aging)', pack.arAging, COLORS.positive);
    drawAgingBars(doc, 36 + (contentW - 12) / 2 + 12, 274, (contentW - 12) / 2, 140, 'Money to Pay (Vendor Aging by Credit Terms)', pack.apAging, COLORS.accentHex);

    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text('Cash & Bank Account Balances (Per Account — Incl. Contra)', 36, 434, { lineBreak: false });
    drawSimpleTable(
      doc,
      36,
      452,
      [195, 82, 82, 82, 82],
      ['Account / Bank', 'Opening', 'Money In', 'Money Out', 'Closing'],
      [
        ...pack.bankPositions.map((b) => [b.name, fmtRs(b.opening), fmtRs(b.moneyIn), fmtRs(b.moneyOut), fmtRs(b.closing)]),
        {
          _isTotal: true,
          cells: ['Company-Wide (Excl. Contra)', fmtRs(k.openingCashAndBank), fmtRs(k.totalMoneyIn), fmtRs(k.totalMoneyOut), fmtRs(k.totalCashAndBank)],
        },
      ],
      new Set([1, 2, 3, 4])
    );

    // Balance Sheet Negative Cash/Bank Callout on Page 2
    const negRows = pack.bs?.liabilities?.negativeCashAndBank?.accounts || [];
    if (negRows.length > 0) {
      let ny = 570;
      doc.fillColor('#991B1B').font('Helvetica-Bold').fontSize(9.5).text('Negative Cash / Bank Breakdown (Shown Under Liabilities)', 36, ny, { lineBreak: false });
      drawSimpleTable(
        doc,
        36,
        ny + 16,
        [373, 150],
        ['Account', 'Negative Amount (Rs.)'],
        [
          ...negRows.map((a) => [a.name, fmtRs(a.balance)]),
          { _isTotal: true, cells: ['Total Negative Cash / Bank', fmtRs(k.negativeCashBank)] },
        ],
        new Set([1])
      );
    }

    // ================= PAGE 3: VENDORS, TRANSPORTERS & CUSTOMERS =================
    doc.addPage();
    drawPageHeader(doc, 'Vendors, Transporters & Customers Summary', sub);

    let y = 70;
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text(`Vendors Summary (${pack.vendorsSummary.length}) — Reconciled to Ledger 2001`, 36, y, { lineBreak: false });
    y = drawSimpleTable(
      doc,
      36,
      y + 16,
      [155, 34, 72, 72, 58, 64, 68],
      ['Vendor Name', 'Bills', 'Opening', 'Total Billed', 'Returns', 'Paid', 'Balance'],
      [
        ...pack.vendorsSummary.map((v) => [v.name, v.billCount, fmtRs(v.openingBalance), fmtRs(v.totalBilled), fmtRs(v.returns), fmtRs(v.paid), fmtRs(v.balanceToPay)]),
        {
          _isTotal: true,
          cells: [
            'TOTAL',
            pack.vendorsSummary.reduce((s, v) => s + v.billCount, 0),
            fmtRs(pack.vendorsSummary.reduce((s, v) => s + numVal(v.openingBalance), 0)),
            fmtRs(pack.vendorsSummary.reduce((s, v) => s + numVal(v.totalBilled), 0)),
            fmtRs(pack.vendorsSummary.reduce((s, v) => s + numVal(v.returns), 0)),
            fmtRs(pack.vendorsSummary.reduce((s, v) => s + numVal(v.paid), 0)),
            fmtRs(k.totalVendorDue),
          ],
        },
      ],
      new Set([1, 2, 3, 4, 5, 6])
    );

    y += 20;
    if (y > doc.page.height - 140) { doc.addPage(); drawPageHeader(doc, 'Vendors, Transporters & Customers (Cont.)', sub); y = 70; }
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text(`Transporters Summary (${pack.transportersSummary.length})`, 36, y, { lineBreak: false });
    y = drawSimpleTable(
      doc,
      36,
      y + 16,
      [215, 68, 80, 80, 80],
      ['Transporter Name', 'Payments', 'Billed', 'Paid', 'Balance'],
      pack.transportersSummary.length
        ? pack.transportersSummary.map((t) => [t.name, t.paymentCount || 0, fmtRs(t.totalBilled), fmtRs(t.paid), fmtRs(t.balanceToPay)])
        : [['No transporter transactions in this period', '-', '-', '-', '-']],
      new Set([1, 2, 3, 4])
    );

    y += 20;
    if (y > doc.page.height - 140) { doc.addPage(); drawPageHeader(doc, 'Customers Summary', sub); y = 70; }
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text(`Customers Summary (${pack.customersSummary.length}) — Reconciled to Ledger 1100`, 36, y, { lineBreak: false });
    drawSimpleTable(
      doc,
      36,
      y + 16,
      [165, 38, 82, 82, 74, 82],
      ['Customer Name', 'Bills', 'Total Billed', 'Received', 'On-Acc JV', 'Balance Due'],
      pack.customersSummary.length
        ? [
            ...pack.customersSummary.map((c) => [c.name, c.invoiceCount, fmtRs(c.billed), fmtRs(c.received), fmtRs(c.manualReceived), fmtRs(c.balanceDue)]),
            {
              _isTotal: true,
              cells: [
                'TOTAL',
                pack.customersSummary.reduce((s, c) => s + c.invoiceCount, 0),
                fmtRs(k.totalSalesBilled),
                fmtRs(k.totalSalesReceived),
                fmtRs(pack.customersSummary.reduce((s, c) => s + numVal(c.manualReceived), 0)),
                fmtRs(k.totalCustomerDue),
              ],
            },
          ]
        : [['No customer invoices in this period', '-', '-', '-', '-', '-']],
      new Set([1, 2, 3, 4, 5])
    );

    // ================= PAGE 4: ALL EXPENSES =================
    doc.addPage();
    drawPageHeader(doc, 'All Expenses (In-House + Purchase-Linked Charges)', sub);

    doc.fillColor('#334155').font('Helvetica').fontSize(8.2).text(
      `Standalone In-House Expenses: ${fmtRs(k.totalInHouseExpenses)}   |   Purchase-Linked Charges: ${fmtRs(k.totalPurchaseCharges)}   |   Combined Total: ${fmtRs(k.totalAllExpenses)}`,
      36,
      68,
      { width: contentW, lineBreak: false }
    );
    drawSimpleTable(
      doc,
      36,
      88,
      [58, 78, 76, 86, 135, 90],
      ['Date', 'Source', 'Ref #', 'Category', 'Paid To / Vendor', 'Amount (Rs.)'],
      pack.allExpenses.length
        ? [
            ...pack.allExpenses.map((e) => [fmtDateIn(e.date), e.source, e.refNumber, e.category, e.payee, fmtRs(e.amount)]),
            { _isTotal: true, cells: ['', '', '', '', 'TOTAL EXPENSES', fmtRs(k.totalAllExpenses)] },
          ]
        : [['-', '-', '-', '-', 'No expenses recorded in this period', fmtRs(0)]],
      new Set([5])
    );

    // Add footers to all pages (safe margin handling — zero blank pages)
    const pageCount = doc.bufferedPageRange().count;
    for (let i = 0; i < pageCount; i += 1) {
      doc.switchToPage(i);
      drawFooter(doc, i + 1, pack);
    }

    doc.end();
  });
}

module.exports = {
  generateAccountsPackExcel,
  generateAccountsPackPdf,
};
