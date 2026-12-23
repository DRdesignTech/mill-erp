const { z } = require('zod');
const { assertGstinMatchesState } = require('./gstStates');
const { decryptSecret, maskAccountNumber } = require('./encryption');

const MOBILE_RE = /^[6-9]\d{9}$/;
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PINCODE_RE = /^\d{6}$/;

const optionalTrimmed = (max = 200) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().optional()
  );

const partyBaseBodySchema = z.object({
  type: z.enum(['VENDOR', 'CUSTOMER', 'TRANSPORTER']),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(160),
  contactPerson: optionalTrimmed(120),
  mobile: z.string().trim().regex(MOBILE_RE, 'Mobile must be a 10-digit Indian mobile number starting 6-9'),
  email: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().email('Invalid email address').max(160).nullable().optional()
  ),
  addressLine1: optionalTrimmed(200),
  addressLine2: optionalTrimmed(200),
  city: optionalTrimmed(80),
  state: optionalTrimmed(80),
  stateCode: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().regex(/^\d{2}$/, 'stateCode must be a 2-digit GST state code').nullable().optional()
  ),
  pincode: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().regex(PINCODE_RE, 'Pincode must be 6 digits').nullable().optional()
  ),
  gstin: z.preprocess(
    (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim().toUpperCase()) : v),
    z.string().regex(GSTIN_RE, 'Invalid 15-character GSTIN').nullable().optional()
  ),
  pan: z.preprocess(
    (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim().toUpperCase()) : v),
    z.string().regex(PAN_RE, 'Invalid 10-character PAN').nullable().optional()
  ),
  vendorTypeId: z.string().uuid('Invalid vendorTypeId').nullable().optional(),
  billingAddress: optionalTrimmed(1000),
  shippingAddress: optionalTrimmed(1000),
  creditLimit: z.coerce.number().min(0, 'Credit limit cannot be negative').nullable().optional(),
  paymentTermsDays: z.coerce.number().int().min(0, 'Payment terms days cannot be negative').default(0),
  paymentTermsNote: optionalTrimmed(200),
  openingBalance: z.coerce.number().min(0, 'Opening balance cannot be negative').default(0),
  openingBalanceSide: z.enum(['DR', 'CR']).nullable().optional(),
  openingBalanceDate: z.preprocess(
    (v) => {
      if (v === '' || v === null || v === undefined) return v === '' ? null : v;
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim())) {
        return `${v.trim()}T00:00:00.000Z`;
      }
      return v;
    },
    z.string().datetime({ offset: true }).nullable().optional()
  ),
  notes: optionalTrimmed(2000),
  allowDuplicate: z.boolean().optional(),
});

const createPartySchema = partyBaseBodySchema.superRefine((data, ctx) => {
  if (Number(data.openingBalance) > 0 && !data.openingBalanceSide) {
    ctx.addIssue({
      code: 'custom',
      path: ['openingBalanceSide'],
      message: 'openingBalanceSide (DR or CR) is required when openingBalance is non-zero',
    });
  }
});

const updatePartySchema = partyBaseBodySchema
  .omit({ type: true })
  .partial()
  .extend({
    type: z.enum(['VENDOR', 'CUSTOMER', 'TRANSPORTER']).optional(),
    version: z.coerce.number().int().positive().optional(),
  });

const partyBankBodySchema = z.object({
  accountHolder: z.string().trim().min(2, 'Account holder name is required').max(160),
  bankName: z.string().trim().min(2, 'Bank name is required').max(120),
  branch: optionalTrimmed(120),
  accountNumber: z.string().trim().regex(/^\d{6,20}$/, 'Account number must be 6-20 digits'),
  ifsc: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .pipe(z.string().regex(IFSC_RE, 'Invalid 11-character IFSC code')),
  upiId: optionalTrimmed(120),
  isPrimary: z.boolean().optional(),
});

const updatePartyBankSchema = z.object({
  accountHolder: z.string().trim().min(2).max(160).optional(),
  bankName: z.string().trim().min(2).max(120).optional(),
  branch: optionalTrimmed(120),
  accountNumber: z.string().trim().regex(/^\d{6,20}$/, 'Account number must be 6-20 digits').optional(),
  ifsc: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .pipe(z.string().regex(IFSC_RE, 'Invalid 11-character IFSC code'))
    .optional(),
  upiId: optionalTrimmed(120),
  isPrimary: z.boolean().optional(),
  version: z.coerce.number().int().positive().optional(),
});

const partyVehicleSchema = z.object({
  vehicleNumber: z
    .string()
    .trim()
    .min(4, 'Vehicle number is required')
    .max(30)
    .transform((s) => s.toUpperCase()),
  vehicleType: optionalTrimmed(80),
  driverName: optionalTrimmed(120),
  driverMobile: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().regex(MOBILE_RE, 'Driver mobile must be 10 digits starting 6-9').nullable().optional()
  ),
});

function serializeBankRecord(bank, canViewUnmasked = false) {
  const { accountNumberEnc, ...safe } = bank;
  let accountNumber = maskAccountNumber(bank.accountLast4);
  if (canViewUnmasked && accountNumberEnc) {
    try {
      accountNumber = decryptSecret(accountNumberEnc);
    } catch {
      accountNumber = maskAccountNumber(bank.accountLast4);
    }
  }
  return {
    ...safe,
    accountNumber,
    upiId: canViewUnmasked ? bank.upiId : null,
  };
}

module.exports = {
  MOBILE_RE,
  GSTIN_RE,
  PAN_RE,
  IFSC_RE,
  PINCODE_RE,
  createPartySchema,
  updatePartySchema,
  partyBankBodySchema,
  updatePartyBankSchema,
  partyVehicleSchema,
  assertGstinMatchesState,
  serializeBankRecord,
};
