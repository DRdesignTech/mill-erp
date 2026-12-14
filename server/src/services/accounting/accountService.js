const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { parsePagination } = require('../../utils/pagination');
const { formatMoney, formatBalanceByNormalSide, toDecimal } = require('../../utils/money');
const { BANK_GROUP_CODE, BANK_LEDGER_START_CODE, SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { logActivity } = require('../activity.service');
const { invalidateAccountCache } = require('./accountResolver');

const PROTECTED_SYSTEM_CODES = new Set([
  SYSTEM_ACCOUNT_CODES.CASH_IN_HAND,
  SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS,
  SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS,
  SYSTEM_ACCOUNT_CODES.OPENING_BALANCE_EQUITY,
  SYSTEM_ACCOUNT_CODES.ROUND_OFF_GAIN,
  SYSTEM_ACCOUNT_CODES.ROUND_OFF_LOSS,
]);

function deriveNormalSideFromNature(nature) {
  if (nature === 'ASSET' || nature === 'EXPENSE') return 'DEBIT';
  return 'CREDIT';
}

async function listAccountGroups() {
  return prisma.accountGroup.findMany({
    orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    include: {
      _count: { select: { accounts: true } },
    },
  });
}

async function listAccounts(query = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['code', 'name', 'createdAt'],
    'code'
  );

  const where = {};
  if (query.groupId) where.groupId = query.groupId;
  if (query.groupCode) where.group = { code: query.groupCode };
  if (query.nature) where.group = { ...(where.group || {}), nature: query.nature };
  if (query.controlType) where.controlType = query.controlType;
  if (query.isActive !== undefined && query.isActive !== '') {
    where.isActive = String(query.isActive) === 'true';
  }
  if (query.allowManualPosting !== undefined && query.allowManualPosting !== '') {
    where.allowManualPosting = String(query.allowManualPosting) === 'true';
  }
  if (q) {
    where.OR = [
      { code: { contains: q, mode: 'insensitive' } },
      { name: { contains: q, mode: 'insensitive' } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.account.findMany({
      where,
      skip,
      take,
      orderBy,
      include: {
        group: { select: { id: true, code: true, name: true, nature: true } },
        parent: { select: { id: true, code: true, name: true } },
        companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true, isDefault: true } },
      },
    }),
    prisma.account.count({ where }),
  ]);

  return { items, meta: { page, pageSize, total } };
}

async function getAccountById(id) {
  const account = await prisma.account.findUnique({
    where: { id },
    include: {
      group: { select: { id: true, code: true, name: true, nature: true } },
      parent: { select: { id: true, code: true, name: true } },
      children: { select: { id: true, code: true, name: true, isActive: true }, orderBy: { code: 'asc' } },
      companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true, isDefault: true } },
    },
  });

  if (!account) {
    throw new AppError('NOT_FOUND', 'Account not found');
  }

  const aggRows = await prisma.$queryRaw`
    SELECT
      COALESCE(SUM("debit"), 0)::text AS total_debit,
      COALESCE(SUM("credit"), 0)::text AS total_credit
    FROM "journal_lines"
    WHERE "account_id" = ${id}::uuid
  `;

  const row = aggRows[0] || { total_debit: '0.00', total_credit: '0.00' };
  const currentBalance = formatBalanceByNormalSide(row.total_debit, row.total_credit, account.normalSide);

  return {
    ...account,
    totalDebit: formatMoney(row.total_debit),
    totalCredit: formatMoney(row.total_credit),
    currentBalance,
  };
}

