import { useState, useEffect, useCallback } from 'react';
import { Form, message } from 'antd';
import {
    listPersonalTokens,
    createPersonalToken,
    revokePersonalToken
} from '@/api/pat';
import { copyTextToClipboard } from '@/utils/formatters';
import { DEFAULT_AICHAT_SCOPES } from './patConstants';

const resolveMcpEndpointUrl = () => {
    if (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
        return `${window.location.origin}/api/mcp`;
    }
    return 'https://notes.yanggenbwebsite.site/api/mcp';
};

/**
 * 个人访问令牌（PAT）状态与交互逻辑 Hook
 */
export const usePersonalTokens = active => {
    const [patForm] = Form.useForm();
    const mcpEndpointUrl = resolveMcpEndpointUrl();
    const [tokens, setTokens] = useState([]);
    const [loading, setLoading] = useState(false);
    const [creating, setCreating] = useState(false);
    const [revokingId, setRevokingId] = useState('');
    const [showCreateForm, setShowCreateForm] = useState(false);
    const [newlyIssuedToken, setNewlyIssuedToken] = useState(null);

    const fetchTokens = useCallback(async () => {
        setLoading(true);
        try {
            const res = await listPersonalTokens();
            const list = Array.isArray(res?.tokens) ? res.tokens : [];
            setTokens(list);
        } catch {
            // 错误提示已由全局请求拦截器统一处理
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!active) return;
        fetchTokens();
    }, [active, fetchTokens]);

    const handleOpenCreateForm = () => {
        setNewlyIssuedToken(null);
        patForm.setFieldsValue({
            name: 'ERJ Chat 联动',
            scopes: [...DEFAULT_AICHAT_SCOPES],
            expiresInDays: 90
        });
        setShowCreateForm(true);
    };

    const handleCancelCreateForm = () => {
        setShowCreateForm(false);
        patForm.resetFields();
    };

    const handleCreateToken = async () => {
        try {
            const values = await patForm.validateFields();
            setCreating(true);
            const payload = {
                name: (values.name || '').trim(),
                scopes: values.scopes || [],
                expiresInDays: values.expiresInDays === 'never' ? null : Number(values.expiresInDays)
            };
            const res = await createPersonalToken(payload);
            if (res?.token) {
                setNewlyIssuedToken({
                    token: res.token,
                    meta: res.tokenMeta || null
                });
                setShowCreateForm(false);
                patForm.resetFields();
                message.success('访问令牌已签发，请立即复制并妥善保存');
                await fetchTokens();
            }
        } catch (err) {
            if (err?.errorFields?.length) {
                message.warning(err.errorFields[0]?.errors?.[0] || '请完善访问令牌信息');
            }
        } finally {
            setCreating(false);
        }
    };

    const handleCopyIssuedToken = async () => {
        if (!newlyIssuedToken?.token) return;
        const ok = await copyTextToClipboard(newlyIssuedToken.token);
        if (ok) {
            message.success('访问令牌明文已复制到剪贴板');
        } else {
            message.warning('剪贴板复制失败，请手动选中复制');
        }
    };

    const handleCopyMcpEndpoint = async () => {
        const ok = await copyTextToClipboard(mcpEndpointUrl);
        if (ok) {
            message.success('MCP 服务端点地址已复制到剪贴板');
        } else {
            message.warning('剪贴板复制失败，请手动选中复制');
        }
    };

    const handleRevokeToken = async tokenId => {
        if (!tokenId) return;
        setRevokingId(tokenId);
        try {
            await revokePersonalToken(tokenId);
            if (newlyIssuedToken?.meta?.id === tokenId) {
                setNewlyIssuedToken(null);
            }
            message.success('访问令牌已吊销并立即失效');
            await fetchTokens();
        } finally {
            setRevokingId('');
        }
    };

    return {
        patForm,
        mcpEndpointUrl,
        tokens,
        loading,
        creating,
        revokingId,
        showCreateForm,
        newlyIssuedToken,
        handleOpenCreateForm,
        handleCancelCreateForm,
        handleCreateToken,
        handleCopyIssuedToken,
        handleCopyMcpEndpoint,
        handleDismissIssuedToken: () => setNewlyIssuedToken(null),
        handleRevokeToken
    };
};
