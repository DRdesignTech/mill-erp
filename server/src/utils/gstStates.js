const { AppError } = require('./errors');

const GST_STATES = {
  '01': { name: 'jammu and kashmir', abbr: 'jk' },
  '02': { name: 'himachal pradesh', abbr: 'hp' },
  '03': { name: 'punjab', abbr: 'pb' },
  '04': { name: 'chandigarh', abbr: 'ch' },
  '05': { name: 'uttarakhand', abbr: 'uk' },
  '06': { name: 'haryana', abbr: 'hr' },
  '07': { name: 'delhi', abbr: 'dl' },
  '08': { name: 'rajasthan', abbr: 'rj' },
  '09': { name: 'uttar pradesh', abbr: 'up' },
  '10': { name: 'bihar', abbr: 'br' },
  '11': { name: 'sikkim', abbr: 'sk' },
  '12': { name: 'arunachal pradesh', abbr: 'ar' },
  '13': { name: 'nagaland', abbr: 'nl' },
  '14': { name: 'manipur', abbr: 'mn' },
  '15': { name: 'mizoram', abbr: 'mz' },
  '16': { name: 'tripura', abbr: 'tr' },
  '17': { name: 'meghalaya', abbr: 'ml' },
  '18': { name: 'assam', abbr: 'as' },
  '19': { name: 'west bengal', abbr: 'wb' },
  '20': { name: 'jharkhand', abbr: 'jh' },
  '21': { name: 'odisha', abbr: 'od' },
  '22': { name: 'chhattisgarh', abbr: 'cg' },
  '23': { name: 'madhya pradesh', abbr: 'mp' },
  '24': { name: 'gujarat', abbr: 'gj' },
  '26': { name: 'dadra and nagar haveli and daman and diu', abbr: 'dn' },
  '27': { name: 'maharashtra', abbr: 'mh' },
  '29': { name: 'karnataka', abbr: 'ka' },
  '30': { name: 'goa', abbr: 'ga' },
  '32': { name: 'kerala', abbr: 'kl' },
  '33': { name: 'tamil nadu', abbr: 'tn' },
  '34': { name: 'puducherry', abbr: 'py' },
  '36': { name: 'telangana', abbr: 'ts' },
  '37': { name: 'andhra pradesh', abbr: 'ap' },
  '38': { name: 'ladakh', abbr: 'la' },
};

function assertGstinMatchesState(gstin, state) {
  if (!gstin || !state) return;
  const code = String(gstin).trim().slice(0, 2);
  const entry = GST_STATES[code];
  const normalizedState = String(state).trim().toLowerCase();

  if (!entry) {
    throw new AppError('VALIDATION_ERROR', `Unknown GSTIN state code "${code}"`, [
      { field: 'gstin', message: `GSTIN state code ${code} is invalid` },
    ]);
  }

  if (normalizedState !== entry.name && normalizedState !== entry.abbr) {
    throw new AppError(
      'VALIDATION_ERROR',
      `GSTIN state code (${code} = ${entry.name}) does not match state "${state}"`,
      [{ field: 'gstin', message: `GSTIN state code ${code} does not match state "${state}"` }]
    );
  }
}

function resolveStateCode({ gstin = null, stateCode = null, state = null } = {}) {
  if (gstin && String(gstin).trim().length >= 2) {
    const code = String(gstin).trim().slice(0, 2);
    if (GST_STATES[code]) return code;
  }
  if (stateCode && GST_STATES[String(stateCode).trim().padStart(2, '0')]) {
    return String(stateCode).trim().padStart(2, '0');
  }
  if (state) {
    const norm = String(state).trim().toLowerCase();
    for (const [code, info] of Object.entries(GST_STATES)) {
      if (info.name === norm || info.abbr === norm) {
        return code;
      }
    }
  }
  return null;
}

module.exports = {
  GST_STATES,
  assertGstinMatchesState,
  resolveStateCode,
};
