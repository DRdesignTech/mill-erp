const { getIstYearTwoDigits } = require('./dates');
const { AppError } = require('./errors');

const MAX_SEQUENCE = 26 * 26 * 26 * 1000 - 1; // ZZZ999 = 17,575,999

function encodeSequence(n) {
  if (!Number.isInteger(n) || n < 0 || n > MAX_SEQUENCE) {
    throw new AppError('CONFLICT', `User sequence ${n} out of allowed bounds (0..${MAX_SEQUENCE})`);
  }
  const ddd = String(n % 1000).padStart(3, '0');
  let q = Math.floor(n / 1000);
  const c3 = String.fromCharCode(65 + (q % 26));
  q = Math.floor(q / 26);
  const c2 = String.fromCharCode(65 + (q % 26));
  q = Math.floor(q / 26);
  const c1 = String.fromCharCode(65 + (q % 26));
  return `${c1}${c2}${c3}${ddd}`;
}

function decodeSequence(code) {
  const match = /^([A-Z]{3})(\d{3})$/.exec(String(code || ''));
  if (!match) {
    throw new AppError('VALIDATION_ERROR', `Invalid sequence segment: ${code}`);
  }
  const [, letters, digits] = match;
  const letterBlock =
    (letters.charCodeAt(0) - 65) * 26 * 26 +
    (letters.charCodeAt(1) - 65) * 26 +
    (letters.charCodeAt(2) - 65);
  return letterBlock * 1000 + Number.parseInt(digits, 10);
}

function formatUserCode({ prefix = 'JME', year, roleLetter, n }) {
  const yy = String(year).padStart(2, '0').slice(-2);
  if (!/^[A-Z]$/.test(String(roleLetter))) {
    throw new AppError('VALIDATION_ERROR', `Invalid role idLetter: ${roleLetter}`);
  }
  return `${prefix}${yy}${roleLetter}${encodeSequence(n)}`;
}

function parseUserCode(code, prefix = 'JME') {
  const regex = new RegExp(`^${prefix}(\\d{2})([A-Z])([A-Z]{3}\\d{3})$`);
  const match = regex.exec(String(code || ''));
  if (!match) {
    return null;
  }
  const [, year, roleLetter, seqSegment] = match;
  return {
    prefix,
    year,
    roleLetter,
    sequenceSegment: seqSegment,
    n: decodeSequence(seqSegment),
  };
}

/**
 * Generates sequential userCode inside the caller's Prisma transaction.
 * Atomic via INSERT ... ON CONFLICT DO UPDATE RETURNING last_value.
 */
async function generateUserCode(tx, roleCode, date = new Date(), prefix = 'JME') {
  const role = await tx.role.findUnique({
    where: { code: roleCode },
    select: { idLetter: true },
  });
  if (!role) {
    throw new AppError('VALIDATION_ERROR', `Unknown role code: ${roleCode}`);
  }

  const yearCode = getIstYearTwoDigits(date);
  const rows = await tx.$queryRaw`
    INSERT INTO "user_code_counters" ("year_code", "role_letter", "last_value", "created_at", "updated_at")
    VALUES (${yearCode}, ${role.idLetter}, 0, NOW(), NOW())
    ON CONFLICT ("year_code", "role_letter")
    DO UPDATE SET
      "last_value" = "user_code_counters"."last_value" + 1,
      "updated_at" = NOW()
    RETURNING "last_value"
  `;

  const n = Number(rows[0].last_value);
  return formatUserCode({ prefix, year: yearCode, roleLetter: role.idLetter, n });
}

module.exports = {
  MAX_SEQUENCE,
  encodeSequence,
  decodeSequence,
  formatUserCode,
  parseUserCode,
  generateUserCode,
};
