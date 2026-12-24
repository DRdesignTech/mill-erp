const { prisma } = require('../lib/prisma');
const { AppError } = require('../utils/errors');
const { parsePagination } = require('../utils/pagination');
const { encryptSecret, decryptSecret, maskAccountNumber } = require('../utils/encryption');
const { toDecimal, formatMoney } = require('../utils/money');
const { formatCalendarDate } = require('../utils/dates');
const { logActivity } = require('./activity.service');
const { invalidateAccountCache } = require('./accounting/accountResolver');
const {
  createLedgerAccountForCompanyBank,
  syncLedgerAccountForCompanyBankUpdate,
  setLedgerAccountActiveForCompanyBank,
} = require('./accounting/accountService');

function serializeCompanyBank(bank) {
  const { accountNumberEnc, ...safe } = bank;
  let accountNumber = maskAccountNumber(bank.accountLast4);
  try {
    accountNumber = decryptSecret(accountNumberEnc);
  } catch {
    // Fallback to masked account number if encrypted with a previous DATA_ENCRYPTION_KEY
  }
  return {
    ...safe,
    accountNumber,
  };
}

async function listCompanyBankAccounts(query = {}) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['label', 'bankName', 'createdAt'],
    '-createdAt'
  );
  const where = {};
  if (query.isActive !== undefined && query.isActive !== '') {
    where.isActive = String(query.isActive) === 'true';
  }
  if (q) {
    where.OR = [
      { label: { contains: q, mode: 'insensitive' } },
      { bankName: { contains: q, mode: 'insensitive' } },
      { accountLast4: { contains: q } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.companyBankAccount.findMany({ where, skip, take, orderBy }),
    prisma.companyBankAccount.count({ where }),
  ]);
  return {
    items: items.map(serializeCompanyBank),
    meta: { page, pageSize, total },
  };
}

async function createCompanyBankAccount(data, { actorUserId, ip = null, requestId = null }) {
  const accountNumberEnc = encryptSecret(data.accountNumber);
  const accountLast4 = String(data.accountNumber).trim().slice(-4);

  const created = await prisma.$transaction(async (tx) => {
    if (data.isDefault) {
      await tx.companyBankAccount.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    }
    const bank = await tx.companyBankAccount.create({
      data: {
        label: data.label.trim(),
        bankName: data.bankName.trim(),
        branch: data.branch ?? null,
        accountNumberEnc,
        accountLast4,
        ifsc: data.ifsc,
        upiId: data.upiId ?? null,
        accountType: data.accountType,
        openingBalance: data.openingBalance ?? 0,
        openingBalanceSide: !toDecimal(data.openingBalance || 0).isZero() ? data.openingBalanceSide : null,
        openingBalanceDate: data.openingBalanceDate ? new Date(data.openingBalanceDate) : null,
        isDefault: Boolean(data.isDefault),
        isActive: true,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
    });

    await createLedgerAccountForCompanyBank(tx, bank, { actorUserId });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'COMPANY_BANK_CREATED',
      entityType: 'company_bank_account',
      entityId: bank.id,
      after: { label: bank.label, bankName: bank.bankName, accountLast4: bank.accountLast4, ifsc: bank.ifsc },
      ip,
      requestId,
    });

    return bank;
  });

  invalidateAccountCache();
  return serializeCompanyBank(created);
}

async function updateCompanyBankAccount(id, data, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.companyBankAccount.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Company bank account not found');
  }
  if (data.version !== undefined && data.version !== existing.version) {
    throw new AppError('CONFLICT', 'Company bank account was modified by another request; refresh and retry');
  }

  const nextEnc = data.accountNumber ? encryptSecret(data.accountNumber) : existing.accountNumberEnc;
  const nextLast4 = data.accountNumber ? String(data.accountNumber).trim().slice(-4) : existing.accountLast4;
  const nextBal = data.openingBalance !== undefined ? toDecimal(data.openingBalance) : toDecimal(existing.openingBalance);
  const nextSide = !nextBal.isZero() ? (data.openingBalanceSide ?? existing.openingBalanceSide) : null;

  if (!nextBal.isZero() && !nextSide) {
    throw new AppError('VALIDATION_ERROR', 'openingBalanceSide (DR or CR) is required when openingBalance is non-zero', [
      { field: 'openingBalanceSide', message: 'Required when openingBalance > 0' },
    ]);
  }

  const openingChanged =
    (data.openingBalance !== undefined && !nextBal.equals(toDecimal(existing.openingBalance))) ||
    (data.openingBalanceSide !== undefined && nextSide !== existing.openingBalanceSide) ||
    (data.openingBalanceDate !== undefined &&
      (data.openingBalanceDate ? formatCalendarDate(data.openingBalanceDate) : null) !==
        (existing.openingBalanceDate ? formatCalendarDate(existing.openingBalanceDate) : null));

  const updated = await prisma.$transaction(async (tx) => {
    if (openingChanged) {
      const accSettings = await tx.accountingSetting.findUnique({ where: { singletonKey: 'DEFAULT' } });
      if (accSettings?.openingBalancesPostedAt) {
        throw new AppError(
          'OPENING_BALANCE_LOCKED',
          'Opening balances have already been posted; post an adjusting journal entry instead'
        );
      }
    }

    const bank = await tx.companyBankAccount.update({
      where: { id },
      data: {
        label: data.label !== undefined ? data.label.trim() : existing.label,
        bankName: data.bankName !== undefined ? data.bankName.trim() : existing.bankName,
        branch: data.branch !== undefined ? data.branch : existing.branch,
        accountNumberEnc: nextEnc,
        accountLast4: nextLast4,
        ifsc: data.ifsc ?? existing.ifsc,
        upiId: data.upiId !== undefined ? data.upiId : existing.upiId,
        accountType: data.accountType ?? existing.accountType,
        openingBalance: formatMoney(nextBal),
        openingBalanceSide: nextSide,
        openingBalanceDate: data.openingBalanceDate !== undefined
          ? (data.openingBalanceDate ? new Date(data.openingBalanceDate) : null)
          : existing.openingBalanceDate,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
    });

    await syncLedgerAccountForCompanyBankUpdate(tx, bank, { actorUserId });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'COMPANY_BANK_UPDATED',
      entityType: 'company_bank_account',
      entityId: bank.id,
      before: { label: existing.label, accountLast4: existing.accountLast4 },
      after: { label: bank.label, accountLast4: bank.accountLast4 },
      ip,
      requestId,
    });
    return bank;
  });

  invalidateAccountCache();
  return serializeCompanyBank(updated);
}

