export function getActorMeta(getState) {
  const user = getState().auth.currentUser;
  return {
    userId: user?.id || 'usr-ow',
    userName: user?.name || 'System User',
    roleCode: user?.roleCode || 'OW',
  };
}
