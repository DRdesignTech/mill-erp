const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toIstParts(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1,
    day: ist.getUTCDate(),
  };
}

function getIstYearTwoDigits(date = new Date()) {
  const { year } = toIstParts(date);
  return String(year % 100).padStart(2, '0');
}

function getFinancialYearLabel(date = new Date(), startMonth = 4) {
  const { year, month } = toIstParts(date);
  const startYear = month >= startMonth ? year : year - 1;
  const yy1 = String(startYear % 100).padStart(2, '0');
  const yy2 = String((startYear + 1) % 100).padStart(2, '0');
  return `${yy1}-${yy2}`;
}

module.exports = {
  toIstParts,
  getIstYearTwoDigits,
  getFinancialYearLabel,
};
