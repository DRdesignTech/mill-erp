import { simulateApi, generateId } from '@/services/apiClient';

export const salesFinanceService = {
  saveInvoice: (invoice) =>
    simulateApi(() => ({
      ...invoice,
      id: invoice.id || generateId('inv'),
    })),

  saveSalesNote: (note) =>
    simulateApi(() => ({
      ...note,
      id: note.id || generateId('sn'),
    })),

  saveReceipt: (receipt) =>
    simulateApi(() => ({
      ...receipt,
      id: receipt.id || generateId('rct'),
    })),

  savePayment: (payment) =>
    simulateApi(() => ({
      ...payment,
      id: payment.id || generateId('pay'),
    })),

  saveExpense: (expense) =>
    simulateApi(() => ({
      ...expense,
      id: expense.id || generateId('exp'),
    })),
};
