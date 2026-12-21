import multer from 'multer';
import { MAX_DOCUMENT_BYTES } from '@lifto/shared';

export const documentUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_DOCUMENT_BYTES,
    files: 3, // original file + optional preview + optional thumbnail
  },
}).fields([
  { name: 'file', maxCount: 1 },
  { name: 'preview', maxCount: 1 },
  { name: 'thumbnail', maxCount: 1 },
]);

export const singleInvoiceUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_DOCUMENT_BYTES,
    files: 1,
  },
}).single('file');
