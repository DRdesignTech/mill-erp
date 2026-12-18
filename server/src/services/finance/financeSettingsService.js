const { prisma } = require('../../lib/prisma');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { logActivity } = require('../activity.service');
const settingsService = require('../settings.service');
const { PAYMENT_MODES, normalizePaymentMode } = require('./paymentDetailsService');

async function listPaymentModeRules() {
  const rows = await prisma.paymentModeRule.findMany({
    orderBy: { mode: 'asc' },
  });
  return rows;
}

async function updatePaymentModeRules(payload, { actorUserId, ip = null, requestId = null }) {
  const rulesInput = Array.isArray(payload) ? payload : payload?.rules;
  if (!Array.isArray(rulesInput) || rulesInput.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Provide rules array to update', [
      { field: 'rules', message: 'At least one payment mode rule is required' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    const updated = [];
    for (let i = 0; i < rulesInput.length; i += 1) {
      const r = rulesInput[i];
      const mode = normalizePaymentMode(r.mode);
      if (!mode || !PAYMENT_MODES.includes(mode)) {
        throw new AppError('VALIDATION_ERROR', `Invalid mode at index ${i}: ${r.mode}`, [
          { field: `rules.${i}.mode`, message: `Allowed modes: ${PAYMENT_MODES.join(', ')}` },
        ]);
      }

      const existing = await tx.paymentModeRule.findUnique({ where: { mode } });
      if (existing && r.version !== undefined && r.version !== existing.version) {
        throw new AppError('VERSION_CONFLICT', `Payment mode rule for ${mode} was updated concurrently`);
      }

      const nextData = {
        transactionIdRule: r.transactionIdRule ?? existing?.transactionIdRule ?? 'OPTIONAL',
        rrnRule: r.rrnRule ?? existing?.rrnRule ?? 'OPTIONAL',
        utrRule: r.utrRule ?? existing?.utrRule ?? 'OPTIONAL',
        instrumentNumberRule: r.instrumentNumberRule ?? existing?.instrumentNumberRule ?? 'OPTIONAL',
        isActive: r.isActive !== undefined ? Boolean(r.isActive) : (existing?.isActive ?? true),
        updatedById: actorUserId,
      };

      const saved = existing
        ? await tx.paymentModeRule.update({
            where: { mode },
            data: { ...nextData, version: { increment: 1 } },
          })
        : await tx.paymentModeRule.create({
            data: { mode, ...nextData },
          });

      await logActivity(tx, {
        userId: actorUserId,
        action: 'PAYMENT_MODE_RULE_UPDATED',
        entityType: 'payment_mode_rule',
        entityId: saved.id,
        before: existing || null,
        after: saved,
        ip,
        requestId,
      });

      updated.push(saved);
    }

    return updated;
  });
}

async function getCompanyProfile(tx = null) {
  const client = tx || prisma;
  const settings = await settingsService.getSettings(tx);
  let defaultBankAccount = null;
  if (settings.company.defaultBankAccountId) {
    defaultBankAccount = await client.companyBankAccount.findUnique({
      where: { id: settings.company.defaultBankAccountId },
      select: {
        id: true,
        label: true,
        bankName: true,
        branch: true,
        accountLast4: true,
        ifsc: true,
        upiId: true,
        accountType: true,
      },
    });
  } else {
    defaultBankAccount = await client.companyBankAccount.findFirst({
      where: { isActive: true, isDefault: true },
      select: {
        id: true,
        label: true,
        bankName: true,
        branch: true,
        accountLast4: true,
        ifsc: true,
        upiId: true,
        accountType: true,
      },
    });
  }

  return {
    ...DEFAULT_SETTINGS.company,
    ...settings.company,
    version: settings.versions.company || 1,
    defaultBankAccount,
  };
}

async function updateCompanyProfile(payload, { actorUserId, actorRoleCode, ip = null, requestId = null }) {
  if (payload.defaultBankAccountId) {
    const bank = await prisma.companyBankAccount.findUnique({
      where: { id: payload.defaultBankAccountId },
      select: { id: true, isActive: true },
    });
    if (!bank || !bank.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Default bank account not found or is inactive', [
        { field: 'defaultBankAccountId', message: 'Valid active bank account required' },
      ]);
    }
  }

  const companyPatch = { ...payload };
  delete companyPatch.version;

  await settingsService.updateSettings(
    {
      company: companyPatch,
      ...(payload.version !== undefined ? { versions: { company: payload.version } } : {}),
    },
    { actorUserId, actorRoleCode, ip, requestId }
  );

  return getCompanyProfile();
}

module.exports = {
  listPaymentModeRules,
  updatePaymentModeRules,
  getCompanyProfile,
  updateCompanyProfile,
};
