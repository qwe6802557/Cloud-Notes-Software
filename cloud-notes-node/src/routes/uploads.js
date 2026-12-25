const express = require('express');
const uploadController = require('../controllers/uploadController');
const { protect, requireScope } = require('../middleware/auth');
const { uploadNoteImage } = require('../middleware/upload');
const { uploadLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

router.use(protect);

router.post('/notes', requireScope('notes:write'), uploadLimiter, uploadNoteImage.single('image'), uploadController.uploadNoteImage);

module.exports = router;
