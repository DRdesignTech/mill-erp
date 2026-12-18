const { prisma, nextMasterCode } = require('../lib/prisma');
const { AppError } = require('../utils/errors');
const { parsePagination } = require('../utils/pagination');
const { encryptSecret } = require('../utils/encryption');
const { toDecimal, formatMoney } = require('../utils/money');
const { formatCalendarDate } = require('../utils/dates');
const { assertGstinMatchesState, resolveStateCode } = require('../utils/gstStates');
const { serializeBankRecord } = require('../utils/partyValidators');
const { logActivity } = require('./activity.service');

const PARTY_CODE_PREFIX = {
  VENDOR: 'VND',
  CUSTOMER: 'CUS',
  TRANSPORTER: 'TRN',
};

async function createPartyInTx(tx, data, { actorUserId, ip = null, requestId = null }) {
  assertGstinMatchesState(data.gstin, data.state);

  if (data.vendorTypeId) {
    const vt = await tx.vendorType.findUnique({ where: { id: data.vendorTypeId } });
    if (!vt) {
      throw new AppError('VALIDATION_ERROR', 'Invalid vendorTypeId', [
        { field: 'vendorTypeId', message: 'Vendor type does not exist' },
      ]);
    }
  }

  if (data.gstin) {
    const gstinDup = await tx.party.findFirst({
      where: { type: data.type, gstin: data.gstin },
      select: { id: true, code: true, name: true, gstin: true },
    });
    if (gstinDup) {
      throw new AppError('CONFLICT', `A ${data.type.toLowerCase()} with GSTIN ${data.gstin} already exists (${gstinDup.code})`);
    }
  }

  if (!data.allowDuplicate) {
    const suspected = await tx.party.findFirst({
      where: {
        type: data.type,
        mobile: data.mobile,
        name: { equals: data.name.trim(), mode: 'insensitive' },
      },
      select: { id: true, code: true, name: true, mobile: true, gstin: true },
    });
    if (suspected) {
      throw new AppError(
        'DUPLICATE_SUSPECTED',
        `Suspected duplicate ${data.type.toLowerCase()}: "${suspected.name}" with mobile ${suspected.mobile} already exists (${suspected.code})`,
        null,
        null,
        { existingParty: suspected }
      );
    }
  }

  const seriesCode = PARTY_CODE_PREFIX[data.type];
  const code = await nextMasterCode(tx, seriesCode);

  const openingBal = Number(data.openingBalance || 0);
  const created = await tx.party.create({
    data: {
      code,
      type: data.type,
      name: data.name.trim(),
      contactPerson: data.contactPerson ?? null,
      mobile: data.mobile,
      email: data.email ? data.email.toLowerCase() : null,
      addressLine1: data.addressLine1 ?? null,
      addressLine2: data.addressLine2 ?? null,
      city: data.city ?? null,
      state: data.state ?? null,
      stateCode: resolveStateCode({ gstin: data.gstin, stateCode: data.stateCode, state: data.state }),
      pincode: data.pincode ?? null,
      gstin: data.gstin ?? null,
      pan: data.pan ?? null,
      vendorTypeId: data.vendorTypeId ?? null,
      billingAddress: data.billingAddress ?? null,
      shippingAddress: data.shippingAddress ?? null,
      creditLimit: data.creditLimit ?? null,
      paymentTermsDays: data.paymentTermsDays ?? 0,
      paymentTermsNote: data.paymentTermsNote ?? null,
      openingBalance: openingBal,
      openingBalanceSide: openingBal > 0 ? data.openingBalanceSide : null,
      openingBalanceDate: data.openingBalanceDate ? new Date(data.openingBalanceDate) : null,
      notes: data.notes ?? null,
      isActive: true,
      createdById: actorUserId,
      updatedById: actorUserId,
    },
    include: {
      vendorType: { select: { id: true, name: true } },
    },
  });

  await logActivity(tx, {
    userId: actorUserId,
    action: 'PARTY_CREATED',
    entityType: 'party',
    entityId: created.id,
    after: { code: created.code, type: created.type, name: created.name, gstin: created.gstin },
    ip,
    requestId,
  });

  return created;
}

