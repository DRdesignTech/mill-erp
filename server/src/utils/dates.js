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

function parseCalendarDate(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const yyyy = value.getUTCFullYear();
    const mm = String(value.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(value.getUTCDate()).padStart(2, '0');
    return new Date(`${yyyy}-${mm}-${dd}T00:00:00.000Z`);
  }
  const str = String(value || '').trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const yyyy = Number(match[1]);
  const mm = Number(match[2]);
  const dd = Number(match[3]);
  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (d.getUTCFullYear() !== yyyy || d.getUTCMonth() + 1 !== mm || d.getUTCDate() !== dd) {
    return null;
  }
  return d;
}

function formatCalendarDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getTodayIstDateString() {
  const { year, month, day } = toIstParts(new Date());
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getFiscalYearBounds(date = new Date(), startMonth = 4) {
  const { year, month } = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? {
        year: Number(date.slice(0, 4)),
        month: Number(date.slice(5, 7)),
      }
    : toIstParts(date);
  const startYear = month >= startMonth ? year : year - 1;
  const nextStart = new Date(Date.UTC(startYear + 1, startMonth - 1, 1));
  const endDate = new Date(nextStart.getTime() - 24 * 60 * 60 * 1000);
  const startDate = new Date(Date.UTC(startYear, startMonth - 1, 1));
  const yy2 = String((startYear + 1) % 100).padStart(2, '0');

  return {
    label: `${startYear}-${yy2}`,
    shortLabel: `${String(startYear % 100).padStart(2, '0')}-${yy2}`,
    startDate,
    endDate,
    startStr: formatCalendarDate(startDate),
    endStr: formatCalendarDate(endDate),
  };
}

module.exports = {
  toIstParts,
  getIstYearTwoDigits,
  getFinancialYearLabel,
  parseCalendarDate,
  formatCalendarDate,
  getTodayIstDateString,
  getFiscalYearBounds,
};
