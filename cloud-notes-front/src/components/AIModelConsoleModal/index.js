import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Modal,
    Table,
    Input,
    Button,
    Switch,
    Tooltip,
    Form,
    InputNumber,
    Empty,
    message
} from 'antd';
import {
    CloudSyncOutlined,
    ThunderboltOutlined,
    ReloadOutlined,
    SearchOutlined,
    SlidersOutlined
} from '@ant-design/icons';
import {
    getAdminAIModels,
    syncAdminAIModels,
    updateAdminAIModel,
    setDefaultAdminAIModel,
    testAdminAIModel,
    testAllAdminAIModels
} from '@/api/ai';
import AIModelCapabilityBadges from '@/components/AIModelCapabilityBadges';
import ConsoleSummaryBar from './ConsoleSummaryBar';
import './index.less';

const formatDateTime = value => {
    if (!value) return '-';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '-';
    const pad = num => String(num).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

const renderLatencyCell = record => {
    if (record.lastTestStatus === 'error') {
        return (
            <Tooltip title={record.lastTestError || '连通性测试失败'}>
                <span className="latency-indicator is-error">
                    <i className="latency-dot" />
                    <span>失败</span>
                </span>
            </Tooltip>
        );
    }
    if (record.lastTestStatus === 'ok' && Number.isFinite(record.lastLatencyMs)) {
        const tierClass = record.lastLatencyMs < 1500
            ? 'is-fast'
            : (record.lastLatencyMs < 4000 ? 'is-medium' : 'is-slow');
        return (
            <Tooltip title={`最近测试：${formatDateTime(record.lastTestedAt)}`}>
                <span className={`latency-indicator ${tierClass}`}>
                    <i className="latency-dot" />
                    <span>{record.lastLatencyMs} ms</span>
                </span>
            </Tooltip>
        );
    }
    return <span className="cell-placeholder">-</span>;
};

const AIModelConsoleModal = ({ open, onClose }) => {
    const [loading, setLoading] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [testingAll, setTestingAll] = useState(false);
    const [models, setModels] = useState([]);
    const [stats, setStats] = useState({
        total: 0,
        active: 0,
        inactive: 0,
        offline: 0,
        defaultModelId: '',
        defaultModelName: '',
        lastSyncedAt: null
    });
    const [statusFilter, setStatusFilter] = useState('all');
    const [keyword, setKeyword] = useState('');
    const [rowBusyMap, setRowBusyMap] = useState({});
    const [detailModel, setDetailModel] = useState(null);
    const [savingDetail, setSavingDetail] = useState(false);
    const [detailForm] = Form.useForm();

    const notifyModelsChanged = useCallback(() => {
        window.dispatchEvent(new CustomEvent('ai-models-updated'));
    }, []);

    const setRowBusy = useCallback((id, busy) => {
        setRowBusyMap(prev => {
            if (!busy) {
                const next = { ...prev };
                delete next[id];
                return next;
            }
            return { ...prev, [id]: busy };
        });
    }, []);

    const notifyNonAxiosError = useCallback((err, fallbackMsg) => {
        if (!err?.isAxiosError && !err?.response) {
            message.error(err?.message || fallbackMsg);
        }
    }, []);

    const fetchModels = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getAdminAIModels();
            setModels(Array.isArray(res?.models) ? res.models : []);
            if (res?.stats) {
                setStats(res.stats);
            }
        } catch (err) {
            notifyNonAxiosError(err, '获取模型列表失败');
        } finally {
            setLoading(false);
        }
    }, [notifyNonAxiosError]);

    useEffect(() => {
        if (open) {
            setStatusFilter('all');
            setKeyword('');
            fetchModels();
        }
    }, [open, fetchModels]);

    const abnormalCount = useMemo(() => {
        return models.filter(item => item.lastTestStatus === 'error' || !item.upstreamAvailable).length;
    }, [models]);

    const filteredModels = useMemo(() => {
        const q = keyword.trim().toLowerCase();
        return models.filter(item => {
            const effectiveActive = item.isActive && item.upstreamAvailable;
            if (statusFilter === 'active' && !effectiveActive) return false;
            if (statusFilter === 'inactive' && effectiveActive) return false;
            if (!q) return true;
            const text = `${item.modelName} ${item.modelId} ${item.providerName}`.toLowerCase();
            return text.includes(q);
        });
    }, [models, statusFilter, keyword]);

    const handleSyncFromGateway = async () => {
        setSyncing(true);
        try {
            const res = await syncAdminAIModels();
            setModels(Array.isArray(res?.models) ? res.models : []);
            if (res?.stats) {
                setStats(res.stats);
            }
            notifyModelsChanged();
            message.success(`同步完成：新增 ${res?.added || 0} 个，更新 ${res?.updated || 0} 个${res?.offline ? `，下线 ${res.offline} 个` : ''}`);
        } catch (err) {
            notifyNonAxiosError(err, '同步上游网关模型失败');
        } finally {
            setSyncing(false);
        }
    };

    const handleTestAll = async () => {
        setTestingAll(true);
        try {
            const res = await testAllAdminAIModels();
            await fetchModels();
            message.success(`全量测试完成：通过 ${res?.successCount || 0} / ${res?.total || 0}`);
        } catch (err) {
            notifyNonAxiosError(err, '全量连通性测试失败');
        } finally {
            setTestingAll(false);
        }
    };

    const handleToggleActive = useCallback(async (record, checked) => {
        if (!checked && record.isDefault) {
            message.warning('请先将其他启用模型设为默认，再停用当前默认模型');
            return;
        }
        setRowBusy(record.id, 'toggle');
        try {
            await updateAdminAIModel(record.id, { isActive: checked });
            await fetchModels();
            notifyModelsChanged();
            message.success(`${record.modelName} 已${checked ? '启用' : '停用'}`);
        } catch (err) {
            notifyNonAxiosError(err, '切换模型状态失败');
        } finally {
            setRowBusy(record.id, null);
        }
    }, [setRowBusy, fetchModels, notifyModelsChanged, notifyNonAxiosError]);

    const handleSetDefault = useCallback(async record => {
        setRowBusy(record.id, 'default');
        try {
            await setDefaultAdminAIModel(record.id);
            await fetchModels();
            notifyModelsChanged();
            message.success(`已将 ${record.modelName} 设为默认模型`);
        } catch (err) {
            notifyNonAxiosError(err, '设置默认模型失败');
        } finally {
            setRowBusy(record.id, null);
        }
    }, [setRowBusy, fetchModels, notifyModelsChanged, notifyNonAxiosError]);

    const handleTestSingle = useCallback(async record => {
        setRowBusy(record.id, 'test');
        try {
            const res = await testAdminAIModel(record.id);
            const updated = res?.model;
            if (updated) {
                setModels(prev => prev.map(item => (item.id === updated.id ? updated : item)));
                if (updated.lastTestStatus === 'ok') {
                    message.success(`${updated.modelName} 响应 ${updated.lastLatencyMs} ms`);
                } else {
                    message.warning(`${updated.modelName} 测试失败：${updated.lastTestError || '连接异常'}`);
                }
            }
        } catch (err) {
            notifyNonAxiosError(err, '测试模型失败');
        } finally {
            setRowBusy(record.id, null);
        }
    }, [setRowBusy, notifyNonAxiosError]);

    const openDetailModal = useCallback(record => {
        setDetailModel(record);
        detailForm.setFieldsValue({
            modelName: record.modelName,
            description: record.description || '',
            supportsVision: Boolean(record.supportsVision),
            supportsReasoning: Boolean(record.supportsReasoning),
            sortOrder: Number.isFinite(record.sortOrder) ? record.sortOrder : 100
        });
    }, [detailForm]);

    const handleSaveDetail = async () => {
        if (!detailModel) return;
        try {
            const values = await detailForm.validateFields();
            setSavingDetail(true);
            await updateAdminAIModel(detailModel.id, {
                modelName: values.modelName,
                description: values.description || '',
                supportsVision: Boolean(values.supportsVision),
                supportsReasoning: Boolean(values.supportsReasoning),
                sortOrder: Number(values.sortOrder)
            });
            await fetchModels();
            notifyModelsChanged();
            setDetailModel(null);
            message.success('模型详情已保存');
        } catch (err) {
            if (!err?.errorFields) {
                notifyNonAxiosError(err, '保存模型详情失败');
            }
        } finally {
            setSavingDetail(false);
        }
    };

    const columns = useMemo(() => [
        {
            title: '模型名称与 ID',
            dataIndex: 'modelName',
            key: 'modelName',
            width: 300,
            render: (_, record) => (
                <div className="model-identity-cell">
                    <div className="model-name-row">
                        <span className="model-display-name" title={record.modelName}>
                            {record.modelName}
                        </span>
                        {record.isDefault && record.isActive && record.upstreamAvailable && (
                            <span className="console-badge is-default">默认</span>
                        )}
                        {!record.upstreamAvailable && (
                            <span className="console-badge is-offline">上游已下线</span>
                        )}
                    </div>
                    <div className="model-id-code" title={record.modelId}>
                        {record.modelId}
                    </div>
                </div>
            )
        },
        {
            title: '供应商',
            dataIndex: 'providerName',
            key: 'providerName',
            width: 120,
            render: val => <span className="console-provider-text">{val || 'system'}</span>
        },
        {
            title: '能力',
            key: 'capabilities',
            width: 160,
            align: 'center',
            render: (_, record) => (
                <AIModelCapabilityBadges
                    variant="plain"
                    supportsVision={record.supportsVision}
                    supportsReasoning={record.supportsReasoning}
                    showPlaceholder
                />
            )
        },
        {
            title: '延迟',
            dataIndex: 'lastLatencyMs',
            key: 'lastLatencyMs',
            width: 112,
            align: 'center',
            render: (_, record) => renderLatencyCell(record)
        },
        {
            title: '状态',
            dataIndex: 'isActive',
            key: 'isActive',
            width: 80,
            align: 'center',
            render: (active, record) => {
                const busy = rowBusyMap[record.id];
                return (
                    <Switch
                        size="small"
                        checked={Boolean(active && record.upstreamAvailable)}
                        disabled={!record.upstreamAvailable || busy === 'default'}
                        loading={busy === 'toggle'}
                        onChange={checked => handleToggleActive(record, checked)}
                    />
                );
            }
        },
        {
            title: '操作',
            key: 'actions',
            width: 206,
            align: 'right',
            render: (_, record) => {
                const busy = rowBusyMap[record.id];
                const isDefaultActive = record.isDefault && record.isActive && record.upstreamAvailable;
                return (
                    <div className="console-row-actions">
                        {isDefaultActive ? (
                            <span className="console-default-hint">默认模型</span>
                        ) : (
                            <Button
                                type="link"
                                size="small"
                                disabled={!record.upstreamAvailable}
                                loading={busy === 'default'}
                                onClick={() => handleSetDefault(record)}
                            >
                                设为默认
                            </Button>
                        )}
                        <Button
                            type="link"
                            size="small"
                            disabled={!record.upstreamAvailable}
                            loading={busy === 'test'}
                            onClick={() => handleTestSingle(record)}
                        >
                            测试
                        </Button>
                        <Button
                            type="link"
                            size="small"
                            className="action-muted-link"
                            onClick={() => openDetailModal(record)}
                        >
                            查看详情
                        </Button>
                    </div>
                );
            }
        }
    ], [rowBusyMap, handleToggleActive, handleSetDefault, handleTestSingle, openDetailModal]);

    return (
        <>
            <Modal
                open={open}
                onCancel={onClose}
                footer={null}
                width={1120}
                centered
                destroyOnClose
                className="ai-model-console-modal"
                title={
                    <div className="console-modal-header">
                        <div className="header-left">
                            <span className="header-icon-box">
                                <SlidersOutlined />
                            </span>
                            <div className="header-text">
                                <span className="header-title">AI 模型运行控制台</span>
                                <span className="header-meta">
                                    <span>统一管理上游网关模型同步、启停策略与实时延迟探针</span>
                                    <span className="meta-dot" />
                                    <span>上次同步：<code>{formatDateTime(stats.lastSyncedAt)}</code></span>
                                </span>
                            </div>
                        </div>
                        <div className="header-right-actions">
                            <Tooltip title="刷新模型列表">
                                <Button
                                    icon={<ReloadOutlined spin={loading} />}
                                    loading={loading}
                                    onClick={fetchModels}
                                    aria-label="刷新列表"
                                />
                            </Tooltip>
                            <Button
                                icon={<ThunderboltOutlined />}
                                loading={testingAll}
                                disabled={models.length === 0}
                                onClick={handleTestAll}
                            >
                                全量连通测试
                            </Button>
                            <Button
                                type="primary"
                                icon={<CloudSyncOutlined />}
                                loading={syncing}
                                onClick={handleSyncFromGateway}
                            >
                                从网关同步模型
                            </Button>
                        </div>
                    </div>
                }
            >
                <ConsoleSummaryBar stats={stats} abnormalCount={abnormalCount} />

                <div className="console-toolbar">
                    <div className="toolbar-search">
                        <Input
                            value={keyword}
                            onChange={e => setKeyword(e.target.value)}
                            placeholder="筛选模型 ID、名称或供应商..."
                            prefix={<SearchOutlined />}
                            allowClear
                        />
                    </div>

                    <div className="status-filter-group">
                        <button
                            type="button"
                            className={`filter-pill ${statusFilter === 'all' ? 'is-active' : ''}`}
                            onClick={() => setStatusFilter('all')}
                        >
                            <span>全部</span>
                            <span className="pill-count">{stats.total}</span>
                        </button>
                        <button
                            type="button"
                            className={`filter-pill ${statusFilter === 'active' ? 'is-active' : ''}`}
                            onClick={() => setStatusFilter('active')}
                        >
                            <span>已启用</span>
                            <span className="pill-count">{stats.active}</span>
                        </button>
                        <button
                            type="button"
                            className={`filter-pill ${statusFilter === 'inactive' ? 'is-active' : ''}`}
                            onClick={() => setStatusFilter('inactive')}
                        >
                            <span>已停用</span>
                            <span className="pill-count">{stats.inactive}</span>
                        </button>
                    </div>
                </div>

                <Table
                    rowKey="id"
                    columns={columns}
                    dataSource={filteredModels}
                    loading={loading}
                    size="middle"
                    className="console-models-table"
                    scroll={{ x: 860 }}
                    locale={{
                        emptyText: (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={models.length === 0 ? '尚未从上游网关同步模型，请点击上方「从网关同步模型」' : '暂无匹配的模型记录'}
                            />
                        )
                    }}
                    pagination={{
                        pageSize: 8,
                        showSizeChanger: false,
                        showTotal: total => `共 ${total} 个模型`
                    }}
                />
            </Modal>

            <Modal
                open={Boolean(detailModel)}
                onCancel={() => !savingDetail && setDetailModel(null)}
                onOk={handleSaveDetail}
                confirmLoading={savingDetail}
                title="模型详情与展示配置"
                okText="保存配置"
                cancelText="取消"
                width={520}
                centered
                destroyOnClose
                className="ai-model-detail-modal"
            >
                {detailModel && (
                    <div className="detail-modal-body">
                        <div className="detail-telemetry-grid">
                            <div className="telemetry-item">
                                <span className="telemetry-label">模型标识 (Model ID)</span>
                                <code className="telemetry-value">{detailModel.modelId}</code>
                            </div>
                            <div className="telemetry-item">
                                <span className="telemetry-label">上游供应商</span>
                                <span className="telemetry-value">{detailModel.providerName || 'system'}</span>
                            </div>
                            <div className="telemetry-item">
                                <span className="telemetry-label">上次同步时间</span>
                                <span className="telemetry-value is-mono">{formatDateTime(detailModel.lastSyncedAt)}</span>
                            </div>
                            <div className="telemetry-item">
                                <span className="telemetry-label">最近测速结果</span>
                                <span className="telemetry-value is-mono">
                                    {detailModel.lastTestStatus === 'ok'
                                        ? `${detailModel.lastLatencyMs} ms (${formatDateTime(detailModel.lastTestedAt)})`
                                        : (detailModel.lastTestStatus === 'error'
                                            ? `失败：${detailModel.lastTestError || '连接异常'}`
                                            : '未测试')}
                                </span>
                            </div>
                        </div>

                        <Form form={detailForm} layout="vertical" style={{ marginTop: 16 }}>
                            <Form.Item
                                name="modelName"
                                label="云笔记展示名称"
                                rules={[{ required: true, message: '请输入展示名称' }]}
                            >
                                <Input placeholder="例如：Spark-X2.6-4B (轻量开源)" />
                            </Form.Item>
                            <Form.Item name="description" label="模型说明简介">
                                <Input.TextArea rows={2} placeholder="简要描述适用场景，将展示在用户端 AI 设置卡片" />
                            </Form.Item>
                            <div className="detail-inline-fields">
                                <Form.Item
                                    name="supportsVision"
                                    label="支持视觉输入"
                                    valuePropName="checked"
                                    style={{ marginBottom: 0 }}
                                >
                                    <Switch checkedChildren="支持" unCheckedChildren="不支持" />
                                </Form.Item>
                                <Form.Item
                                    name="supportsReasoning"
                                    label="支持深度思考"
                                    valuePropName="checked"
                                    style={{ marginBottom: 0 }}
                                >
                                    <Switch checkedChildren="支持" unCheckedChildren="不支持" />
                                </Form.Item>
                                <Form.Item
                                    name="sortOrder"
                                    label="展示排序（越小越靠前）"
                                    style={{ marginBottom: 0, width: 168 }}
                                >
                                    <InputNumber min={0} max={9999} style={{ width: '100%' }} />
                                </Form.Item>
                            </div>
                        </Form>
                    </div>
                )}
            </Modal>
        </>
    );
};

export default AIModelConsoleModal;