async function createAccount(data, { actorUserId, ip = null, requestId = null }) {
  const created = await prisma.$transaction(async (tx) => {
    const group = await tx.accountGroup.findUnique({ where: { id: data.groupId } });
    if (!group) {
      throw new AppError('VALIDATION_ERROR', 'Account group not found', [
        { field: 'groupId', message: 'Invalid account group ID' },
      ]);
    }

    const dupCode = await tx.account.findUnique({ where: { code: data.code } });
    if (dupCode) {
      throw new AppError('CONFLICT', `Account code "${data.code}" already exists`);
    }

    if (data.parentId) {
      const parent = await tx.account.findUnique({ where: { id: data.parentId } });
      if (!parent) {
        throw new AppError('VALIDATION_ERROR', 'Parent account not found', [
          { field: 'parentId', message: 'Invalid parent account ID' },
        ]);
      }
    }

    const controlType = data.controlType || 'NONE';
    const allowManualPosting = controlType === 'NONE'
      ? (data.allowManualPosting ?? true)
      : false;
    const normalSide = data.normalSide || deriveNormalSideFromNature(group.nature);

    const account = await tx.account.create({
      data: {
        code: data.code,
        name: data.name.trim(),
        groupId: group.id,
        parentId: data.parentId || null,
        controlType,
        isSystem: false,
        isActive: data.isActive ?? true,
        allowManualPosting,
        normalSide,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
      include: {
        group: { select: { id: true, code: true, name: true, nature: true } },
        parent: { select: { id: true, code: true, name: true } },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'ACCOUNT_CREATED',
      entityType: 'account',
      entityId: account.id,
      after: { code: account.code, name: account.name, groupCode: group.code, normalSide: account.normalSide },
      ip,
      requestId,
    });

    return account;
  });

  invalidateAccountCache();
  return created;
}

async function updateAccount(id, data, { actorUserId, ip = null, requestId = null }) {
  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.account.findUnique({
      where: { id },
      include: { group: true },
    });
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Account not found');
    }
    if (data.version !== undefined && data.version !== existing.version) {
      throw new AppError('CONFLICT', 'Account was modified by another request; refresh and retry');
    }

    if (data.code !== undefined && data.code !== existing.code) {
      if (existing.isSystem) {
        throw new AppError('VALIDATION_ERROR', 'System account code cannot be changed', [
          { field: 'code', message: 'System account code is immutable' },
        ]);
      }
      const usedLines = await tx.journalLine.count({ where: { accountId: id } });
      if (usedLines > 0) {
        throw new AppError('CONFLICT', 'Account code is immutable once journal lines exist for this account');
      }
      const dupCode = await tx.account.findFirst({ where: { code: data.code, NOT: { id } } });
      if (dupCode) {
        throw new AppError('CONFLICT', `Account code "${data.code}" already exists`);
      }
    }

    let nextGroup = existing.group;
    if (data.groupId && data.groupId !== existing.groupId) {
      nextGroup = await tx.accountGroup.findUnique({ where: { id: data.groupId } });
      if (!nextGroup) {
        throw new AppError('VALIDATION_ERROR', 'Account group not found', [
          { field: 'groupId', message: 'Invalid account group ID' },
        ]);
      }
    }

    if (data.isActive === false && existing.isActive) {
      if (PROTECTED_SYSTEM_CODES.has(existing.code)) {
        throw new AppError('VALIDATION_ERROR', `System account ${existing.code} (${existing.name}) cannot be deactivated`);
      }
      if (existing.companyBankAccountId) {
        const balRows = await tx.$queryRaw`
          SELECT COALESCE(SUM("debit" - "credit"), 0)::text AS net_balance
          FROM "journal_lines"
          WHERE "account_id" = ${id}::uuid
        `;
        if (!toDecimal(balRows[0]?.net_balance || '0').isZero()) {
          throw new AppError('CONFLICT', 'Cannot deactivate bank ledger account while its balance is non-zero');
        }
      }
    }

    const nextNormalSide = data.normalSide ||
      (data.groupId && data.groupId !== existing.groupId
        ? deriveNormalSideFromNature(nextGroup.nature)
        : existing.normalSide);

    const saved = await tx.account.update({
      where: { id },
      data: {
        code: data.code ?? existing.code,
        name: data.name !== undefined ? data.name.trim() : existing.name,
        groupId: nextGroup.id,
        isActive: data.isActive !== undefined ? data.isActive : existing.isActive,
        allowManualPosting:
          data.allowManualPosting !== undefined && existing.controlType === 'NONE'
            ? data.allowManualPosting
            : existing.allowManualPosting,
        normalSide: nextNormalSide,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
      include: {
        group: { select: { id: true, code: true, name: true, nature: true } },
        parent: { select: { id: true, code: true, name: true } },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'ACCOUNT_UPDATED',
      entityType: 'account',
      entityId: saved.id,
      before: { code: existing.code, name: existing.name, isActive: existing.isActive, groupId: existing.groupId },
      after: { code: saved.code, name: saved.name, isActive: saved.isActive, groupId: saved.groupId },
      ip,
      requestId,
    });

    return saved;
  });

  invalidateAccountCache();
  return updated;
}

/**
 * Called inside companyBank.service create transaction.
 * Names ledger account from bank name + last 4 digits (never full account number).
 */
async function createLedgerAccountForCompanyBank(tx, bank, { actorUserId }) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(928172)`;

  const bankGroup = await tx.accountGroup.findUnique({
    where: { code: BANK_GROUP_CODE },
  });
  if (!bankGroup) {
    throw new AppError('INTERNAL', 'Bank account group (BANK) is not initialized; run accounting seed/migrations');
  }

  const allCodes = await tx.account.findMany({ select: { code: true } });
  const codeSet = new Set(allCodes.map((a) => a.code));
  let nextNum = BANK_LEDGER_START_CODE;
  while (codeSet.has(String(nextNum))) {
    nextNum += 1;
  }

  const ledgerName = `${bank.bankName.trim()} - XXXX${bank.accountLast4}`;

  const created = await tx.account.create({
    data: {
      code: String(nextNum),
      name: ledgerName,
      groupId: bankGroup.id,
      controlType: 'NONE',
      isSystem: true,
      isActive: bank.isActive,
      allowManualPosting: true,
      companyBankAccountId: bank.id,
      normalSide: 'DEBIT',
      createdById: actorUserId,
      updatedById: actorUserId,
    },
  });

  return created;
}

async function syncLedgerAccountForCompanyBankUpdate(tx, bank, { actorUserId }) {
  const existing = await tx.account.findUnique({
    where: { companyBankAccountId: bank.id },
  });
  if (!existing) return null;

  const nextName = `${bank.bankName.trim()} - XXXX${bank.accountLast4}`;
  if (existing.name === nextName) return existing;

  return tx.account.update({
    where: { id: existing.id },
    data: {
      name: nextName,
      version: { increment: 1 },
      updatedById: actorUserId,
    },
  });
}

async function setLedgerAccountActiveForCompanyBank(tx, bankId, isActive, { actorUserId }) {
  const ledger = await tx.account.findUnique({
    where: { companyBankAccountId: bankId },
  });
  if (!ledger) return null;

  if (!isActive) {
    const rows = await tx.$queryRaw`
      SELECT COALESCE(SUM("debit" - "credit"), 0)::text AS net_balance
      FROM "journal_lines"
      WHERE "account_id" = ${ledger.id}::uuid
    `;
    const netBalance = toDecimal(rows[0]?.net_balance || '0');
    if (!netBalance.isZero()) {
      throw new AppError(
        'CONFLICT',
        `Cannot deactivate company bank account: linked ledger account ${ledger.code} (${ledger.name}) has a non-zero balance of ${formatMoney(netBalance.abs())}`
      );
    }
  }

  return tx.account.update({
    where: { id: ledger.id },
    data: {
      isActive,
      version: { increment: 1 },
      updatedById: actorUserId,
    },
  });
}

module.exports = {
  listAccountGroups,
  listAccounts,
  getAccountById,
  createAccount,
  updateAccount,
  createLedgerAccountForCompanyBank,
  syncLedgerAccountForCompanyBankUpdate,
  setLedgerAccountActiveForCompanyBank,
};