async function createParty(data, actor) {
  return prisma.$transaction((tx) => createPartyInTx(tx, data, actor));
}

async function listParties(query = {}, allowedTypes = ['VENDOR', 'CUSTOMER', 'TRANSPORTER']) {
  const { page, pageSize, skip, take, orderBy, q } = parsePagination(
    query,
    ['name', 'code', 'createdAt'],
    'name'
  );

  const where = {
    type: query.type ? query.type : { in: allowedTypes },
  };
  if (query.isActive !== undefined && query.isActive !== '') {
    where.isActive = String(query.isActive) === 'true';
  }
  if (query.vendorTypeId) {
    where.vendorTypeId = query.vendorTypeId;
  }
  if (query.state) {
    where.state = { equals: query.state.trim(), mode: 'insensitive' };
  }
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } },
      { mobile: { contains: q } },
      { gstin: { contains: q, mode: 'insensitive' } },
      { city: { contains: q, mode: 'insensitive' } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.party.findMany({
      where,
      skip,
      take,
      orderBy,
      include: { vendorType: { select: { id: true, name: true } } },
    }),
    prisma.party.count({ where }),
  ]);

  return { items, meta: { page, pageSize, total } };
}

async function getPartyById(id) {
  const party = await prisma.party.findUnique({
    where: { id },
    include: { vendorType: { select: { id: true, name: true } } },
  });
  if (!party) {
    throw new AppError('NOT_FOUND', 'Party not found');
  }
  return party;
}

