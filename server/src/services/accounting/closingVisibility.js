const { Prisma } = require('@prisma/client');

/**
 * Shared closing-entry visibility rule (M7 Section 3.2):
 * A CLOSING entry (and any REVERSAL of a CLOSING entry) is excluded from financial
 * reports whenever `toDate` falls in or before that closing entry's financial year
 * `end_date`, unless `includeClosing` is explicitly true.
 *
 * Requires joins:
 *   JOIN financial_years fy_je ON fy_je.id = je.financial_year_id
 *   LEFT JOIN journal_entries je_rev ON je_rev.id = je.reverses_entry_id
 *
 * Wait: for an open balance BEFORE fromDate, the prior FY's end_date < toDate (usually < fromDate),
 * so prior year closing entries remain naturally included and zero out Income/Expense accounts
 * entering the next year!
 */
function parseBooleanFlag(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') return defaultValue;
  if (typeof value === 'boolean') return value;
  return String(value).trim().toLowerCase() === 'true';
}

function closingVisibilitySql(toDate, includeClosing = false) {
  if (parseBooleanFlag(includeClosing, false)) {
    return Prisma.empty;
  }
  return Prisma.sql`
    AND NOT (je."voucher_type" = 'CLOSING' AND fy_je."end_date" >= ${toDate}::date)
    AND NOT (COALESCE(je_rev."voucher_type", '') = 'CLOSING' AND fy_je."end_date" >= ${toDate}::date)
  `;
}

module.exports = {
  parseBooleanFlag,
  closingVisibilitySql,
};
