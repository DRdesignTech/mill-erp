const { sendSuccess, sendCreated } = require('../utils/responses');
const accountService = require('../services/accounting/accountService');
const financialYearService = require('../services/accounting/financialYearService');
const journalService = require('../services/accounting/journalService');
const openingBalanceService = require('../services/accounting/openingBalanceService');
const reportService = require('../services/accounting/reportService');
const yearClosingService = require('../services/accounting/yearClosingService');

function actorCtx(req) {
  return {
    actorUserId: req.user?.id || null,
    ip: req.ip,
    requestId: req.requestId,
  };
}

async function listGroups(_req, res) {
  const data = await accountService.listAccountGroups();
  return sendSuccess(res, data);
}

async function listAccounts(req, res) {
  const { items, meta } = await accountService.listAccounts(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function getAccount(req, res) {
  const data = await accountService.getAccountById(req.params.id);
  return sendSuccess(res, data);
}

async function createAccount(req, res) {
  const data = await accountService.createAccount(req.body, actorCtx(req));
  return sendCreated(res, data);
}

async function updateAccount(req, res) {
  const data = await accountService.updateAccount(req.params.id, req.body, actorCtx(req));
  return sendSuccess(res, data);
}

async function listFinancialYears(_req, res) {
  const data = await financialYearService.listFinancialYears();
  return sendSuccess(res, data);
}

async function createFinancialYear(req, res) {
  const data = await financialYearService.createFinancialYear(req.body, actorCtx(req));
  return sendCreated(res, data);
}

async function getAccountingSettings(_req, res) {
  const data = await financialYearService.getAccountingSettings();
  return sendSuccess(res, data);
}

async function updateLockDate(req, res) {
  const data = await financialYearService.updateLockDate(req.body, actorCtx(req));
  return sendSuccess(res, data);
}

async function createJournalEntry(req, res) {
  const canControlManual = Boolean(req.userPermissions?.has('accounting.journal.control'));
  const data = await journalService.createManualVoucher(req.body, {
    ...actorCtx(req),
    canControlManual,
  });
  return sendCreated(res, data);
}

async function listJournalEntries(req, res) {
  const { items, meta } = await journalService.listJournalEntries(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function getJournalEntry(req, res) {
  const data = await journalService.getJournalEntryById(req.params.id);
  return sendSuccess(res, data);
}

async function reverseJournalEntry(req, res) {
  const data = await journalService.reverseJournalEntry(req.params.id, req.body, actorCtx(req));
  return sendCreated(res, data);
}

async function previewOpeningBalances(req, res) {
  const data = await openingBalanceService.previewOpeningBalances(req.body || {});
  return sendSuccess(res, data);
}

async function postOpeningBalances(req, res) {
  const data = await openingBalanceService.postOpeningBalances(req.body || {}, actorCtx(req));
  return sendCreated(res, data);
}

async function getAccountLedgerReport(req, res) {
  const { report, meta } = await reportService.getAccountLedgerReport(req.validatedQuery || req.query);
  return sendSuccess(res, report, meta);
}

async function getPartyStatementReport(req, res) {
  const { report, meta } = await reportService.getPartyStatementReport(req.validatedQuery || req.query);
  return sendSuccess(res, report, meta);
}

async function getTrialBalanceReport(req, res) {
  const data = await reportService.getTrialBalanceReport(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function closeFinancialYear(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await yearClosingService.closeFinancialYear(id, req.validatedBody || req.body || {}, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

async function reopenFinancialYear(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await yearClosingService.reopenFinancialYear(id, req.validatedBody || req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

module.exports = {
  listGroups,
  listAccounts,
  getAccount,
  createAccount,
  updateAccount,
  listFinancialYears,
  createFinancialYear,
  closeFinancialYear,
  reopenFinancialYear,
  getAccountingSettings,
  updateLockDate,
  createJournalEntry,
  listJournalEntries,
  getJournalEntry,
  reverseJournalEntry,
  previewOpeningBalances,
  postOpeningBalances,
  getAccountLedgerReport,
  getPartyStatementReport,
  getTrialBalanceReport,
};
