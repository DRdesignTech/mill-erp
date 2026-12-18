const { sendSuccess } = require('../utils/responses');
const bankImportService = require('../services/bank/bankImportService');
const matchingService = require('../services/bank/matchingService');
const reconciliationService = require('../services/bank/reconciliationService');
const { runBankUnmatchedAgingCheck } = require('../services/bank/bankJobWorker');

function ctx(req) {
  return {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  };
}

async function uploadStatement(req, res) {
  const body = req.validatedBody || req.body || {};
  const data = await bankImportService.uploadBankStatement(
    {
      file: req.file,
      companyBankAccountId: body.companyBankAccountId,
      templateId: body.templateId || null,
      pdfPassword: body.pdfPassword || null,
    },
    ctx(req)
  );
  return sendSuccess(res, data, undefined, 201);
}

async function listStatements(req, res) {
  const { items, meta } = await bankImportService.listBankStatements(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function getStatement(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await bankImportService.getBankStatementById(id);
  return sendSuccess(res, data);
}

async function listStatementRows(req, res) {
  const { id } = req.validatedParams || req.params;
  const { items, meta } = await bankImportService.listStatementRows(id, req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function reprocessStatement(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await bankImportService.reprocessBankStatement(id, req.validatedBody || req.body || {}, ctx(req));
  return sendSuccess(res, data);
}

async function commitStatement(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await bankImportService.commitBankStatement(id, ctx(req));
  return sendSuccess(res, data);
}

async function discardStatement(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await bankImportService.discardBankStatement(id, req.validatedBody || req.body || {}, ctx(req));
  return sendSuccess(res, data);
}

async function editRow(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await bankImportService.editStatementRow(id, req.validatedBody || req.body || {}, ctx(req));
  return sendSuccess(res, data);
}

async function ignoreRow(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await bankImportService.ignoreStatementRow(id, req.validatedBody || req.body || {}, ctx(req));
  return sendSuccess(res, data);
}

async function createVoucherFromRow(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await matchingService.createVoucherFromBankRow(id, req.validatedBody || req.body || {}, ctx(req));
  return sendSuccess(res, data, undefined, 201);
}

async function runStatementMatching(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await matchingService.runMatchingForStatement(id, ctx(req));
  return sendSuccess(res, data);
}

async function listStatementMatches(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await matchingService.listStatementMatches(id, req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function approveMatch(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await matchingService.approveMatch(id, ctx(req));
  return sendSuccess(res, data);
}

async function rejectMatch(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await matchingService.rejectMatch(id, req.validatedBody || req.body || {}, ctx(req));
  return sendSuccess(res, data);
}

async function manualMatch(req, res) {
  const data = await matchingService.createManualMatch(req.validatedBody || req.body, ctx(req));
  return sendSuccess(res, data, undefined, 201);
}

async function unmatch(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await matchingService.unmatch(id, req.validatedBody || req.body || {}, ctx(req));
  return sendSuccess(res, data);
}

async function getReconciliationReport(req, res) {
  const data = await reconciliationService.getBankReconciliationReport(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function getReconciliationSummary(req, res) {
  const data = await reconciliationService.getBankReconciliationSummary(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function getBookItems(req, res) {
  const { items, meta } = await reconciliationService.listUnreconciledBookItemsQuery(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function getBankItems(req, res) {
  const { items, meta } = await reconciliationService.listUnmatchedBankRowsQuery(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function runAgingCheck(req, res) {
  const data = await runBankUnmatchedAgingCheck(req.validatedBody || req.body || {});
  return sendSuccess(res, data);
}

async function listTemplates(req, res) {
  const data = await bankImportService.listTemplates(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function createTemplate(req, res) {
  const data = await bankImportService.createTemplate(req.validatedBody || req.body, ctx(req));
  return sendSuccess(res, data, undefined, 201);
}

async function deleteTemplate(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await bankImportService.deleteTemplate(id);
  return sendSuccess(res, data);
}

async function listAliases(req, res) {
  const data = await bankImportService.listPartyAliases(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function createAlias(req, res) {
  const data = await bankImportService.createPartyAlias(req.validatedBody || req.body, ctx(req));
  return sendSuccess(res, data, undefined, 201);
}

module.exports = {
  uploadStatement,
  listStatements,
  getStatement,
  listStatementRows,
  reprocessStatement,
  commitStatement,
  discardStatement,
  editRow,
  ignoreRow,
  createVoucherFromRow,
  runStatementMatching,
  listStatementMatches,
  approveMatch,
  rejectMatch,
  manualMatch,
  unmatch,
  getReconciliationReport,
  getReconciliationSummary,
  getBookItems,
  getBankItems,
  runAgingCheck,
  listTemplates,
  createTemplate,
  deleteTemplate,
  listAliases,
  createAlias,
};
