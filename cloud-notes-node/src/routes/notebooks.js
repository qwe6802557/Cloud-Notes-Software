const express = require('express');
const notebookController = require('../controllers/notebookController');
const Notebook = require('../models/Notebook');
const { protect, checkOwnership, requireJwtOnly, requireScope } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validator');

const router = express.Router();

router.use(protect);

router
    .route('/')
    .get(requireScope('notes:read'), notebookController.getUserNotebooks)
    .post(requireJwtOnly, validate(schemas.notebookCreate, 'body'), notebookController.createNotebook);

router
    .route('/:id')
    .get(requireScope('notes:read'), checkOwnership(Notebook), notebookController.getNotebook)
    .put(requireJwtOnly, validate(schemas.notebookUpdate, 'body'), notebookController.updateNotebook)
    .delete(requireJwtOnly, notebookController.deleteNotebook);

router.get('/:id/export-zip', requireJwtOnly, notebookController.exportNotebookZip);

module.exports = router;
