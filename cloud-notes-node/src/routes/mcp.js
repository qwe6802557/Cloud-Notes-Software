const express = require('express');
const { protect } = require('../middleware/auth');
const { mcpLimiter } = require('../middleware/rateLimiter');
const asyncHandler = require('../utils/asyncHandler');
const { handleSingleJsonRpcMessage } = require('../mcp/mcpProtocolHandler');

const router = express.Router();

// MCP 端点仅接受 Authorization Bearer 头（PAT 或 JWT），严禁 Query 传参
router.use(protect, mcpLimiter);

router.post('/', asyncHandler(async (req, res) => {
    const body = req.body;

    if (Array.isArray(body)) {
        if (body.length === 0) {
            return res.status(400).json({
                jsonrpc: '2.0',
                id: null,
                error: { code: -32600, message: '空 JSON-RPC 批量请求无效' }
            });
        }
        const results = await Promise.all(
            body.map(msg => handleSingleJsonRpcMessage({
                message: msg,
                user: req.user,
                authContext: req.authContext
            }))
        );
        const responses = results.filter(r => r.payload !== null).map(r => r.payload);
        if (responses.length === 0) {
            return res.status(202).end();
        }
        return res.status(200).json(responses);
    }

    const result = await handleSingleJsonRpcMessage({
        message: body,
        user: req.user,
        authContext: req.authContext
    });

    if (result.payload === null) {
        return res.status(result.statusCode || 202).end();
    }
    return res.status(result.statusCode || 200).json(result.payload);
}));

// 无状态 Streamable HTTP 服务端不维持反向 SSE 推送，返回 405 符合 MCP 规范
router.get('/', (_req, res) => {
    res.setHeader('Allow', 'POST, DELETE');
    res.status(405).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: '无状态 MCP 服务端不支持 GET SSE，请使用 POST Streamable HTTP' },
        id: null
    });
});

router.delete('/', (_req, res) => {
    res.status(204).end();
});

module.exports = router;
