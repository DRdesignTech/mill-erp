const express = require('express');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const authController = require('../controllers/auth.controller');
const roleController = require('../controllers/role.controller');
const healthRoutes = require('./health.routes');
const authRoutes = require('./auth.routes');
const userRoutes = require('./user.routes');
const roleRoutes = require('./role.routes');
const activityRoutes = require('./activity.routes');
const fileRoutes = require('./file.routes');
const settingsRoutes = require('./settings.routes');
const vendorTypeRoutes = require('./vendorType.routes');
const productCategoryRoutes = require('./productCategory.routes');
const productRoutes = require('./product.routes');
const warehouseRoutes = require('./warehouse.routes');
const companyBankRoutes = require('./companyBank.routes');
const partyImportRoutes = require('./partyImport.routes');
const partyRoutes = require('./party.routes');
const lookupRoutes = require('./lookup.routes');
const accountingRoutes = require('./accounting.routes');
const purchaseRoutes = require('./purchase.routes');
const purchaseReturnRoutes = require('./purchaseReturn.routes');
const approvalRoutes = require('./approval.routes');
const purchaseImportRoutes = require('./purchaseImport.routes');
const pickupRoutes = require('./pickup.routes');
const inventoryRoutes = require('./inventory.routes');
const salesInvoiceRoutes = require('./salesInvoice.routes');
const receiptRoutes = require('./receipt.routes');
const financeRoutes = require('./finance.routes');
const publicRoutes = require('./public.routes');
const paymentRoutes = require('./payment.routes');
const { expenseRouter, expenseCategoryRouter } = require('./expense.routes');
const noteRoutes = require('./note.routes');
const salesReturnRoutes = require('./salesReturn.routes');
const booksRoutes = require('./books.routes');
const stockValuationRoutes = require('./stockValuation.routes');
const financialsRoutes = require('./financials.routes');
const gstRoutes = require('./gst.routes');
const financialYearsRoutes = require('./financialYears.routes');
const bankRoutes = require('./bank.routes');
const notificationRoutes = require('./notification.routes');
const documentRoutes = require('./document.routes');
const dashboardRoutes = require('./dashboard.routes');
const reportRoutes = require('./report.routes');
const productionRoutes = require('./production.routes');
const reportController = require('../controllers/report.controller');
const documentController = require('../controllers/document.controller');
require('../services/bank/bankJobWorker');
require('../services/notifications/notificationJobWorker');
require('../services/reports/exportService');
const financeController = require('../controllers/finance.controller');
const expenseController = require('../controllers/expense.controller');
// Register M5 inventory/pickup hooks on M3 approval/cancellation pipelines and M4 job queue
require('../services/inventory/m5PurchaseHooks');
require('../services/inventory/inventoryJobWorker');
require('../services/finance/overdueJobWorker');
const purchaseController = require('../controllers/purchase.controller');
const validate = require('../middlewares/validate');
const { z } = require('zod');

const router = express.Router();

// M0 routes
router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.get('/me', authenticate, authController.me);
router.patch(
  '/me',
  authenticate,
  validate({
    body: z.object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120).optional(),
      mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Mobile must be a 10-digit Indian mobile number').optional(),
    }),
  }),
  authController.updateMe
);
router.use('/users', userRoutes);
router.use('/roles', roleRoutes);
router.get('/permissions', authenticate, requirePermission('admin.roles'), roleController.listPermissions);
router.use('/activity', activityRoutes);
router.use('/files', fileRoutes);
router.use('/settings', settingsRoutes);

// M1 Master Data routes (mount /parties/import before /parties/:id)
router.use('/vendor-types', vendorTypeRoutes);
router.use('/product-categories', productCategoryRoutes);
router.use('/products', productRoutes);
router.use('/warehouses', warehouseRoutes);
router.use('/company-bank-accounts', companyBankRoutes);
router.use('/parties/import', partyImportRoutes);
router.use('/parties', partyRoutes);
router.use('/lookups', lookupRoutes);

// M2 Accounting Core routes
router.use('/accounting', accountingRoutes);

// M3 Purchases, Returns, Approvals & History routes
router.use('/purchases', purchaseRoutes);
router.use('/purchase-returns', purchaseReturnRoutes);
router.use('/approvals', approvalRoutes);

// M4 Excel Automation routes
router.use('/imports/purchases', purchaseImportRoutes);

// M5 Pickup & Inventory routes
router.use('/pickups', pickupRoutes);
router.use('/stock', inventoryRoutes);
router.get(
  '/vendors/:id/purchase-history',
  authenticate,
  requirePermission('purchases.history.view'),
  validate({
    params: z.object({ id: z.string().uuid('Invalid vendor ID') }),
    query: z.object({
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().max(100).optional(),
      from: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
      to: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
      status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED']).optional()),
    }),
  }),
  purchaseController.getVendorPurchaseHistory
);

