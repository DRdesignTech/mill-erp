const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Rice & Pulses Mill ERP API',
    version: '1.0.0-m0',
    description: 'Milestone M0 Foundation API: Authentication, RBAC Roles & Permissions, Users, Sequential User Codes, Activity Log, File Storage, and Company Settings.',
  },
  servers: [
    {
      url: '/api/v1',
      description: 'API v1 Base Path',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string' },
              fields: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    field: { type: 'string' },
                    message: { type: 'string' },
                  },
                },
              },
              requestId: { type: 'string', nullable: true },
            },
          },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: { tags: ['Health'], summary: 'Liveness probe', responses: { 200: { description: 'OK' } } },
    },
    '/health/ready': {
      get: { tags: ['Health'], summary: 'Database readiness probe', responses: { 200: { description: 'Ready' }, 500: { description: 'Unavailable' } } },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Login with email or userCode and password',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['identifier', 'password'],
                properties: {
                  identifier: { type: 'string', example: 'owner@demo.in' },
                  password: { type: 'string', example: 'demo1234' },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Access token + httpOnly refresh cookie set' }, 401: { description: 'Invalid credentials' }, 429: { description: 'Locked out or rate limited' } },
      },
    },
    '/auth/refresh': {
      post: { tags: ['Auth'], summary: 'Rotate refresh cookie and obtain new access token', responses: { 200: { description: 'New access token issued' }, 401: { description: 'Invalid or reused token' } } },
    },
    '/auth/logout': {
      post: { tags: ['Auth'], summary: 'Revoke refresh token family and clear cookie', responses: { 200: { description: 'Logged out' } } },
    },
    '/auth/forgot-password': {
      post: { tags: ['Auth'], summary: 'Request password reset OTP & link (printed in console driver)', responses: { 200: { description: 'Generic confirmation' } } },
    },
    '/auth/verify-reset-otp': {
      post: { tags: ['Auth'], summary: 'Verify 6-digit email OTP and receive short-lived resetToken', responses: { 200: { description: 'OTP verified' }, 422: { description: 'Invalid or expired OTP' } } },
    },
    '/auth/reset-password': {
      post: { tags: ['Auth'], summary: 'Reset password using verified resetToken or email + 6-digit OTP', responses: { 200: { description: 'Password reset' }, 422: { description: 'Invalid or expired token / OTP' } } },
    },
    '/auth/change-password': {
      post: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Change own password', responses: { 200: { description: 'Password updated' } } },
    },
    '/me': {
      get: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Get authenticated user profile, role code, and permissions', responses: { 200: { description: 'User & permission list' } } },
    },
    '/users': {
      get: { tags: ['Users'], security: [{ bearerAuth: [] }], summary: 'List users (paginated)', responses: { 200: { description: 'Paginated user list' }, 403: { description: 'Forbidden' } } },
      post: { tags: ['Users'], security: [{ bearerAuth: [] }], summary: 'Create non-Owner user and generate sequential userCode', responses: { 201: { description: 'Created' }, 403: { description: 'Forbidden (including OW role attempt)' }, 409: { description: 'Duplicate email or Idempotency mismatch' } } },
    },
    '/users/{id}': {
      get: { tags: ['Users'], security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], summary: 'Get user detail', responses: { 200: { description: 'User detail' }, 404: { description: 'Not found' } } },
      patch: { tags: ['Users'], security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], summary: 'Update user fields (optimistic locking supported)', responses: { 200: { description: 'Updated' }, 403: { description: 'Forbidden' }, 409: { description: 'Conflict / version mismatch' } } },
    },
    '/users/{id}/deactivate': {
      post: { tags: ['Users'], security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], summary: 'Deactivate non-Owner user', responses: { 200: { description: 'Deactivated' }, 403: { description: 'Cannot deactivate Owner' } } },
    },
    '/users/{id}/activate': {
      post: { tags: ['Users'], security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], summary: 'Activate user', responses: { 200: { description: 'Activated' } } },
    },
    '/users/{id}/reset-password': {
      post: { tags: ['Users'], security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], summary: 'Owner resets user password (forces mustChangePassword)', responses: { 200: { description: 'Reset' } } },
    },
    '/roles': {
      get: { tags: ['Roles'], security: [{ bearerAuth: [] }], summary: 'List system roles and permissions', responses: { 200: { description: 'Role list' } } },
    },
    '/roles/{id}': {
      get: { tags: ['Roles'], security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], summary: 'Get role by ID', responses: { 200: { description: 'Role detail' } } },
    },
    '/roles/{id}/permissions': {
      put: { tags: ['Roles'], security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], summary: 'Replace permissions for a role', responses: { 200: { description: 'Permissions updated' } } },
    },
    '/permissions': {
      get: { tags: ['Roles'], security: [{ bearerAuth: [] }], summary: 'List all permission keys', responses: { 200: { description: 'Permissions list' } } },
    },
    '/activity': {
      get: { tags: ['Activity'], security: [{ bearerAuth: [] }], summary: 'List append-only activity audit logs', responses: { 200: { description: 'Paginated logs' } } },
    },
    '/files': {
      post: { tags: ['Files'], security: [{ bearerAuth: [] }], summary: 'Upload attachment with magic-byte validation', responses: { 201: { description: 'Uploaded' }, 413: { description: 'File too large' }, 422: { description: 'Invalid signature' } } },
    },
    '/files/{id}': {
      get: { tags: ['Files'], security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], summary: 'Get attachment metadata', responses: { 200: { description: 'Metadata' } } },
      delete: { tags: ['Files'], security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], summary: 'Soft delete attachment', responses: { 200: { description: 'Soft deleted' } } },
    },
    '/files/{id}/url': {
      get: { tags: ['Files'], security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], summary: 'Generate short-lived signed download URL', responses: { 200: { description: 'Signed URL' } } },
    },
    '/files/download/{token}': {
      get: { tags: ['Files'], parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }], summary: 'Download file via signed token', responses: { 200: { description: 'File stream' }, 401: { description: 'Expired or invalid token' } } },
    },
    '/settings': {
      get: { tags: ['Settings'], security: [{ bearerAuth: [] }], summary: 'Get company and operational settings', responses: { 200: { description: 'Settings object' } } },
      put: { tags: ['Settings'], security: [{ bearerAuth: [] }], summary: 'Update settings (supports optimistic locking)', responses: { 200: { description: 'Updated settings' }, 409: { description: 'Version conflict' } } },
    },
    '/parties': {
      get: { tags: ['Parties'], security: [{ bearerAuth: [] }], summary: 'List vendors, customers, or transporters (filtered by role)', responses: { 200: { description: 'Paginated parties' } } },
      post: { tags: ['Parties'], security: [{ bearerAuth: [] }], summary: 'Create vendor, customer, or transporter', responses: { 201: { description: 'Created' }, 409: { description: 'GSTIN conflict or DUPLICATE_SUSPECTED' } } },
    },
    '/parties/{id}': {
      get: { tags: ['Parties'], security: [{ bearerAuth: [] }], summary: 'Get party details', responses: { 200: { description: 'Party record' } } },
      patch: { tags: ['Parties'], security: [{ bearerAuth: [] }], summary: 'Update party (optimistic version)', responses: { 200: { description: 'Updated' } } },
    },
    '/parties/{id}/summary': {
      get: { tags: ['Parties'], security: [{ bearerAuth: [] }], summary: 'Get party profile, opening balance, masked/unmasked banks, and vehicles', responses: { 200: { description: 'Summary' } } },
    },
    '/parties/import/template': {
      get: { tags: ['Party Import'], security: [{ bearerAuth: [] }], summary: 'Download Excel import template (.xlsx)', responses: { 200: { description: 'XLSX file' } } },
    },
    '/parties/import': {
      post: { tags: ['Party Import'], security: [{ bearerAuth: [] }], summary: 'Upload and validate vendor/customer .xlsx or .csv', responses: { 201: { description: 'Validated batch' } } },
    },
    '/parties/import/{id}/commit': {
      post: { tags: ['Party Import'], security: [{ bearerAuth: [] }], summary: 'Commit VALID rows from batch atomically', responses: { 200: { description: 'Committed' }, 409: { description: 'Already committed' } } },
    },
    '/vendor-types': {
      get: { tags: ['Master Data'], security: [{ bearerAuth: [] }], summary: 'List vendor types', responses: { 200: { description: 'Vendor types' } } },
      post: { tags: ['Master Data'], security: [{ bearerAuth: [] }], summary: 'Create vendor type', responses: { 201: { description: 'Created' } } },
    },
    '/product-categories': {
      get: { tags: ['Products'], security: [{ bearerAuth: [] }], summary: 'List product categories', responses: { 200: { description: 'Categories' } } },
      post: { tags: ['Products'], security: [{ bearerAuth: [] }], summary: 'Create product category', responses: { 201: { description: 'Created' } } },
    },
    '/products': {
      get: { tags: ['Products'], security: [{ bearerAuth: [] }], summary: 'List products / varieties', responses: { 200: { description: 'Paginated products' } } },
      post: { tags: ['Products'], security: [{ bearerAuth: [] }], summary: 'Create product', responses: { 201: { description: 'Created' } } },
    },
    '/warehouses': {
      get: { tags: ['Warehouses'], security: [{ bearerAuth: [] }], summary: 'List godowns / warehouses', responses: { 200: { description: 'Paginated warehouses' } } },
      post: { tags: ['Warehouses'], security: [{ bearerAuth: [] }], summary: 'Create warehouse', responses: { 201: { description: 'Created' } } },
    },
    '/company-bank-accounts': {
      get: { tags: ['Company Banks'], security: [{ bearerAuth: [] }], summary: 'List company bank accounts (decrypted for banks.view)', responses: { 200: { description: 'Bank accounts' } } },
      post: { tags: ['Company Banks'], security: [{ bearerAuth: [] }], summary: 'Create company bank account', responses: { 201: { description: 'Created' } } },
    },
    '/lookups/parties': {
      get: { tags: ['Lookups'], security: [{ bearerAuth: [] }], summary: 'Active party dropdown lookup', responses: { 200: { description: 'Lookup list' } } },
    },
    '/lookups/products': {
      get: { tags: ['Lookups'], security: [{ bearerAuth: [] }], summary: 'Active product dropdown lookup', responses: { 200: { description: 'Lookup list' } } },
    },
    '/lookups/warehouses': {
      get: { tags: ['Lookups'], security: [{ bearerAuth: [] }], summary: 'Active warehouse dropdown lookup', responses: { 200: { description: 'Lookup list' } } },
    },
    '/lookups/vendor-types': {
      get: { tags: ['Lookups'], security: [{ bearerAuth: [] }], summary: 'Active vendor types lookup', responses: { 200: { description: 'Lookup list' } } },
    },
  },
};

module.exports = openApiSpec;
