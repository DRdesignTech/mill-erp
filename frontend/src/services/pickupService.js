import { simulateApi, generateId } from '@/services/apiClient';

export const pickupService = {
  savePickup: (pickup) =>
    simulateApi(() => ({
      ...pickup,
      id: pickup.id || generateId('pkp'),
    })),
};
