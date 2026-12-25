const Note = require('../models/Note');
const noteLinkService = require('../services/noteLinkService');
const noteGraphContextService = require('../services/noteGraphContextService');
const noteListService = require('../services/noteListService');
const noteMutationService = require('../services/noteMutationService');
const noteHistoryService = require('../services/noteHistoryService');
const noteSyncAndSearchService = require('../services/noteSyncAndSearchService');
const {
    permanentlyDeleteNote: purgeSingleTrashNode,
    emptyUserTrash,
    exportNoteZip: streamNoteZip
} = require('../services/noteLifecycleService');
const { isPatRequest } = require('../middleware/auth');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

const buildAccessOptions = req => (isPatRequest(req) ? { excludeEncrypted: true } : {});

// 保留内部摘要工具导出，确保既有投影单测契约兼容
exports._extractNoteExcerpt = noteListService.extractNoteExcerpt;

exports.createNote = asyncHandler(async (req, res) => {
    const result = await noteMutationService.createNote(req.user._id, req.body, buildAccessOptions(req));
    res.status(result.statusCode).json({
        code: 200,
        message: result.message,
        data: { note: result.note }
    });
});

exports.getNotebookNotes = asyncHandler(async (req, res) => {
    const data = await noteListService.getNotebookNotes(
        req.user._id,
        req.params.notebookId,
        req.query,
        buildAccessOptions(req)
    );
    res.status(200).json({
        code: 200,
        message: '获取笔记列表成功',
        data
    });
});

exports.getStarredNotes = asyncHandler(async (req, res) => {
    const data = await noteListService.getStarredNotes(req.user._id, req.query, buildAccessOptions(req));
    res.status(200).json({
        code: 200,
        message: '获取收藏笔记成功',
        data
    });
});

exports.getRecentNotes = asyncHandler(async (req, res) => {
    const data = await noteListService.getRecentNotes(req.user._id, req.query, buildAccessOptions(req));
    res.status(200).json({
        code: 200,
        message: '获取最近文档成功',
        data
    });
});

exports.getNote = asyncHandler(async (req, res) => {
    const note = await noteMutationService.getNote(req.user._id, req.params.id, buildAccessOptions(req));
    res.status(200).json({
        code: 200,
        message: '获取笔记成功',
        data: { note }
    });
});

exports.getNoteGraphContext = asyncHandler(async (req, res) => {
    const data = await noteGraphContextService.getNoteWithGraph(
        req.user._id,
        req.params.id,
        buildAccessOptions(req)
    );
    res.status(200).json({
        code: 200,
        message: '获取笔记双链上下文成功',
        data
    });
});

exports.upsertNote = asyncHandler(async (req, res) => {
    const data = await noteGraphContextService.createOrAppendNote(
        req.user._id,
        req.user,
        req.body,
        buildAccessOptions(req)
    );
    res.status(data.action === 'created' ? 201 : 200).json({
        code: 200,
        message: data.action === 'created' ? '创建笔记成功' : '更新笔记成功',
        data
    });
});

exports.updateNote = asyncHandler(async (req, res) => {
    const result = await noteMutationService.updateNote(
        req.user._id,
        req.params.id,
        req.body,
        req.user,
        buildAccessOptions(req)
    );
    if (result.conflict) {
        return res.status(409).json({
            code: 409,
            status: 'conflict',
            message: '云端笔记存在更新版本，请对比处理冲突',
            data: { serverNote: result.serverNote }
        });
    }

    res.status(200).json({
        code: 200,
        message: '更新笔记成功',
        data: result.idempotent
            ? { note: result.note, idempotent: true }
            : { note: result.note }
    });
});

exports.toggleStarred = asyncHandler(async (req, res) => {
    const { isStarred } = req.body;
    const note = await noteMutationService.toggleStarred(
        req.user._id,
        req.params.id,
        isStarred,
        buildAccessOptions(req)
    );
    res.status(200).json({
        code: 200,
        message: isStarred ? '收藏笔记成功' : '取消收藏成功',
        data: { note }
    });
});

exports.deleteNote = asyncHandler(async (req, res) => {
    const { type } = await noteMutationService.deleteNote(req.user._id, req.params.id);
    res.status(200).json({
        code: 200,
        message: type === 'folder' ? '删除目录成功' : '删除笔记成功',
        data: null
    });
});

exports.getDeletedNotes = asyncHandler(async (req, res) => {
    const data = await noteListService.getDeletedNotes(req.user._id, req.query);
    res.status(200).json({
        code: 200,
        message: '获取回收站笔记成功',
        data
    });
});

exports.permanentlyDeleteNote = asyncHandler(async (req, res) => {
    const data = await purgeSingleTrashNode(req.user._id, req.params.id);
    res.status(200).json({
        code: 200,
        message: '已彻底删除',
        data
    });
});

