const path = require('path');
const dotenv = require('dotenv');
const { z } = require('zod');

dotenv.config({ path: [path.resolve(__dirname, '../../.env.local'), path.resolve(__dirname, '../../.env')] });

const booleanEnv = z.enum(['true', 'false']).transform((v) => v === 'true');

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive(),
    NODE_ENV: z.enum(['development', 'test', 'production']),
    CLIENT_ORIGIN: z.string().min(1, 'CLIENT_ORIGIN is required'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DATABASE_URL_UNPOOLED: z.string().min(1).optional(),
    TEST_DATABASE_URL: z.string().optional(),

    JWT_SECRET: z.string().optional(),
    JWT_ACCESS_SECRET: z.string().optional(),
    JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 characters'),
    ACCESS_TOKEN_TTL: z.string().optional(),
    JWT_EXPIRES_IN: z.string().optional(),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive(),
    COOKIE_SECURE: booleanEnv,

    LOCKOUT_MAX_ATTEMPTS: z.coerce.number().int().positive(),
    LOCKOUT_MINUTES: z.coerce.number().int().positive(),
    USER_CODE_PREFIX: z.string().regex(/^[A-Z]{2,5}$/, 'USER_CODE_PREFIX must be 2-5 uppercase letters'),

    STORAGE_DRIVER: z.enum(['local', 's3', 'cloudinary']),
    LOCAL_UPLOAD_DIR: z.string().optional(),
    UPLOAD_DIR: z.string().optional(),
    MAX_UPLOAD_MB: z.coerce.number().positive(),
    SIGNED_URL_SECRET: z.string().min(16, 'SIGNED_URL_SECRET must be at least 16 characters'),
    SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive(),

    CLOUDINARY_URL: z.string().optional(),
    CLOUDINARY_FOLDER: z.string().optional(),

    AWS_REGION: z.string().optional(),
    AWS_S3_BUCKET: z.string().optional(),

    EMAIL_DRIVER: z.enum(['console', 'smtp']),
    MAIL_FROM: z.string().email('MAIL_FROM must be a valid email address'),

    OWNER_NAME: z.string().trim().min(2, 'OWNER_NAME is required'),
    OWNER_EMAIL: z.string().trim().email('OWNER_EMAIL must be a valid email address'),
    OWNER_PASSWORD: z.string().min(8, 'OWNER_PASSWORD must be at least 8 characters'),
    OWNER_MOBILE: z.string().trim().regex(/^[6-9]\d{9}$/, 'OWNER_MOBILE must be a 10-digit Indian mobile number'),

    SEED_DEMO_USERS: booleanEnv,
    DEMO_USER_PASSWORD: z.string().optional(),

    DATA_ENCRYPTION_KEY: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{64}$/, 'DATA_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)'),
    IMPORT_MAX_UPLOAD_MB: z.coerce.number().positive(),
    IMPORT_MAX_ROWS: z.coerce.number().int().positive(),
    SEED_SAMPLE_MASTERS: booleanEnv,

    WORKER_INLINE: z.enum(['true', 'false']).optional(),
    WORKER_POLL_MS: z.coerce.number().int().positive().optional(),
    LIBREOFFICE_PATH: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    const accessSecret = data.JWT_ACCESS_SECRET || data.JWT_SECRET;
    if (!accessSecret || accessSecret.length < 16) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET (or JWT_SECRET) must be set in .env and be at least 16 characters',
      });
    }

    const accessTtl = data.ACCESS_TOKEN_TTL || data.JWT_EXPIRES_IN;
    if (!accessTtl || !accessTtl.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['ACCESS_TOKEN_TTL'],
        message: 'ACCESS_TOKEN_TTL (or JWT_EXPIRES_IN) must be set in .env',
      });
    }

    if (data.STORAGE_DRIVER === 'local') {
      const uploadDir = data.LOCAL_UPLOAD_DIR || data.UPLOAD_DIR;
      if (!uploadDir || !uploadDir.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['LOCAL_UPLOAD_DIR'],
          message: 'LOCAL_UPLOAD_DIR (or UPLOAD_DIR) is required when STORAGE_DRIVER=local',
        });
      }
    }

    if (data.STORAGE_DRIVER === 'cloudinary') {
      if (!data.CLOUDINARY_URL || !data.CLOUDINARY_URL.startsWith('cloudinary://')) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLOUDINARY_URL'],
          message: 'CLOUDINARY_URL (starting with cloudinary://) is required when STORAGE_DRIVER=cloudinary',
        });
      }
    }

    if (data.STORAGE_DRIVER === 's3') {
      if (!data.AWS_REGION || !data.AWS_REGION.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['AWS_REGION'],
          message: 'AWS_REGION is required when STORAGE_DRIVER=s3',
        });
      }
      if (!data.AWS_S3_BUCKET || !data.AWS_S3_BUCKET.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['AWS_S3_BUCKET'],
          message: 'AWS_S3_BUCKET is required when STORAGE_DRIVER=s3',
        });
      }
    }

    if (data.SEED_DEMO_USERS && data.NODE_ENV !== 'production') {
      if (!data.DEMO_USER_PASSWORD || data.DEMO_USER_PASSWORD.length < 8) {
        ctx.addIssue({
          code: 'custom',
          path: ['DEMO_USER_PASSWORD'],
          message: 'DEMO_USER_PASSWORD (min 8 chars) is required when SEED_DEMO_USERS=true',
        });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error(
    'Missing or invalid environment variables in .env:\n',
    parsed.error.issues.map((i) => ` - ${i.path.join('.') || 'env'}: ${i.message}`).join('\n')
  );
  process.exit(1);
}

const raw = parsed.data;
const config = {
  ...raw,
  JWT_ACCESS_SECRET: raw.JWT_ACCESS_SECRET || raw.JWT_SECRET,
  ACCESS_TOKEN_TTL: (raw.ACCESS_TOKEN_TTL || raw.JWT_EXPIRES_IN).trim(),
  LOCAL_UPLOAD_DIR: (raw.LOCAL_UPLOAD_DIR || raw.UPLOAD_DIR || '').trim(),
  MAX_UPLOAD_BYTES: Math.floor(raw.MAX_UPLOAD_MB * 1024 * 1024),
  IMPORT_MAX_UPLOAD_BYTES: Math.floor(raw.IMPORT_MAX_UPLOAD_MB * 1024 * 1024),
  ALLOWED_ORIGINS: raw.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
  WORKER_INLINE: raw.WORKER_INLINE ? raw.WORKER_INLINE === 'true' : raw.NODE_ENV === 'development',
  WORKER_POLL_MS: raw.WORKER_POLL_MS || 1500,
  LIBREOFFICE_PATH: raw.LIBREOFFICE_PATH ? raw.LIBREOFFICE_PATH.trim() : null,
};

module.exports = config;