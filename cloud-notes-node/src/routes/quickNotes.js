const express = require('express');
const quickNoteController = require('../controllers/quickNoteController');
const { protect, requireJwtOnly, requireScope } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validator');
const { uploadStashFile } = require('../middleware/upload');
const { quickNotesUploadLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

router.use(protect);

router.get('/', requireScope('quicknotes:read'), quickNoteController.listQuickNotes);
router.get('/delta', requireScope('quicknotes:read'), quickNoteController.deltaQuickNotes);
router.post('/text', requireScope('quicknotes:write'), validate(schemas.quickNoteText, 'body'), quickNoteController.createTextMemo);
router.post('/upload', requireScope('quicknotes:write'), quickNotesUploadLimiter, uploadStashFile.single('file'), quickNoteController.uploadFileMemo);

router.post('/folder/promote', requireScope('quicknotes:write'), quickNoteController.promoteFolder);
router.delete('/folder', requireJwtOnly, quickNoteController.deleteFolder);
router.get('/folder/download', requireScope('quicknotes:read'), quickNoteController.downloadFolder);

router.post('/:id/promote', requireScope('quicknotes:write'), quickNoteController.promoteMemo);
router.post('/:id/extend', requireScope('quicknotes:write'), quickNoteController.extendMemo);
router.post('/:id/to-note', requireScope('quicknotes:write', 'notes:write'), quickNoteController.convertToNote);
router.delete('/:id', requireJwtOnly, quickNoteController.deleteMemo);

module.exports = router;
