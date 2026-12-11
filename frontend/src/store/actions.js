import { createAction } from '@reduxjs/toolkit';

export const resetDemoAction = createAction('app/resetDemo');
export const addActivityLog = createAction('admin/addActivityLog');
export const addNotification = createAction('admin/addNotification');
export const pushToast = createAction('admin/pushToast');
export const dismissToast = createAction('admin/dismissToast');