async function getPartySummary(id, canViewUnmaskedBank = false) {
  const party = await prisma.party.findUnique({
    where: { id },
    include: {
      vendorType: { select: { id: true, name: true } },
      bankAccounts: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
      vehicles: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!party) {
    throw new AppError('NOT_FOUND', 'Party not found');
  }

  return {
    ...party,
    bankAccounts: party.bankAccounts.map((b) => serializeBankRecord(b, canViewUnmaskedBank)),
  };
}

async function updateParty(id, data, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.party.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Party not found');
  }
  if (data.type !== undefined && data.type !== existing.type) {
    throw new AppError('VALIDATION_ERROR', 'Party type cannot be changed after creation', [
      { field: 'type', message: 'type is immutable' },
    ]);
  }
  if (data.version !== undefined && data.version !== existing.version) {
    throw new AppError('CONFLICT', 'Party was modified by another request; refresh and retry');
  }

  const nextGstin = data.gstin !== undefined ? data.gstin : existing.gstin;
  const nextState = data.state !== undefined ? data.state : existing.state;
  assertGstinMatchesState(nextGstin, nextState);

  if (data.vendorTypeId) {
    const vt = await prisma.vendorType.findUnique({ where: { id: data.vendorTypeId } });
    if (!vt) {
      throw new AppError('VALIDATION_ERROR', 'Invalid vendorTypeId', [
        { field: 'vendorTypeId', message: 'Vendor type does not exist' },
      ]);
    }
  }

  if (nextGstin && nextGstin !== existing.gstin) {
    const gstinDup = await txOrPrismaGstinCheck(existing.type, nextGstin, id);
    if (gstinDup) {
      throw new AppError('CONFLICT', `A ${existing.type.toLowerCase()} with GSTIN ${nextGstin} already exists (${gstinDup.code})`);
    }
  }

  const nextName = data.name !== undefined ? data.name.trim() : existing.name;
  const nextMobile = data.mobile !== undefined ? data.mobile : existing.mobile;
  if (!data.allowDuplicate && (nextName.toLowerCase() !== existing.name.toLowerCase() || nextMobile !== existing.mobile)) {
    const suspected = await prisma.party.findFirst({
      where: {
        type: existing.type,
        mobile: nextMobile,
        name: { equals: nextName, mode: 'insensitive' },
        NOT: { id },
      },
      select: { id: true, code: true, name: true, mobile: true, gstin: true },
    });
    if (suspected) {
      throw new AppError(
        'DUPLICATE_SUSPECTED',
        `Suspected duplicate ${existing.type.toLowerCase()}: "${suspected.name}" with mobile ${suspected.mobile} already exists (${suspected.code})`,
        null,
        null,
        { existingParty: suspected }
      );
    }
  }

  const nextOpeningBal = data.openingBalance !== undefined ? toDecimal(data.openingBalance) : toDecimal(existing.openingBalance);
  const nextOpeningSide = !nextOpeningBal.isZero() ? (data.openingBalanceSide ?? existing.openingBalanceSide) : null;
  if (!nextOpeningBal.isZero() && !nextOpeningSide) {
    throw new AppError('VALIDATION_ERROR', 'openingBalanceSide (DR or CR) is required when openingBalance is non-zero', [
      { field: 'openingBalanceSide', message: 'Required when openingBalance > 0' },
    ]);
  }

  const openingChanged =
    (data.openingBalance !== undefined && !nextOpeningBal.equals(toDecimal(existing.openingBalance))) ||
    (data.openingBalanceSide !== undefined && nextOpeningSide !== existing.openingBalanceSide) ||
    (data.openingBalanceDate !== undefined &&
      (data.openingBalanceDate ? formatCalendarDate(data.openingBalanceDate) : null) !==
        (existing.openingBalanceDate ? formatCalendarDate(existing.openingBalanceDate) : null));

  return prisma.$transaction(async (tx) => {
    if (openingChanged) {
      const accSettings = await tx.accountingSetting.findUnique({ where: { singletonKey: 'DEFAULT' } });
      if (accSettings?.openingBalancesPostedAt) {
        throw new AppError(
          'OPENING_BALANCE_LOCKED',
          'Opening balances have already been posted; post an adjusting journal entry to modify party balances'
        );
      }
    }

    const updated = await tx.party.update({
      where: { id },
      data: {
        name: nextName,
        contactPerson: data.contactPerson !== undefined ? data.contactPerson : existing.contactPerson,
        mobile: nextMobile,
        email: data.email !== undefined ? (data.email ? data.email.toLowerCase() : null) : existing.email,
        addressLine1: data.addressLine1 !== undefined ? data.addressLine1 : existing.addressLine1,
        addressLine2: data.addressLine2 !== undefined ? data.addressLine2 : existing.addressLine2,
        city: data.city !== undefined ? data.city : existing.city,
        state: nextState,
        stateCode: resolveStateCode({
          gstin: nextGstin,
          stateCode: data.stateCode !== undefined ? data.stateCode : existing.stateCode,
          state: nextState,
        }),
        pincode: data.pincode !== undefined ? data.pincode : existing.pincode,
        gstin: nextGstin,
        pan: data.pan !== undefined ? data.pan : existing.pan,
        vendorTypeId: data.vendorTypeId !== undefined ? data.vendorTypeId : existing.vendorTypeId,
        billingAddress: data.billingAddress !== undefined ? data.billingAddress : existing.billingAddress,
        shippingAddress: data.shippingAddress !== undefined ? data.shippingAddress : existing.shippingAddress,
        creditLimit: data.creditLimit !== undefined ? data.creditLimit : existing.creditLimit,
        paymentTermsDays: data.paymentTermsDays !== undefined ? data.paymentTermsDays : existing.paymentTermsDays,
        paymentTermsNote: data.paymentTermsNote !== undefined ? data.paymentTermsNote : existing.paymentTermsNote,
        openingBalance: formatMoney(nextOpeningBal),
        openingBalanceSide: nextOpeningSide,
        openingBalanceDate: data.openingBalanceDate !== undefined
          ? (data.openingBalanceDate ? new Date(data.openingBalanceDate) : null)
          : existing.openingBalanceDate,
        notes: data.notes !== undefined ? data.notes : existing.notes,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
      include: { vendorType: { select: { id: true, name: true } } },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_UPDATED',
      entityType: 'party',
      entityId: updated.id,
      before: { name: existing.name, mobile: existing.mobile, gstin: existing.gstin },
      after: { name: updated.name, mobile: updated.mobile, gstin: updated.gstin },
      ip,
      requestId,
    });
    return updated;
  });
}

async function txOrPrismaGstinCheck(type, gstin, excludeId) {
  return prisma.party.findFirst({
    where: { type, gstin, NOT: { id: excludeId } },
    select: { id: true, code: true, name: true, gstin: true },
  });
}

async function setPartyActive(id, isActive, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.party.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Party not found');
  }
  return prisma.$transaction(async (tx) => {
    const updated = await tx.party.update({
      where: { id },
      data: { isActive, version: { increment: 1 }, updatedById: actorUserId },
      include: { vendorType: { select: { id: true, name: true } } },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: isActive ? 'PARTY_ACTIVATED' : 'PARTY_DEACTIVATED',
      entityType: 'party',
      entityId: updated.id,
      before: { isActive: existing.isActive },
      after: { isActive: updated.isActive, code: updated.code },
      ip,
      requestId,
    });
    return updated;
  });
}

// ---------- Party Bank Accounts ----------

async function listPartyBanks(partyId, canViewUnmasked = false) {
  const rows = await prisma.partyBankAccount.findMany({
    where: { partyId },
    orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
  });
  return rows.map((b) => serializeBankRecord(b, canViewUnmasked));
}

async function createPartyBank(partyId, data, { actorUserId, canViewUnmasked = false, ip = null, requestId = null }) {
  const accountNumberEnc = encryptSecret(data.accountNumber);
  const accountLast4 = String(data.accountNumber).trim().slice(-4);

  const created = await prisma.$transaction(async (tx) => {
    if (data.isPrimary) {
      await tx.partyBankAccount.updateMany({
        where: { partyId, isPrimary: true },
        data: { isPrimary: false },
      });
    }
    const bank = await tx.partyBankAccount.create({
      data: {
        partyId,
        accountHolder: data.accountHolder.trim(),
        bankName: data.bankName.trim(),
        branch: data.branch ?? null,
        accountNumberEnc,
        accountLast4,
        ifsc: data.ifsc,
        upiId: data.upiId ?? null,
        isPrimary: Boolean(data.isPrimary),
        isActive: true,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_BANK_CREATED',
      entityType: 'party_bank_account',
      entityId: bank.id,
      after: { partyId, bankName: bank.bankName, accountLast4: bank.accountLast4, ifsc: bank.ifsc },
      ip,
      requestId,
    });
    return bank;
  });

  return serializeBankRecord(created, canViewUnmasked);
}

async function updatePartyBank(partyId, bankId, data, { actorUserId, canViewUnmasked = false, ip = null, requestId = null }) {
  const existing = await prisma.partyBankAccount.findFirst({
    where: { id: bankId, partyId },
  });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Party bank account not found');
  }
  if (data.version !== undefined && data.version !== existing.version) {
    throw new AppError('CONFLICT', 'Bank account was modified by another request; refresh and retry');
  }

  const nextEnc = data.accountNumber ? encryptSecret(data.accountNumber) : existing.accountNumberEnc;
  const nextLast4 = data.accountNumber ? String(data.accountNumber).trim().slice(-4) : existing.accountLast4;

  const updated = await prisma.$transaction(async (tx) => {
    const bank = await tx.partyBankAccount.update({
      where: { id: bankId },
      data: {
        accountHolder: data.accountHolder !== undefined ? data.accountHolder.trim() : existing.accountHolder,
        bankName: data.bankName !== undefined ? data.bankName.trim() : existing.bankName,
        branch: data.branch !== undefined ? data.branch : existing.branch,
        accountNumberEnc: nextEnc,
        accountLast4: nextLast4,
        ifsc: data.ifsc ?? existing.ifsc,
        upiId: data.upiId !== undefined ? data.upiId : existing.upiId,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_BANK_UPDATED',
      entityType: 'party_bank_account',
      entityId: bank.id,
      before: { bankName: existing.bankName, accountLast4: existing.accountLast4 },
      after: { bankName: bank.bankName, accountLast4: bank.accountLast4 },
      ip,
      requestId,
    });
    return bank;
  });

  return serializeBankRecord(updated, canViewUnmasked);
}

async function makePrimaryPartyBank(partyId, bankId, { actorUserId, canViewUnmasked = false, ip = null, requestId = null }) {
  const existing = await prisma.partyBankAccount.findFirst({ where: { id: bankId, partyId } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Party bank account not found');
  }
  if (!existing.isActive) {
    throw new AppError('VALIDATION_ERROR', 'Cannot make an inactive bank account primary');
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.partyBankAccount.updateMany({ where: { partyId, isPrimary: true }, data: { isPrimary: false } });
    const bank = await tx.partyBankAccount.update({
      where: { id: bankId },
      data: { isPrimary: true, version: { increment: 1 }, updatedById: actorUserId },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_BANK_MADE_PRIMARY',
      entityType: 'party_bank_account',
      entityId: bank.id,
      after: { partyId, accountLast4: bank.accountLast4, isPrimary: true },
      ip,
      requestId,
    });
    return bank;
  });

  return serializeBankRecord(updated, canViewUnmasked);
}

async function activatePartyBank(partyId, bankId, { actorUserId, canViewUnmasked = false, ip = null, requestId = null }) {
  const existing = await prisma.partyBankAccount.findFirst({ where: { id: bankId, partyId } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Party bank account not found');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const bank = await tx.partyBankAccount.update({
      where: { id: bankId },
      data: { isActive: true, isPrimary: false, version: { increment: 1 }, updatedById: actorUserId },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_BANK_ACTIVATED',
      entityType: 'party_bank_account',
      entityId: bank.id,
      before: { isActive: existing.isActive },
      after: { isActive: true, accountLast4: bank.accountLast4 },
      ip,
      requestId,
    });
    return bank;
  });

  return serializeBankRecord(updated, canViewUnmasked);
}

