const productService = require('../services/product.service');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function listCategories(req, res) {
  const { items, meta } = await productService.listCategories(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function createCategory(req, res) {
  const created = await productService.createCategory(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function updateCategory(req, res) {
  const updated = await productService.updateCategory(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function listProducts(req, res) {
  const { items, meta } = await productService.listProducts(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function getProduct(req, res) {
  const product = await productService.getProductById(req.params.id);
  return sendSuccess(res, product);
}

async function createProduct(req, res) {
  const created = await productService.createProduct(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function updateProduct(req, res) {
  const updated = await productService.updateProduct(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function activateProduct(req, res) {
  const updated = await productService.setProductActive(req.params.id, true, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function deactivateProduct(req, res) {
  const updated = await productService.setProductActive(req.params.id, false, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

module.exports = {
  listCategories,
  createCategory,
  updateCategory,
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  activateProduct,
  deactivateProduct,
};
