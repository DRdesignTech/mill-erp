/**
 * Data-driven extractor for Indian bank statement references & payment modes.
 * Supports UPI, RRN, NEFT/RTGS UTRs, IMPS references, cheque/clearing numbers, and bank charge/interest hints.
 */

const REFERENCE_RULES = [
  {
    key: 'utrs',
    regex: /\b(?:UTR|NEFT|RTGS)[\s:/#-]*([A-Z]{4}[A-Z0-9]{8,20})\b/gi,
    group: 1,
    normalize: (m) => m.toUpperCase(),
  },
  {
    key: 'utrs',
    regex: /\b((?:SBIN|HDFC|ICIC|AXIS|UTIB|KKBK|BARB|CNRB|PUNB|UBIN|IDIB|YESB|INDB)[A-Z0-9]{8,20})\b/gi,
    group: 1,
    normalize: (m) => m.toUpperCase(),
  },
  {
    key: 'utrs',
    regex: /(?:NEFT|RTGS|FT)[-/:\s]+(?:CR|DR)?[-/:\s]*([A-Z0-9]{12,24})/gi,
    group: 1,
    normalize: (m) => m.toUpperCase(),
  },
  {
    key: 'rrns',
    regex: /\b(?:RRN|UPI|IMPS)[\s:/#-]*([0-9]{12})\b/gi,
    group: 1,
    normalize: (m) => m,
  },
  {
    key: 'rrns',
    regex: /(?:^|[\/\s-])([0-9]{12})(?=[\/\s-]|$)/g,
    group: 1,
    normalize: (m) => m,
  },
  {
    key: 'upiIds',
    regex: /\b([a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32})\b/g,
    group: 1,
    normalize: (m) => m.toLowerCase(),
  },
  {
    key: 'chequeNumbers',
    regex: /\b(?:CHQ|CHEQUE|CLG|INST|CK)[\s.:#/-]*0*([0-9]{4,8})\b/gi,
    group: 1,
    normalize: (m) => m,
  },
];

const MODE_PATTERNS = [
  { mode: 'UPI', regex: /\bUPI\b|@[a-zA-Z]{2,}/i },
  { mode: 'NEFT', regex: /\bNEFT\b/i },
  { mode: 'RTGS', regex: /\bRTGS\b/i },
  { mode: 'IMPS', regex: /\bIMPS\b/i },
  { mode: 'CHEQUE', regex: /\b(?:CHQ|CHEQUE|CLG|CLEARING)\b/i },
  { mode: 'BANK_TRANSFER', regex: /\b(?:IFT|FUND\s+TRANSFER|INET|MOBILE\s+BANKING)\b/i },
];

function addToken(set, rawToken) {
  if (!rawToken) return;
  const trimmed = String(rawToken).trim();
  if (!trimmed) return;
  set.add(trimmed.toUpperCase());
  const stripped = trimmed.replace(/^0+/, '');
  if (stripped && stripped.length >= 4 && stripped !== trimmed) {
    set.add(stripped.toUpperCase());
  }
}

function extractBankReferences(description = '', rawReference = '') {
  const combined = `${description || ''} ${rawReference || ''}`.replace(/\u00A0/g, ' ').trim();
  const buckets = {
    utrs: new Set(),
    rrns: new Set(),
    upiIds: new Set(),
    chequeNumbers: new Set(),
    otherRefs: new Set(),
  };

  for (const rule of REFERENCE_RULES) {
    const re = new RegExp(rule.regex.source, rule.regex.flags);
    let match;
    while ((match = re.exec(combined)) !== null) {
      const val = match[rule.group];
      if (!val) continue;
      const norm = rule.normalize(val.trim());
      if (norm.length >= 4) {
        buckets[rule.key].add(norm);
        if (rule.key === 'chequeNumbers') {
          buckets[rule.key].add(norm.replace(/^0+/, '') || norm);
        }
      }
    }
  }

  // Also preserve explicit rawReference token if non-empty
  if (rawReference && String(rawReference).trim()) {
    const refClean = String(rawReference).trim().replace(/\s+/g, '');
    if (refClean.length >= 4 && refClean.length <= 60) {
      buckets.otherRefs.add(refClean.toUpperCase());
      if (/^\d{4,8}$/.test(refClean)) {
        buckets.chequeNumbers.add(refClean.replace(/^0+/, '') || refClean);
      } else if (/^\d{12}$/.test(refClean)) {
        buckets.rrns.add(refClean);
      } else if (/^[A-Z0-9]{12,24}$/i.test(refClean)) {
        buckets.utrs.add(refClean.toUpperCase());
      }
    }
  }

  const allRefs = new Set();
  for (const s of Object.values(buckets)) {
    for (const v of s) addToken(allRefs, v);
  }

  let detectedMode = null;
  for (const mp of MODE_PATTERNS) {
    if (mp.regex.test(combined)) {
      detectedMode = mp.mode;
      break;
    }
  }

  return {
    detectedMode,
    utrs: Array.from(buckets.utrs),
    rrns: Array.from(buckets.rrns),
    upiIds: Array.from(buckets.upiIds),
    chequeNumbers: Array.from(buckets.chequeNumbers),
    otherRefs: Array.from(buckets.otherRefs),
    allRefs: Array.from(allRefs),
  };
}

module.exports = {
  extractBankReferences,
};