async function makeDefaultCompanyBankAccount(id, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.companyBankAccount.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Company bank account not found');
  }
  if (!existing.isActive) {
    throw new AppError('VALIDATION_ERROR', 'Cannot set an inactive bank account as default');
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.companyBankAccount.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    const bank = await tx.companyBankAccount.update({
      where: { id },
      data: { isDefault: true, version: { increment: 1 }, updatedById: actorUserId },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'COMPANY_BANK_MADE_DEFAULT',
      entityType: 'company_bank_account',
      entityId: bank.id,
      after: { label: bank.label, isDefault: true },
      ip,
      requestId,
    });
    return bank;
  });

  return serializeCompanyBank(updated);
}

async function setCompanyBankActive(id, isActive, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.companyBankAccount.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Company bank account not found');
  }
  if (!isActive && existing.isDefault) {
    throw new AppError('VALIDATION_ERROR', 'Cannot deactivate the default bank account; make another account default first');
  }

  const updated = await prisma.$transaction(async (tx) => {
    await setLedgerAccountActiveForCompanyBank(tx, id, isActive, { actorUserId });

    const bank = await tx.companyBankAccount.update({
      where: { id },
      data: { isActive, version: { increment: 1 }, updatedById: actorUserId },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: isActive ? 'COMPANY_BANK_ACTIVATED' : 'COMPANY_BANK_DEACTIVATED',
      entityType: 'company_bank_account',
      entityId: bank.id,
      before: { isActive: existing.isActive },
      after: { isActive: bank.isActive, accountLast4: bank.accountLast4 },
      ip,
      requestId,
    });
    return bank;
  });

  invalidateAccountCache();
  return serializeCompanyBank(updated);
}

async function deleteCompanyBankAccount(id, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.companyBankAccount.findUnique({
    where: { id },
    include: {
      ledgerAccount: { select: { id: true, code: true, name: true } },
    },
  });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Company bank account not found');
  }
  if (existing.isActive) {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      'Deactivate this bank account before deleting it'
    );
  }
  if (existing.isDefault) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Cannot delete the default company bank account; make another account default first'
    );
  }
  if (Number(existing.openingBalance || 0) !== 0) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Cannot delete this bank account because it has a non-zero opening balance'
    );
  }

  const [
    receiptCount,
    paymentCount,
    expenseCount,
    statementCount,
    matchCount,
    journalLineCount,
  ] = await Promise.all([
    prisma.receipt.count({ where: { companyBankAccountId: id } }),
    prisma.payment.count({ where: { companyBankAccountId: id } }),
    prisma.expense.count({ where: { companyBankAccountId: id } }),
    prisma.bankStatement.count({ where: { companyBankAccountId: id } }),
    prisma.bankMatch.count({ where: { companyBankAccountId: id } }),
    existing.ledgerAccount?.id
      ? prisma.journalLine.count({ where: { accountId: existing.ledgerAccount.id } })
      : Promise.resolve(0),
  ]);

  const totalTx = receiptCount + paymentCount + expenseCount + statementCount + matchCount + journalLineCount;
  if (totalTx > 0) {
    throw new AppError(
      'CONFLICT',
      `Cannot delete "${existing.label}" because it has existing transactions or records (${receiptCount} receipt(s), ${paymentCount} payment(s), ${expenseCount} expense(s), ${statementCount} statement(s), ${journalLineCount} journal line(s)).`
    );
  }

  await prisma.$transaction(async (tx) => {
    if (existing.ledgerAccount?.id) {
      await tx.account.delete({ where: { id: existing.ledgerAccount.id } });
    }
    await tx.companyBankAccount.delete({ where: { id } });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'COMPANY_BANK_DELETED',
      entityType: 'company_bank_account',
      entityId: id,
      before: {
        label: existing.label,
        bankName: existing.bankName,
        accountLast4: existing.accountLast4,
        ifsc: existing.ifsc,
      },
      after: null,
      ip,
      requestId,
    });
  });

  invalidateAccountCache();
  return { id, deleted: true };
}

module.exports = {
  listCompanyBankAccounts,
  createCompanyBankAccount,
  updateCompanyBankAccount,
  makeDefaultCompanyBankAccount,
  setCompanyBankActive,
  deleteCompanyBankAccount,
};
