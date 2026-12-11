// Simulated async network helper (200-450 ms delay, no real backend calls)

export function delay(ms) {
  const wait = typeof ms === 'number' ? ms : 220 + Math.floor(Math.random() * 180);
  return new Promise((resolve) => setTimeout(resolve, wait));
}

export async function simulateApi(fn, ms) {
  await delay(ms);
  return typeof fn === 'function' ? fn() : fn;
}

export function generateId(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
