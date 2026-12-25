const Notebook = require('../models/Notebook');
const Note = require('../models/Note');
const NoteChunk = require('../models/NoteChunk');
const { invalidateUserSemanticCache } = require('./semanticRelationService');
const { invalidateUserVectorCache } = require('./vectorCacheService');
const AppError = require('../utils/AppError');

const ALLOWED_NOTEBOOK_FIELDS = ['name', 'description', 'cover', 'isDefault', 'isEncrypted', 'sort'];

const pickNotebookPayload = raw => {
    const safe = {};
    for (const key of ALLOWED_NOTEBOOK_FIELDS) {
        if (raw && Object.prototype.hasOwnProperty.call(raw, key) && raw[key] !== undefined) {
            safe[key] = raw[key];
        }
    }
    return safe;
};

// 获取用户的所有笔记本
exports.getUserNotebooks = async (userId, options = {}) => {
    const query = {
        userId,
        isDeleted: false
    };
    if (options.excludeEncrypted) {
        query.isEncrypted = { $ne: true };
    }
    const notebooks = await Notebook.find(query).sort({ isDefault: -1, sort: 1, createdAt: -1 });

    if (notebooks.length === 0) {
        return [];
    }

    const noteCounts = await Note.aggregate([
        {
            $match: {
                userId: notebooks[0].userId,
                type: 'note',
                isDeleted: false,
                ...(options.excludeEncrypted ? { isEncrypted: { $ne: true } } : {}),
                notebookId: {
                    $in: notebooks.map(notebook => notebook._id)
                }
            }
        },
        {
            $group: {
                _id: '$notebookId',
                noteCount: { $sum: 1 }
            }
        }
    ]);

    const noteCountMap = new Map(
        noteCounts.map(item => [item._id.toString(), item.noteCount])
    );

    return notebooks.map(notebook => {
        const notebookObject = notebook.toObject();

        return {
            ...notebookObject,
            noteCount: noteCountMap.get(notebook._id.toString()) || 0
        };
    });
};

// 创建笔记本
exports.createNotebook = async (notebookData, userId) => {
    // 检查是否存在同名笔记本
    const existingNotebook = await Notebook.findOne({
        userId,
        name: notebookData.name,
        isDeleted: false
    });

    if (existingNotebook) {
        throw new AppError('已存在同名笔记本', 400);
    }

    // 如果设置为默认，则取消其他默认笔记本
    if (notebookData.isDefault) {
        await Notebook.updateMany(
            { userId, isDefault: true },
            { isDefault: false }
        );
    }

    const safePayload = pickNotebookPayload(notebookData);
    return await Notebook.create({
        ...safePayload,
        userId
    });
};

// 更新笔记本（白名单过滤防止 Mass Assignment，开启私密保护时联动清理 RAG 向量索引）
exports.updateNotebook = async (id, updateData, userId) => {
    const notebook = await Notebook.findOne({ _id: id, userId, isDeleted: false });

    if (!notebook) {
        throw new AppError('笔记本不存在', 404);
    }

    const safeUpdate = pickNotebookPayload(updateData);

    if (safeUpdate.name) {
        const existingNotebook = await Notebook.findOne({
            userId,
            name: safeUpdate.name,
            _id: { $ne: id },
            isDeleted: false
        });

        if (existingNotebook) {
            throw new AppError('已存在同名笔记本', 400);
        }
    }

    if (safeUpdate.isEncrypted !== undefined) {
        const nextEncrypted = Boolean(safeUpdate.isEncrypted);
        await Note.updateMany(
            { notebookId: id, userId },
            { isEncrypted: nextEncrypted }
        );
        if (nextEncrypted) {
            await NoteChunk.deleteMany({ notebookId: id, userId });
        }
        invalidateUserSemanticCache(userId);
        invalidateUserVectorCache(userId);
    }

    if (safeUpdate.isDefault) {
        await Notebook.updateMany(
            { userId, isDefault: true, _id: { $ne: id } },
            { isDefault: false }
        );
    }

    return await Notebook.findByIdAndUpdate(id, safeUpdate, {
        new: true,
        runValidators: true
    });
};

// 删除笔记本
exports.deleteNotebook = async (id, userId) => {
    const notebook = await Notebook.findOne({ _id: id, userId });

    if (!notebook) {
        throw new AppError('笔记本不存在', 404);
    }

    // 不允许删除默认笔记本
    if (notebook.isDefault) {
        throw new AppError('不能删除默认笔记本', 400);
    }

    // 查找默认笔记本
    const defaultNotebook = await Notebook.findOne({ userId, isDefault: true });

    if (!defaultNotebook) {
        throw new AppError('未找到默认笔记本', 500);
    }

    // 同步迁移该笔记本下的活跃与回收站笔记及 RAG 向量切片，杜绝恢复孤儿与范围检索漏检
    await Promise.all([
        Note.updateMany(
            { notebookId: id, userId },
            { notebookId: defaultNotebook._id }
        ),
        NoteChunk.updateMany(
            { notebookId: id, userId },
            { notebookId: defaultNotebook._id }
        )
    ]);
    invalidateUserSemanticCache(userId);

    // 软删除笔记本
    return await Notebook.findByIdAndUpdate(id, {
        isDeleted: true,
        updatedAt: Date.now()
    }, { new: true });
};
