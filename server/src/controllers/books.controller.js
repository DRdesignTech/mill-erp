const { sendSuccess } = require('../utils/responses');
const booksService = require('../services/books/booksService');

async function getDayBook(req, res) {
  const { report, meta } = await booksService.getDayBook(req.validatedQuery || req.query);
  return sendSuccess(res, report, meta);
}

async function getCashBook(req, res) {
  const { report, meta } = await booksService.getCashBook(req.validatedQuery || req.query);
  return sendSuccess(res, report, meta);
}

async function getBankBook(req, res) {
  const { report, meta } = await booksService.getBankBook(req.validatedQuery || req.query);
  return sendSuccess(res, report, meta);
}

async function getGeneralLedger(req, res) {
  const data = await booksService.getGeneralLedger(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function getAccountStatement(req, res) {
  const { id } = req.validatedParams || req.params;
  const { report, meta } = await booksService.getAccountStatement(id, req.validatedQuery || req.query);
  return sendSuccess(res, report, meta);
}

module.exports = {
  getDayBook,
  getCashBook,
  getBankBook,
  getGeneralLedger,
  getAccountStatement,
};
