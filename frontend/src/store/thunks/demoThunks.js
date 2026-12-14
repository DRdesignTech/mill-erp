import { resetDemoAction } from '@/store/actions';

export function resetAllDemoData(dispatch) {
  try {
    localStorage.removeItem('mill_erp_state_v1');
  } catch {
    // ignore storage errors
  }
  dispatch(resetDemoAction());
}