exports.emptyTrash = asyncHandler(async (req, res) => {
    const data = await emptyUserTrash(req.user._id);
    res.status(200).json({
        code: 200,
        message: '回收站已清空',
        data
    });
});

exports.restoreNote = asyncHandler(async (req, res) => {
    const note = await noteMutationService.restoreNote(req.user._id, req.params.id, req.user);
    res.status(200).json({
        code: 200,
        message: '恢复成功',
        data: { note }
    });
});

exports.getTargetDestinations = asyncHandler(async (req, res) => {
    const destinations = await noteListService.getTargetDestinations(req.user._id, buildAccessOptions(req));
    res.status(200).json({
        code: 200,
        message: '获取目标位置成功',
        data: { destinations }
    });
});

exports.moveNote = asyncHandler(async (req, res) => {
    const data = await noteMutationService.moveNote(req.user._id, req.params.id, req.body, buildAccessOptions(req));
    res.status(200).json({
        code: 200,
        message: '移动成功',
        data
    });
});

exports.searchNotes = asyncHandler(async (req, res) => {
    const notes = await noteSyncAndSearchService.searchNotes(req.user._id, req.query.query, buildAccessOptions(req));
    res.status(200).json({
        code: 200,
        message: '搜索笔记成功',
        data: { notes, results: notes.length }
    });
});

exports.getNoteHistories = asyncHandler(async (req, res) => {
    const histories = await noteHistoryService.getNoteHistories(req.user._id, req.params.id);
    res.status(200).json({
        code: 200,
        message: '获取历史版本成功',
        data: { histories }
    });
});

exports.getNoteHistoryDetail = asyncHandler(async (req, res) => {
    const history = await noteHistoryService.getNoteHistoryDetail(
        req.user._id,
        req.params.id,
        req.params.historyId
    );
    res.status(200).json({
        code: 200,
        message: '获取版本详情成功',
        data: { history }
    });
});

exports.rollbackNoteHistory = asyncHandler(async (req, res) => {
    const note = await noteHistoryService.rollbackNoteHistory(
        req.user._id,
        req.params.id,
        req.params.historyId,
        req.user
    );
    res.status(200).json({
        code: 200,
        message: '版本回滚成功',
        data: { note }
    });
});

exports.getNoteBacklinks = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const userId = req.user._id;
    const accessOptions = buildAccessOptions(req);
    const note = await Note.findOne({ _id: id, userId, isDeleted: false }).select('_id isEncrypted').lean();
    if (!note) {
        throw new AppError('笔记不存在', 404);
    }
    if (accessOptions.excludeEncrypted && note.isEncrypted) {
        throw new AppError('个人访问令牌无权访问加密安全箱内容', 403);
    }

    const result = await noteLinkService.getBacklinksWithContext(userId, id, accessOptions);
    res.status(200).json({
        code: 200,
        message: '获取反向链接成功',
        data: result
    });
});

exports.getKnowledgeGraph = asyncHandler(async (req, res) => {
    const { focusNoteId, notebookId, depth } = req.query;
    const graphData = await noteLinkService.getKnowledgeGraphData(
        req.user._id,
        focusNoteId,
        notebookId,
        depth,
        buildAccessOptions(req)
    );
    res.status(200).json({
        code: 200,
        message: '获取知识网络图谱成功',
        data: graphData
    });
});

exports.suggestNoteLinks = asyncHandler(async (req, res) => {
    const suggestions = await noteSyncAndSearchService.suggestNoteLinks(
        req.user._id,
        req.query.keyword,
        buildAccessOptions(req)
    );
    res.status(200).json({
        code: 200,
        message: '获取推荐笔记成功',
        data: { suggestions }
    });
});

exports.getNoteDictionary = asyncHandler(async (req, res) => {
    const dictionary = await noteSyncAndSearchService.getNoteDictionary(req.user._id, buildAccessOptions(req));
    res.status(200).json({
        code: 200,
        message: '获取知识库词典成功',
        data: { dictionary }
    });
});

exports.syncNoteIndex = asyncHandler(async (req, res) => {
    const data = await noteSyncAndSearchService.syncNoteIndex(req.user._id, req.query.since, buildAccessOptions(req));
    res.status(200).json({
        code: 200,
        message: '获取全库离线索引成功',
        data
    });
});

exports.deltaSyncNotes = asyncHandler(async (req, res) => {
    const data = await noteSyncAndSearchService.deltaSyncNotes(req.user._id, req.query);
    res.status(200).json({
        code: 200,
        message: '获取增量同步数据成功',
        data
    });
});

exports.exportNoteZip = asyncHandler(async (req, res) => {
    await streamNoteZip(req.user._id, req.params.id, res);
});