async function deactivatePartyBank(partyId, bankId, { actorUserId, canViewUnmasked = false, ip = null, requestId = null }) {
  const existing = await prisma.partyBankAccount.findFirst({ where: { id: bankId, partyId } });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Party bank account not found');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const bank = await tx.partyBankAccount.update({
      where: { id: bankId },
      data: { isActive: false, isPrimary: false, version: { increment: 1 }, updatedById: actorUserId },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_BANK_DEACTIVATED',
      entityType: 'party_bank_account',
      entityId: bank.id,
      before: { isActive: existing.isActive },
      after: { isActive: false, accountLast4: bank.accountLast4 },
      ip,
      requestId,
    });
    return bank;
  });

  return serializeBankRecord(updated, canViewUnmasked);
}

// ---------- Party Vehicles (Transporters) ----------

async function listPartyVehicles(partyId) {
  return prisma.partyVehicle.findMany({
    where: { partyId },
    orderBy: { createdAt: 'asc' },
  });
}

async function createPartyVehicle(partyId, data, { actorUserId, ip = null, requestId = null }) {
  const party = await prisma.party.findUnique({ where: { id: partyId }, select: { id: true, type: true } });
  if (!party) throw new AppError('NOT_FOUND', 'Party not found');
  if (party.type !== 'TRANSPORTER') {
    throw new AppError('VALIDATION_ERROR', 'Vehicles can only be added to TRANSPORTER parties');
  }

  const dup = await prisma.partyVehicle.findUnique({
    where: { partyId_vehicleNumber: { partyId, vehicleNumber: data.vehicleNumber } },
  });
  if (dup) {
    throw new AppError('CONFLICT', `Vehicle "${data.vehicleNumber}" already exists for this transporter`);
  }

  return prisma.$transaction(async (tx) => {
    const vehicle = await tx.partyVehicle.create({
      data: {
        partyId,
        vehicleNumber: data.vehicleNumber,
        vehicleType: data.vehicleType ?? null,
        driverName: data.driverName ?? null,
        driverMobile: data.driverMobile ?? null,
        isActive: true,
        createdById: actorUserId,
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_VEHICLE_CREATED',
      entityType: 'party_vehicle',
      entityId: vehicle.id,
      after: { partyId, vehicleNumber: vehicle.vehicleNumber },
      ip,
      requestId,
    });
    return vehicle;
  });
}

async function updatePartyVehicle(partyId, vehicleId, data, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.partyVehicle.findFirst({ where: { id: vehicleId, partyId } });
  if (!existing) throw new AppError('NOT_FOUND', 'Vehicle not found');
  if (data.version !== undefined && data.version !== existing.version) {
    throw new AppError('CONFLICT', 'Vehicle was modified by another request; refresh and retry');
  }

  return prisma.$transaction(async (tx) => {
    const vehicle = await tx.partyVehicle.update({
      where: { id: vehicleId },
      data: {
        vehicleNumber: data.vehicleNumber ?? existing.vehicleNumber,
        vehicleType: data.vehicleType !== undefined ? data.vehicleType : existing.vehicleType,
        driverName: data.driverName !== undefined ? data.driverName : existing.driverName,
        driverMobile: data.driverMobile !== undefined ? data.driverMobile : existing.driverMobile,
        version: { increment: 1 },
        updatedById: actorUserId,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_VEHICLE_UPDATED',
      entityType: 'party_vehicle',
      entityId: vehicle.id,
      before: { vehicleNumber: existing.vehicleNumber },
      after: { vehicleNumber: vehicle.vehicleNumber },
      ip,
      requestId,
    });
    return vehicle;
  });
}

async function activatePartyVehicle(partyId, vehicleId, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.partyVehicle.findFirst({ where: { id: vehicleId, partyId } });
  if (!existing) throw new AppError('NOT_FOUND', 'Vehicle not found');

  return prisma.$transaction(async (tx) => {
    const vehicle = await tx.partyVehicle.update({
      where: { id: vehicleId },
      data: { isActive: true, version: { increment: 1 }, updatedById: actorUserId },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_VEHICLE_ACTIVATED',
      entityType: 'party_vehicle',
      entityId: vehicle.id,
      before: { isActive: existing.isActive },
      after: { isActive: true, vehicleNumber: vehicle.vehicleNumber },
      ip,
      requestId,
    });
    return vehicle;
  });
}
async function deactivatePartyVehicle(partyId, vehicleId, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.partyVehicle.findFirst({ where: { id: vehicleId, partyId } });
  if (!existing) throw new AppError('NOT_FOUND', 'Vehicle not found');

  return prisma.$transaction(async (tx) => {
    const vehicle = await tx.partyVehicle.update({
      where: { id: vehicleId },
      data: { isActive: false, version: { increment: 1 }, updatedById: actorUserId },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_VEHICLE_DEACTIVATED',
      entityType: 'party_vehicle',
      entityId: vehicle.id,
      before: { isActive: existing.isActive },
      after: { isActive: false, vehicleNumber: vehicle.vehicleNumber },
      ip,
      requestId,
    });
    return vehicle;
  });
}

module.exports = {
  createPartyInTx,
  createParty,
  listParties,
  getPartyById,
  getPartySummary,
  updateParty,
  setPartyActive,
  listPartyBanks,
  createPartyBank,
  updatePartyBank,
  makePrimaryPartyBank,
  activatePartyBank,
  deactivatePartyBank,
  listPartyVehicles,
  createPartyVehicle,
  updatePartyVehicle,
  activatePartyVehicle,
  deactivatePartyVehicle,
};
