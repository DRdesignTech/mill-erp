const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const env = require('../configs/env');
const fileController = require('../controllers/file.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_BYTES,
    files: 1,
  },
});

const idParamSchema = z.object({
  id: z.string().uuid('Invalid file ID'),
});

// Signed download URL endpoint uses HMAC token verification directly
router.get('/download/:token', fileController.downloadSignedFile);

router.use(authenticate);

router.post('/', requirePermission('documents.view'), upload.single('file'), fileController.uploadFile);
router.get('/:id', requirePermission('documents.view'), validate({ params: idParamSchema }), fileController.getFileMetadata);
router.get('/:id/url', requirePermission('documents.view'), validate({ params: idParamSchema }), fileController.getFileSignedUrl);
router.delete('/:id', requirePermission('documents.financial'), validate({ params: idParamSchema }), fileController.deleteFile);

module.exports = router;
