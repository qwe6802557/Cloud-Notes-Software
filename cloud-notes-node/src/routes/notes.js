const express = require('express');
const noteController = require('../controllers/noteController');
const { protect } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validator');

const router = express.Router();

router.use(protect);

router.get('/search', noteController.searchNotes);
router.get('/recent', noteController.getRecentNotes);
router.get('/starred', noteController.getStarredNotes);
router.get('/deleted', noteController.getDeletedNotes);
router.get('/graph', noteController.getKnowledgeGraph);
router.get('/suggest-links', noteController.suggestNoteLinks);
router.get('/dictionary', noteController.getNoteDictionary);
router.get('/index-sync', noteController.syncNoteIndex);
router.get('/delta-sync', noteController.deltaSyncNotes);
router.get('/notebook/:notebookId', noteController.getNotebookNotes);
router.get('/target-destinations', noteController.getTargetDestinations);
router.post('/', validate(schemas.noteCreate, 'body'), noteController.createNote);
router.get('/:id', noteController.getNote);
router.get('/:id/backlinks', noteController.getNoteBacklinks);
router.get('/:id/export-zip', noteController.exportNoteZip);
router.put('/:id', noteController.updateNote);
router.put('/:id/starred', noteController.toggleStarred);
router.put('/:id/restore', noteController.restoreNote);
router.put('/:id/move', validate(schemas.noteMove, 'body'), noteController.moveNote);
router.get('/:id/histories', noteController.getNoteHistories);
router.get('/:id/histories/:historyId', noteController.getNoteHistoryDetail);
router.post('/:id/histories/:historyId/rollback', noteController.rollbackNoteHistory);
router.delete('/trash', noteController.emptyTrash);
router.delete('/:id/permanent', noteController.permanentlyDeleteNote);
router.delete('/:id', noteController.deleteNote);

module.exports = router;
