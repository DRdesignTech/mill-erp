const bcrypt = require('bcryptjs');
const { prisma, disconnectDb } = require('../src/lib/prisma');
const env = require('../src/configs/env');
const { SYSTEM_ROLES } = require('../src/configs/constants');
const { getIstYearTwoDigits } = require('../src/utils/dates');
const { generateUserCode } = require('../src/utils/userCode');

/**
 * Validates Owner credentials from environment variables (or explicit options)
 * and checks whether the Owner account or email already exists in the database.
 */
async function ensureOwnerFromEnv(tx, ownerRole, options = {}) {
  const ownerName = String(options.ownerName ?? env.OWNER_NAME ?? '').trim();
  const ownerEmail = String(options.ownerEmail ?? env.OWNER_EMAIL ?? '').trim().toLowerCase();
  const ownerPassword = String(options.ownerPassword ?? env.OWNER_PASSWORD ?? '');
  const ownerMobile = String(options.ownerMobile ?? env.OWNER_MOBILE ?? '').trim();

  if (!ownerName || ownerName.length < 2) {
    throw new Error('OWNER_NAME (min 2 characters) must be set in .env before seeding the Owner.');
  }

  if (!ownerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    throw new Error('OWNER_EMAIL must be set to a valid email address in .env before seeding the Owner.');
  }
  if (!ownerPassword || ownerPassword.length < 8) {
    throw new Error('OWNER_PASSWORD must be set (minimum 8 characters) in .env before seeding the Owner.');
  }
  if (ownerPassword.trim().toLowerCase() === ownerEmail) {
    throw new Error('OWNER_PASSWORD cannot be the same as OWNER_EMAIL.');
  }
  if (!/^[6-9]\d{9}$/.test(ownerMobile)) {
    throw new Error('OWNER_MOBILE must be a valid 10-digit Indian mobile number.');
  }

  const existingOwner = await tx.user.findFirst({
    where: { roleId: ownerRole.id },
  });

  if (existingOwner) {
    const emailMatches = existingOwner.email.toLowerCase() === ownerEmail;
    const passwordMatches = emailMatches
      ? await bcrypt.compare(ownerPassword, existingOwner.passwordHash)
      : false;

    let message;
    if (emailMatches && passwordMatches) {
      message = `Owner already exists (${existingOwner.userCode}, ${existingOwner.email}) and matches .env credentials. Skipping creation.`;
    } else if (emailMatches) {
      message = `Owner already exists (${existingOwner.userCode}, ${existingOwner.email}), but .env OWNER_PASSWORD differs from the stored password. Preserving existing account.`;
    } else {
      message = `An Owner account already exists (${existingOwner.userCode}, ${existingOwner.email}), which differs from OWNER_EMAIL (${ownerEmail}). Skipping creation because only one Owner is permitted.`;
    }

    return {
      created: false,
      status: 'already_exists',
      emailMatches,
      passwordMatches,
      message,
      owner: existingOwner,
    };
  }

  const existingByEmail = await tx.user.findUnique({
    where: { email: ownerEmail },
    include: { role: true },
  });

  if (existingByEmail) {
    throw new Error(
      `Cannot seed Owner: email "${ownerEmail}" is already assigned to user ${existingByEmail.userCode} (role ${existingByEmail.role.code}).`
    );
  }

  // Ensure counter row exists for current IST year & Owner idLetter before generating userCode
  const yearCode = getIstYearTwoDigits(new Date());
  await tx.userCodeCounter.upsert({
    where: { yearCode_roleLetter: { yearCode, roleLetter: ownerRole.idLetter } },
    update: {},
    create: { yearCode, roleLetter: ownerRole.idLetter, lastValue: -1 },
  });

  const userCode = await generateUserCode(tx, 'OW', new Date(), env.USER_CODE_PREFIX);
  const passwordHash = await bcrypt.hash(ownerPassword, 12);

  const owner = await tx.user.create({
    data: {
      userCode,
      name: ownerName,
      email: ownerEmail,
      mobile: ownerMobile,
      designation: 'Owner / Managing Director',
      passwordHash,
      roleId: ownerRole.id,
      isActive: true,
      mustChangePassword: false,
    },
  });

  await tx.activityLog.create({
    data: {
      userId: owner.id,
      action: 'SEED_OWNER_CREATED',
      entityType: 'user',
      entityId: owner.id,
      after: { userCode: owner.userCode, email: owner.email, roleCode: 'OW' },
    },
  });

  return {
    created: true,
    status: 'created',
    emailMatches: true,
    passwordMatches: true,
    message: `Owner account created (${owner.userCode}, ${owner.email}).`,
    owner,
  };
}

/**
 * Standalone entry function: ensures the OW role exists, checks env credentials,
 * verifies whether the Owner or email already exists, and seeds only if absent.
 */
async function seedOwnerScript(options = {}) {
  const owRoleSpec = SYSTEM_ROLES.find((r) => r.code === 'OW');

  return prisma.$transaction(async (tx) => {
    const ownerRole = await tx.role.upsert({
      where: { code: owRoleSpec.code },
      update: { name: owRoleSpec.name, description: owRoleSpec.description },
      create: {
        code: owRoleSpec.code,
        name: owRoleSpec.name,
        description: owRoleSpec.description,
        isSystem: true,
        idLetter: owRoleSpec.idLetter,
      },
    });

    const result = await ensureOwnerFromEnv(tx, ownerRole, options);
    return {
      created: result.created,
      status: result.status,
      emailMatches: result.emailMatches,
      passwordMatches: result.passwordMatches,
      userCode: result.owner.userCode,
      email: result.owner.email,
      message: result.message,
    };
  });
}

if (require.main === module) {
  seedOwnerScript()
    .then((summary) => {
      console.log(summary.message);
      console.log('Owner seed summary:', {
        created: summary.created,
        status: summary.status,
        userCode: summary.userCode,
        email: summary.email,
        emailMatches: summary.emailMatches,
        passwordMatches: summary.passwordMatches,
      });
      return disconnectDb();
    })
    .then(() => process.exit(0))
    .catch(async (err) => {
      console.error('Owner seed failed:', err.message);
      await disconnectDb();
      process.exit(1);
    });
}

module.exports = {
  ensureOwnerFromEnv,
  seedOwnerScript,
};
