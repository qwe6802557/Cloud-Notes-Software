import React from 'react';
import { Button, Checkbox, Form, Input, Popconfirm, Select, Spin, Tag } from 'antd';
import {
    CopyOutlined,
    DeleteOutlined,
    KeyOutlined,
    PlusOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import {
    PAT_EXPIRY_OPTIONS,
    PAT_SCOPE_LABEL_MAP,
    PAT_SCOPE_OPTIONS
} from './patConstants';
import { usePersonalTokens } from './usePersonalTokens';
import './index.less';

const formatTime = value => (value ? dayjs(value).format('YYYY-MM-DD HH:mm') : '尚未使用');

const PersonalAccessTokensSection = ({ active }) => {
    const {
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
        handleDismissIssuedToken,
        handleRevokeToken
    } = usePersonalTokens(active);

    return (
        <>
            <div className="panel-section-title pat-section-header">
                <span className="pat-section-title">
                    <KeyOutlined className="pat-section-icon" />
                    <span>个人访问令牌（外部系统联动）</span>
                </span>
                {!showCreateForm && (
                    <Button
                        size="small"
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={handleOpenCreateForm}
                    >
                        新建访问令牌
                    </Button>
                )}
            </div>

            <div className="pat-manage-card">
                <div className="pat-desc">
                    用于将 ERJ Chat 对话与 IM 渠道内容沉淀至随心记或普通笔记本，并通过官方 MCP 服务赋能 ERJ Code / AI Agent 检索双链知识库。令牌采用 SHA-256 哈希落库且服务端硬隔离加密安全箱。
                </div>

                <div className="pat-mcp-endpoint-bar">
                    <div className="pat-mcp-endpoint-meta">
                        <span className="pat-mcp-endpoint-label">官方 MCP 端点（Streamable HTTP）</span>
                        <code className="pat-mcp-endpoint-url">{mcpEndpointUrl}</code>
                    </div>
                    <Button
                        size="small"
                        type="default"
                        icon={<CopyOutlined />}
                        onClick={handleCopyMcpEndpoint}
                    >
                        复制端点
                    </Button>
                </div>

                {newlyIssuedToken && (
                    <div className="pat-issued-banner">
                        <div className="pat-issued-head">
                            <span>新访问令牌已生成（仅展示这一次）</span>
                            <Button type="link" size="small" onClick={handleDismissIssuedToken}>
                                我已保存
                            </Button>
                        </div>
                        <div className="pat-issued-warn">
                            请立即复制并填入 ERJ Chat「个人中心 → 云笔记联动」，关闭后将无法再次查看明文。
                        </div>
                        <div className="pat-issued-code-row">
                            <code className="pat-issued-code">{newlyIssuedToken.token}</code>
                            <Button
                                type="primary"
                                size="small"
                                icon={<CopyOutlined />}
                                onClick={handleCopyIssuedToken}
                            >
                                复制令牌
                            </Button>
                        </div>
                    </div>
                )}

                {showCreateForm && (
                    <div className="pat-create-form">
                        <Form form={patForm} component="div" layout="vertical">
                            <Form.Item
                                name="name"
                                label="令牌用途名称"
                                rules={[
                                    { required: true, message: '请输入令牌名称' },
                                    { max: 64, message: '最多 64 个字符' }
                                ]}
                            >
                                <Input placeholder="例如：ERJ Chat 联动" maxLength={64} />
                            </Form.Item>

                            <Form.Item
                                name="scopes"
                                label="授权范围（仅限非加密内容）"
                                rules={[{ required: true, message: '请至少选择一个权限范围' }]}
                            >
                                <Checkbox.Group className="pat-scope-grid">
                                    {PAT_SCOPE_OPTIONS.map(opt => (
                                        <Checkbox key={opt.value} value={opt.value} className="pat-scope-option">
                                            <div className="pat-scope-label">{opt.label}</div>
                                            <div className="pat-scope-desc">{opt.desc}</div>
                                        </Checkbox>
                                    ))}
                                </Checkbox.Group>
                            </Form.Item>

                            <Form.Item name="expiresInDays" label="有效期">
                                <Select options={PAT_EXPIRY_OPTIONS} />
                            </Form.Item>

                            <div className="pat-form-actions">
                                <Button type="primary" loading={creating} onClick={handleCreateToken}>
                                    生成令牌
                                </Button>
                                <Button onClick={handleCancelCreateForm}>取消</Button>
                            </div>
                        </Form>
                    </div>
                )}

                <Spin spinning={loading}>
                    {tokens.length === 0 ? (
                        <div className="pat-empty-hint">
                            暂未签发访问令牌，点击右上角「新建访问令牌」即可与 ERJ Chat 建立双向联动。
                        </div>
                    ) : (
                        <div className="pat-token-list">
                            {tokens.map(item => (
                                <div key={item.id} className="pat-token-row">
                                    <div className="pat-token-main">
                                        <div className="pat-token-top">
                                            <span className="pat-token-name">{item.name}</span>
                                            <span className="pat-token-prefix">{item.tokenPrefix}</span>
                                            {item.isExpired ? (
                                                <Tag color="error">已过期</Tag>
                                            ) : (
                                                <Tag color="success">有效</Tag>
                                            )}
                                        </div>
                                        <div className="pat-token-scopes">
                                            {(item.scopes || []).map(scope => (
                                                <Tag key={scope} className="pat-scope-tag">
                                                    {PAT_SCOPE_LABEL_MAP[scope] || scope}
                                                </Tag>
                                            ))}
                                        </div>
                                        <div className="pat-token-meta">
                                            到期：{item.expiresAt ? dayjs(item.expiresAt).format('YYYY-MM-DD') : '永不过期'}
                                            {' · '}
                                            最近使用：{formatTime(item.lastUsedAt)}
                                        </div>
                                    </div>

                                    <Popconfirm
                                        title="确定吊销此访问令牌？"
                                        description="吊销后绑定该令牌的外部应用将立即失去访问权限。"
                                        okText="确认吊销"
                                        cancelText="取消"
                                        okButtonProps={{ danger: true }}
                                        onConfirm={() => handleRevokeToken(item.id)}
                                    >
                                        <Button
                                            size="small"
                                            danger
                                            type="text"
                                            icon={<DeleteOutlined />}
                                            loading={revokingId === item.id}
                                        >
                                            吊销
                                        </Button>
                                    </Popconfirm>
                                </div>
                            ))}
                        </div>
                    )}
                </Spin>
            </div>
        </>
    );
};

export default PersonalAccessTokensSection;
