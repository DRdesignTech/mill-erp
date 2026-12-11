import { simulateApi } from '@/services/apiClient';
import { ROLES } from '@/utils/constants';

export const authService = {
  async login({ email, password, users }) {
    return simulateApi(() => {
      const normalized = String(email || '').trim().toLowerCase();
      const user = users.find((u) => u.email.toLowerCase() === normalized);
      if (!user) {
        throw new Error('No user account found with this email.');
      }
      if (user.status !== 'Active') {
        throw new Error('This user account is deactivated. Contact the Owner.');
      }
      if (password !== 'demo123' && password !== user.customPassword) {
        throw new Error('Invalid password. Use demo123 for demo accounts.');
      }
      return {
        user,
        role: ROLES.find((r) => r.code === user.roleCode) || ROLES[0],
        sessionToken: `demo-jwt-${user.id}-${Date.now()}`,
      };
    }, 260);
  },

  async switchRole({ roleCode, users }) {
    return simulateApi(() => {
      const user = users.find((u) => u.roleCode === roleCode && u.status === 'Active');
      if (!user) throw new Error(`No active demo user for role ${roleCode}`);
      return {
        user,
        role: ROLES.find((r) => r.code === user.roleCode) || ROLES[0],
        sessionToken: `demo-jwt-${user.id}-${Date.now()}`,
      };
    }, 200);
  },

  async requestPasswordReset({ email }) {
    return simulateApi(() => {
      if (!email) throw new Error('Email is required');
      return { sent: true, email, resetToken: 'DEMO-RESET-2026' };
    }, 300);
  },

  async resetPassword({ token, newPassword }) {
    return simulateApi(() => {
      if (!token) throw new Error('Reset token missing');
      if (!newPassword || newPassword.length < 6) {
        throw new Error('Password must be at least 6 characters');
      }
      return { success: true };
    }, 280);
  },
};
