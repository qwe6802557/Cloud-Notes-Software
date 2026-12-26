const express = require('express');
const noteController = require('../controllers/noteController');
const productivityController = require('../controllers/productivityController');
const { protect, requireJwtOnly, requireScope } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validator');

const router = express.Router();

router.use(protect);

router.get('/blog-config', requireJwtOnly, productivityController.getBlogPublishConfig);
router.put('/blog-config', requireJwtOnly, productivityController.updateBlogPublishConfig);
router.get('/search', requireScope('notes:read'), noteController.searchNotes);
router.get('/recent', requireScope('notes:read'), noteController.getRecentNotes);
router.get('/starred', requireScope('notes:read'), noteController.getStarredNotes);
router.get('/deleted', requireJwtOnly, noteController.getDeletedNotes);
router.get('/graph', requireScope('notes:read'), noteController.getKnowledgeGraph);
router.get('/suggest-links', requireScope('notes:read'), noteController.suggestNoteLinks);
router.get('/dictionary', requireScope('notes:read'), noteController.getNoteDictionary);
router.get('/index-sync', requireScope('notes:read'), noteController.syncNoteIndex);
router.get('/delta-sync', requireJwtOnly, noteController.deltaSyncNotes);
router.get('/notebook/:notebookId', requireScope('notes:read'), noteController.getNotebookNotes);
router.get('/target-destinations', requireScope('notes:read'), noteController.getTargetDestinations);
router.post('/', requireScope('notes:write'), validate(schemas.noteCreate, 'body'), noteController.createNote);
router.post('/upsert', requireScope('notes:write'), noteController.upsertNote);
router.get('/:id', requireScope('notes:read'), noteController.getNote);
router.get('/:id/graph-context', requireScope('notes:read'), noteController.getNoteGraphContext);
router.get('/:id/backlinks', requireScope('notes:read'), noteController.getNoteBacklinks);
router.get('/:id/export-zip', requireJwtOnly, noteController.exportNoteZip);
router.post('/:id/blog/preview', requireJwtOnly, productivityController.previewNoteAsBlogMdx);
router.post('/:id/blog/publish', requireJwtOnly, productivityController.publishNoteToPersonalBlog);
router.put('/:id', requireScope('notes:write'), noteController.updateNote);
router.put('/:id/starred', requireScope('notes:write'), noteController.toggleStarred);
router.put('/:id/restore', requireJwtOnly, noteController.restoreNote);
router.put('/:id/move', requireScope('notes:write'), validate(schemas.noteMove, 'body'), noteController.moveNote);
router.get('/:id/histories', requireJwtOnly, noteController.getNoteHistories);
router.get('/:id/histories/:historyId', requireJwtOnly, noteController.getNoteHistoryDetail);
router.post('/:id/histories/:historyId/rollback', requireJwtOnly, noteController.rollbackNoteHistory);
router.delete('/trash', requireJwtOnly, noteController.emptyTrash);
router.delete('/:id/permanent', requireJwtOnly, noteController.permanentlyDeleteNote);
router.delete('/:id', requireJwtOnly, noteController.deleteNote);

module.exports = router;
