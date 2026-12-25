const express = require('express');
const mongoose = require('mongoose');
const authRoutes = require('./auth');
const notesRoutes = require('./notes');
const notebooksRoutes = require('./notebooks');
const uploadsRoutes = require('./uploads');
const stashRoutes = require('./stash');
const quickNotesRoutes = require('./quickNotes');
const appRoutes = require('./appRelease');
const aiRoutes = require('./ai');
const ragRoutes = require('./rag');
const mcpRoutes = require('./mcp');

const router = express.Router();

// 标准健康检查探针（供负载均衡与部署脚本校验服务与数据库连通态）
router.get('/health', (_req, res) => {
    const readyStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
    const dbState = readyStates[mongoose.connection.readyState] || 'unknown';
    const isHealthy = mongoose.connection.readyState === 1;
    res.status(isHealthy ? 200 : 503).json({
        code: isHealthy ? 200 : 503,
        status: isHealthy ? 'ok' : 'degraded',
        dbState,
        uptimeSeconds: Math.round(process.uptime())
    });
});

// API路由
router.use('/auth', authRoutes);
router.use('/notes', notesRoutes);
router.use('/notebooks', notebooksRoutes);
router.use('/uploads', uploadsRoutes);
router.use('/stash', stashRoutes);
router.use('/quick-notes', quickNotesRoutes);
router.use('/app', appRoutes);
router.use('/ai/rag', ragRoutes);
router.use('/ai', aiRoutes);
router.use('/mcp', mcpRoutes);

module.exports = router;
