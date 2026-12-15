const env = require('../src/configs/env');
const {
  DEFAULT_ACCOUNT_GROUPS,
  DEFAULT_ACCOUNTS,
  SYSTEM_ACCOUNT_CODES,
  BANK_GROUP_CODE,
  BANK_LEDGER_START_CODE,
} = require('../src/utils/defaultChartOfAccounts');
const { getFiscalYearBounds, getFinancialYearLabel } = require('../src/utils/dates');

async function findNextBankAccountCode(tx) {
  const rows = await tx.account.findMany({
    select: { code: true },
  });
  const taken = new Set(rows.map((r) => r.code));
  let candidate = BANK_LEDGER_START_CODE;
  while (taken.has(String(candidate))) {
    candidate += 1;
  }
  return String(candidate);
}

async function seedAccountGroupsAndChart(tx) {
  const groupMap = {};
  for (const g of DEFAULT_ACCOUNT_GROUPS) {
    const group = await tx.accountGroup.upsert({
      where: { code: g.code },
      update: { name: g.name, sortOrder: g.sortOrder },
      create: {
        code: g.code,
        name: g.name,
        nature: g.nature,
        sortOrder: g.sortOrder,
        isSystem: true,
      },
    });
    groupMap[g.code] = group;
  }

  const accountMap = {};
  // Pass 1: create or load all accounts
  for (const acc of DEFAULT_ACCOUNTS) {
    const group = groupMap[acc.groupCode];
    const existing = await tx.account.findUnique({ where: { code: acc.code } });
    if (existing) {
      accountMap[acc.code] = existing;
    } else {
      const created = await tx.account.create({
        data: {
          code: acc.code,
          name: acc.name,
          groupId: group.id,
          controlType: acc.controlType,
          isSystem: true,
          isActive: true,
          allowManualPosting: acc.allowManualPosting,
          normalSide: acc.normalSide,
        },
      });
      accountMap[acc.code] = created;
    }
  }

  // Pass 2: link parentId for sub-accounts (e.g., 1301..1303 -> 1300, 2101..2103 -> 2100)
  for (const acc of DEFAULT_ACCOUNTS) {
    if (!acc.parentCode) continue;
    const child = accountMap[acc.code];
    const parent = accountMap[acc.parentCode];
    if (child && parent && child.parentId !== parent.id) {
      accountMap[acc.code] = await tx.account.update({
        where: { id: child.id },
        data: { parentId: parent.id },
      });
    }
  }

  // Pass 3: ensure every CompanyBankAccount has a linked Bank ledger account
  const bankGroup = groupMap[BANK_GROUP_CODE];
  const banksWithoutLedger = await tx.companyBankAccount.findMany({
    where: { ledgerAccount: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  for (const bank of banksWithoutLedger) {
    const code = await findNextBankAccountCode(tx);
    await tx.account.create({
      data: {
        code,
        name: `${bank.bankName} - XXXX${bank.accountLast4}`,
        groupId: bankGroup.id,
        controlType: 'NONE',
        isSystem: true,
        isActive: bank.isActive,
        allowManualPosting: true,
        companyBankAccountId: bank.id,
        normalSide: 'DEBIT',
      },
    });
  }

  return { groupMap, accountMap };
}

async function seedFinancialYearsAndSettings(tx, accountMap, fyStartMonth = 4) {
  const now = new Date();
  const curFy = getFiscalYearBounds(now, fyStartMonth);
  const nextFyRef = new Date(curFy.endDate.getTime() + 2 * 24 * 60 * 60 * 1000);
  const nextFy = getFiscalYearBounds(nextFyRef, fyStartMonth);

  const financialYears = [];
  for (const fy of [curFy, nextFy]) {
    const row = await tx.financialYear.upsert({
      where: { label: fy.label },
      update: {},
      create: {
        label: fy.label,
        startDate: fy.startDate,
        endDate: fy.endDate,
        isClosed: false,
      },
    });
    financialYears.push(row);
  }

  const openingAcc = accountMap[SYSTEM_ACCOUNT_CODES.OPENING_BALANCE_EQUITY];
  const roundOffAcc = accountMap[SYSTEM_ACCOUNT_CODES.ROUND_OFF_LOSS];

  await tx.accountingSetting.upsert({
    where: { singletonKey: 'DEFAULT' },
    update: {},
    create: {
      singletonKey: 'DEFAULT',
      openingBalanceAccountId: openingAcc.id,
      roundOffAccountId: roundOffAcc.id,
    },
  });

  return { currentFy: financialYears[0], nextFy: financialYears[1] };
}

async function seedDemoJournalEntries(tx, { accountMap, currentFy, ownerId, fyStartMonth = 4 }) {
  const count = await tx.journalEntry.count();
  if (count > 0) return 0;

  const entryDate = currentFy.startDate;
  const seriesFy = getFinancialYearLabel(entryDate, fyStartMonth);
  const cashAcc = accountMap[SYSTEM_ACCOUNT_CODES.CASH_IN_HAND];
  const capitalAcc = accountMap[SYSTEM_ACCOUNT_CODES.CAPITAL];
  const officeAcc = accountMap[SYSTEM_ACCOUNT_CODES.OFFICE];

  const jrn1 = (await tx.$queryRaw`SELECT next_voucher_number('JRN', ${seriesFy}) AS voucher_number`)[0].voucher_number;
  const jv1 = (await tx.$queryRaw`SELECT next_voucher_number('JV', ${seriesFy}) AS voucher_number`)[0].voucher_number;

  await tx.journalEntry.create({
    data: {
      entryNumber: jrn1,
      entryDate,
      financialYearId: currentFy.id,
      voucherType: 'MANUAL_JOURNAL',
      sourceType: 'MANUAL_JOURNAL',
      sourceNumber: jv1,
      narration: 'Demo capital introduced into mill cash counter',
      postingKey: 'DEMO:CAPITAL_INTRO',
      postedById: ownerId || null,
      totalAmount: '250000.00',
      lines: {
        create: [
          { lineNo: 1, accountId: cashAcc.id, debit: '250000.00', credit: '0.00', narration: 'Cash received' },
          { lineNo: 2, accountId: capitalAcc.id, debit: '0.00', credit: '250000.00', narration: 'Owner capital' },
        ],
      },
    },
  });

  const jrn2 = (await tx.$queryRaw`SELECT next_voucher_number('JRN', ${seriesFy}) AS voucher_number`)[0].voucher_number;
  const jv2 = (await tx.$queryRaw`SELECT next_voucher_number('JV', ${seriesFy}) AS voucher_number`)[0].voucher_number;

  await tx.journalEntry.create({
    data: {
      entryNumber: jrn2,
      entryDate,
      financialYearId: currentFy.id,
      voucherType: 'MANUAL_JOURNAL',
      sourceType: 'MANUAL_JOURNAL',
      sourceNumber: jv2,
      narration: 'Demo office stationery petty cash expense',
      postingKey: 'DEMO:OFFICE_PETTY',
      postedById: ownerId || null,
      totalAmount: '1500.00',
      lines: {
        create: [
          { lineNo: 1, accountId: officeAcc.id, debit: '1500.00', credit: '0.00', narration: 'Stationery' },
          { lineNo: 2, accountId: cashAcc.id, debit: '0.00', credit: '1500.00', narration: 'Paid from cash' },
        ],
      },
    },
  });

  return 2;
}

async function seedAccounting(tx, options = {}) {
  const { groupMap, accountMap } = await seedAccountGroupsAndChart(tx);
  const { currentFy, nextFy } = await seedFinancialYearsAndSettings(
    tx,
    accountMap,
    options.fyStartMonth || 4
  );

  let demoJournalsCreated = 0;
  const shouldSeedDemo =
    env.NODE_ENV !== 'production' &&
    (options.seedDemoJournals === true ||
      (options.seedDemoJournals === undefined && env.SEED_DEMO_USERS && options.seedDemoUsers === undefined));

  if (shouldSeedDemo) {
    demoJournalsCreated = await seedDemoJournalEntries(tx, {
      accountMap,
      currentFy,
      ownerId: options.ownerId,
      fyStartMonth: options.fyStartMonth || 4,
    });
  }

  return {
    accountGroupsCount: Object.keys(groupMap).length,
    accountsCount: Object.keys(accountMap).length,
    financialYears: [currentFy.label, nextFy.label],
    demoJournalsCreated,
  };
}

module.exports = {
  seedAccounting,
  findNextBankAccountCode,
};
