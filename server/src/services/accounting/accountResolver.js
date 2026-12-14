const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');

let cacheByCode = null;
let cacheById = null;

function invalidateAccountCache() {
  cacheByCode = null;
  cacheById = null;
}

async function ensureCacheLoaded(tx) {
  if (cacheByCode && cacheById) {
    return { byCode: cacheByCode, byId: cacheById };
  }
  const client = tx || prisma;
  const accounts = await client.account.findMany({
    include: {
      group: { select: { id: true, code: true, name: true, nature: true } },
    },
  });

  const nextByCode = new Map();
  const nextById = new Map();
  for (const acc of accounts) {
    nextByCode.set(acc.code, acc);
    nextById.set(acc.id, acc);
  }
  cacheByCode = nextByCode;
  cacheById = nextById;
  return { byCode: cacheByCode, byId: cacheById };
}

async function resolveAccountByCode(tx, code) {
  const { byCode } = await ensureCacheLoaded(tx);
  let account = byCode.get(String(code));
  if (!account && tx) {
    invalidateAccountCache();
    const refreshed = await ensureCacheLoaded(tx);
    account = refreshed.byCode.get(String(code));
  }
  if (!account) {
    throw new AppError('NOT_FOUND', `Ledger account with code "${code}" not found`);
  }
  return account;
}

async function resolveAccountById(tx, id) {
  const { byId } = await ensureCacheLoaded(tx);
  let account = byId.get(id);
  if (!account && tx) {
    invalidateAccountCache();
    const refreshed = await ensureCacheLoaded(tx);
    account = refreshed.byId.get(id);
  }
  if (!account) {
    throw new AppError('NOT_FOUND', `Ledger account "${id}" not found`);
  }
  return account;
}

module.exports = {
  invalidateAccountCache,
  ensureCacheLoaded,
  resolveAccountByCode,
  resolveAccountById,
};
