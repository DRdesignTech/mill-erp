import { simulateApi, generateId } from '@/services/apiClient';

export const inventoryService = {
  saveMovement: (movement) =>
    simulateApi(() => ({
      ...movement,
      id: movement.id || generateId('mv'),
    })),

  saveOpeningStock: (entry) =>
    simulateApi(() => ({
      ...entry,
      id: entry.id || generateId('op'),
    })),

  saveProductionBatch: (batch) =>
    simulateApi(() => ({
      ...batch,
      id: batch.id || generateId('prod'),
    })),
};
