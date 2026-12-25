const express = require('express');
const router = express.Router();
const { protect, requireJwtOnly, requireScope } = require('../middleware/auth');
const ragController = require('../controllers/ragController');

router.use(protect);

router.get('/stats', requireScope('rag:search'), ragController.getStats);
router.post('/reindex', requireJwtOnly, ragController.reindex);
router.post('/search', requireScope('rag:search'), ragController.search);
router.post('/chat', requireJwtOnly, ragController.streamChat);
router.get('/related-notes/:noteId', requireScope('rag:search'), ragController.getRelatedNotes);
router.get('/semantic-graph', requireScope('rag:search'), ragController.getSemanticGraph);

module.exports = router;
