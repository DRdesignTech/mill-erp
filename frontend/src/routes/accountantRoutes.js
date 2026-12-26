import { lazy } from 'react';

export const accountantRouteConfigs = [
  { path: '/sales/returns', permission: 'sales.notes', Component: lazy(() => import('@/pages/accountant/SalesNotesPage')) },
  { path: '/sales/returns/new', permission: 'sales.notes', Component: lazy(() => import('@/pages/accountant/SalesReturnFormPage')) },
  { path: '/sales/notes', permission: 'sales.notes', Component: lazy(() => import('@/pages/accountant/SalesNotesPage')) },
  { path: '/receipts', permission: 'receipts.view', Component: lazy(() => import('@/pages/accountant/receipts/ReceiptListPage')) },
  { path: '/receipts/new', permission: 'receipts.create', Component: lazy(() => import('@/pages/accountant/receipts/ReceiptFormPage')) },
  { path: '/receipts/:id', permission: 'receipts.view', Component: lazy(() => import('@/pages/accountant/receipts/ReceiptDetailPage')) },
  { path: '/payments', permission: 'payments.view', Component: lazy(() => import('@/pages/accountant/PaymentsPage')) },
  { path: '/expenses', permission: 'expenses.view', Component: lazy(() => import('@/pages/accountant/ExpensesPage')) },
  { path: '/accounting/accounts', permission: 'accounting.view', Component: lazy(() => import('@/pages/accountant/accounting/ChartOfAccountsPage')) },
  { path: '/accounting/vouchers', permission: 'accounting.view', Component: lazy(() => import('@/pages/accountant/accounting/JournalVouchersPage')) },
  { path: '/accounting/ledgers', permission: 'accounting.view', Component: lazy(() => import('@/pages/accountant/accounting/LedgersPage')) },
  { path: '/accounting/books', permission: 'accounting.view', Component: lazy(() => import('@/pages/accountant/accounting/BooksPage')) },
  { path: '/accounting/statements', permission: 'accounting.view', Component: lazy(() => import('@/pages/accountant/accounting/FinancialStatementsPage')) },
  { path: '/bank/statements', permission: 'bank.view', Component: lazy(() => import('@/pages/accountant/bank/BankStatementsPage')) },
  { path: '/bank/reconcile/:id', permission: 'bank.view', Component: lazy(() => import('@/pages/accountant/bank/BankReconcilePage')) },
];
