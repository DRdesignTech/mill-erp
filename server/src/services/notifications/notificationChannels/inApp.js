/**
 * In-app notification channel adapter (M8).
 * Email / SMS / WhatsApp channels are intentionally NOT installed in M8;
 * future channels can implement the same { deliver(tx, notifications) } interface.
 */
async function deliver(tx, items) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const results = [];
  for (const item of items) {
    results.push(item);
  }
  return results;
}

module.exports = {
  channel: 'in_app',
  deliver,
};
