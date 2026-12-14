import { createAsyncThunk } from '@reduxjs/toolkit';
import { getActorMeta } from '@/store/thunks/actorHelper';
import { delay } from '@/services/apiClient';

export const approveBankMatchThunk = createAsyncThunk(
  'bankReconciliation/approveMatch',
  async (
    { statementId, rowId, matchedType, matchedId, matchedVoucherNumber, suggestedPartyName },
    { getState, rejectWithValue }
  ) => {
    try {
      await delay(260);
      const actor = getActorMeta(getState);
      return {
        statementId,
        rowId,
        matchedType,
        matchedId,
        matchedVoucherNumber,
        approvedBy: actor.userId,
        approvedAt: new Date().toISOString(),
        patch: {
          status: 'Matched',
          matchedType,
          matchedId,
          matchedVoucherNumber,
          suggestedPartyName,
          matchReason: `Reconciled & approved by ${actor.userName}`,
        },
        metaFeedback: {
          activityLog: {
            ...actor,
            module: 'Bank Reconciliation',
            action: 'Matched',
            details: `Approved bank match with ${matchedVoucherNumber || matchedId}`,
          },
          toast: { type: 'success', title: 'Bank Match Approved', message: `Matched against ${matchedVoucherNumber}.` },
        },
      };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to approve bank match');
    }
  }
);
