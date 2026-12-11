import { simulateApi, generateId } from '@/services/apiClient';

export const adminService = {
  saveUser: (user) =>
    simulateApi(() => ({
      ...user,
      id: user.id || generateId('usr'),
      createdAt: user.createdAt || '2026-12-04T10:30:00+05:30',
    })),

  updateUserStatus: ({ id, status }) => simulateApi(() => ({ id, status })),

  saveRolePermissions: ({ roleCode, permissions }) =>
    simulateApi(() => ({ roleCode, permissions })),

  saveApprovalRules: (rules) => simulateApi(() => rules),

  saveCompanySettings: (settings) => simulateApi(() => settings),
};