// M6 Sales, Receipts, Outstanding & Finance Settings routes (Part A)
router.use('/public', publicRoutes);
router.use('/sales-invoices', salesInvoiceRoutes);
router.use('/receipts', receiptRoutes);
router.use('/finance', financeRoutes);

const customerIdParamSchema = z.object({ id: z.string().uuid('Invalid customer ID') });
const customerHistoryQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED']).optional()),
  paymentMode: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']).optional()),
  from: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  to: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
});
const customerOutstandingReportQuery = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  asOfDate: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  overdueOnly: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['true', 'false']).optional()),
  nonZeroOnly: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['true', 'false']).optional()),
});

router.get(
  '/customers/:id/outstanding',
  authenticate,
  requireAnyPermission(['outstanding.view', 'customers.view', 'receipts.view']),
  validate({
    params: customerIdParamSchema,
    query: z.object({ asOfDate: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()) }),
  }),
  financeController.getCustomerOutstanding
);
router.get(
  '/customers/:id/payment-history',
  authenticate,
  requireAnyPermission(['outstanding.view', 'receipts.view', 'receipts.view.all']),
  validate({ params: customerIdParamSchema, query: customerHistoryQuerySchema }),
  financeController.getCustomerPaymentHistory
);
router.get(
  '/reports/customer-outstanding',
  authenticate,
  requireAnyPermission(['outstanding.view', 'reports.finance', 'reports.sales']),
  validate({ query: customerOutstandingReportQuery }),
  financeController.getCustomerOutstandingReport
);

// M6 Sales, Money & Reports routes (Part B)
router.use('/payments', paymentRoutes);
router.use('/expense-categories', expenseCategoryRouter);
router.use('/expenses', expenseRouter);
router.use('/notes', noteRoutes);
router.use('/sales-returns', salesReturnRoutes);

const vendorIdParamSchema = z.object({ id: z.string().uuid('Invalid vendor ID') });
const vendorHistoryQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED']).optional()),
  paymentMode: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']).optional()),
  from: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  to: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
});
const vendorOutstandingReportQuery = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  asOfDate: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  overdueOnly: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['true', 'false']).optional()),
  nonZeroOnly: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['true', 'false']).optional()),
});

router.get(
  '/vendors/:id/outstanding',
  authenticate,
  requireAnyPermission(['vendors.view', 'payments.view', 'reports.finance', 'reports.purchase']),
  validate({
    params: vendorIdParamSchema,
    query: z.object({ asOfDate: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()) }),
  }),
  financeController.getVendorOutstanding
);
router.get(
  '/vendors/:id/payment-history',
  authenticate,
  requireAnyPermission(['payments.view', 'reports.finance', 'reports.purchase']),
  validate({ params: vendorIdParamSchema, query: vendorHistoryQuerySchema }),
  financeController.getVendorPaymentHistory
);
router.get(
  '/reports/vendor-outstanding',
  authenticate,
  requireAnyPermission(['reports.finance', 'reports.purchase', 'payments.view']),
  validate({ query: vendorOutstandingReportQuery }),
  financeController.getVendorOutstandingReport
);
router.get(
  '/reports/expenses/by-category',
  authenticate,
  requireAnyPermission(['expenses.view', 'reports.finance']),
  validate({
    query: z.object({
      from: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
      to: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
    }),
  }),
  expenseController.getByCategoryReport
);

// M7 Part A Books, Stock Valuation, Financial Statements, GST & Year Closing routes
router.use('/books', booksRoutes);
router.use('/stock-valuation', stockValuationRoutes);
router.use('/reports', financialsRoutes);
router.use('/gst', gstRoutes);
router.use('/financial-years', financialYearsRoutes);
router.use('/bank', bankRoutes);

// M8 Part A: Notifications & Document Centre routes
router.use('/notifications', notificationRoutes);
router.use('/documents', documentRoutes);
router.get(
  '/vendors/:id/documents',
  authenticate,
  requirePermission('documents.view'),
  validate({ params: vendorIdParamSchema }),
  documentController.byParty
);
router.get(
  '/customers/:id/documents',
  authenticate,
  requirePermission('documents.view'),
  validate({ params: customerIdParamSchema }),
  documentController.byParty
);

// M8 Part B: Dashboard, Unified 14-Report Registry & Async Export Endpoints
router.use('/production', productionRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/reports', reportRoutes);
router.get(
  '/report-exports/:id',
  authenticate,
  validate({ params: z.object({ id: z.string().uuid('Invalid export ID') }) }),
  reportController.getExportStatus
);
router.get(
  '/report-exports/:id/download',
  authenticate,
  validate({ params: z.object({ id: z.string().uuid('Invalid export ID') }) }),
  reportController.downloadExport
);

module.exports = router;
