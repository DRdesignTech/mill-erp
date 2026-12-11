import { simulateApi, generateId } from '@/services/apiClient';

export const accountingService = {
  saveAccount: (account) =>
    simulateApi(() => ({
      ...account,
      id: account.id || generateId('acc'),
    })),

  saveJournalVoucher: (voucher) =>
    simulateApi(() => ({
      ...voucher,
      id: voucher.id || generateId('jv'),
    })),

  uploadBankStatement: (stmt) =>
    simulateApi(() => ({
      ...stmt,
      id: stmt.id || generateId('stmt'),
      uploadedAt: new Date().toISOString(),
    }), 350),
};
