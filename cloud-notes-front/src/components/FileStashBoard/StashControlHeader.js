import React from 'react';
import { Button, Segmented, Tooltip } from 'antd';
import {
    FolderOutlined,
    ReloadOutlined,
    SendOutlined,
    UnorderedListOutlined
} from '@ant-design/icons';
import { formatBytes } from '@/utils/quickMemoHelper';

const DEFAULT_PERMANENT_LIMIT_BYTES = 2 * 1024 * 1024 * 1024;

const KIND_FILTER_OPTIONS = [
    { key: 'all', label: '全部' },
    { key: 'text_link', label: '文本链接' },
    { key: 'image', label: '图片' },
    { key: 'file', label: '文件' }
];

/**
 * 随心记紧凑建筑感控制顶栏（标题 + 视图切换分段器 + 永久配额线性进度条 + 单行筛选轨）
 *
 * @param {object} props
 * @param {'timeline'|'folder'} props.viewMode 当前视图模式
 * @param {Function} props.onViewModeChange 切换视图模式回调
 * @param {'all'|'temp'|'permanent'} props.storageFilter 当前存储分区筛选
 * @param {Function} props.onStorageFilterChange 切换存储分区回调
 * @param {'all'|'text_link'|'image'|'file'} props.kindFilter 当前内容类型筛选
 * @param {Function} props.onKindFilterChange 切换内容类型回调
 * @param {{ all: number, temp: number, permanent: number }} props.counts 各存储分区计数
 * @param {{ permanentUsedBytes?: number, permanentLimitBytes?: number }} props.quota 永久存储配额信息
 * @param {boolean} props.loading 是否正在拉取列表
 * @param {Function} props.onRefresh 手动刷新列表回调
 */
export default function StashControlHeader({
    viewMode = 'timeline',
    onViewModeChange,
    storageFilter = 'all',
    onStorageFilterChange,
    kindFilter = 'all',
    onKindFilterChange,
    counts = { all: 0, temp: 0, permanent: 0 },
    quota,
    loading = false,
    onRefresh
}) {
    const usedBytes = Math.max(0, Number(quota?.permanentUsedBytes || 0));
    const limitBytes = Math.max(1, Number(quota?.permanentLimitBytes || DEFAULT_PERMANENT_LIMIT_BYTES));
    const rawPercent = (usedBytes / limitBytes) * 100;
    const displayPercent = usedBytes > 0 ? Math.min(100, Math.max(2, rawPercent)) : 0;
    const quotaLevelClass = rawPercent >= 95 ? 'is-danger' : rawPercent >= 80 ? 'is-warn' : '';

    return (
        <div className="stash-control-header">
            {/* 第一行：主标题 + 对话流/文件夹目录分段切换 + 永久配额进度条 + 刷新 */}
            <div className="stash-header-bar">
                <div className="stash-header-left">
                    <h2 className="stash-title">
                        <SendOutlined className="title-icon" />
                        <span>随心记</span>
                    </h2>

                    <div className="stash-view-segmented" role="tablist" aria-label="随心记视图切换">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'timeline'}
                            className={`view-seg-btn ${viewMode === 'timeline' ? 'is-active' : ''}`}
                            onClick={() => onViewModeChange?.('timeline')}
                        >
                            <UnorderedListOutlined />
                            <span>对话流</span>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'folder'}
                            className={`view-seg-btn ${viewMode === 'folder' ? 'is-active' : ''}`}
                            onClick={() => onViewModeChange?.('folder')}
                        >
                            <FolderOutlined />
                            <span>文件夹目录</span>
                        </button>
                    </div>
                </div>

                <div className="stash-header-right">
                    <div
                        className={`stash-quota-meter ${quotaLevelClass}`}
                        title={`永久保留空间已用 ${formatBytes(usedBytes)} / ${formatBytes(limitBytes)}`}
                    >
                        <div className="quota-meta-row">
                            <span className="quota-label">永久配额</span>
                            <span className="quota-nums">
                                {formatBytes(usedBytes)} / {formatBytes(limitBytes)}
                            </span>
                        </div>
                        <div className="quota-track" role="progressbar" aria-valuenow={Math.round(rawPercent)} aria-valuemin={0} aria-valuemax={100}>
                            <div className="quota-fill" style={{ width: `${displayPercent}%` }} />
                        </div>
                    </div>

                    <Tooltip title="刷新随心记">
                        <Button
                            size="small"
                            type="text"
                            icon={<ReloadOutlined spin={loading} />}
                            onClick={onRefresh}
                            className="stash-refresh-btn"
                            aria-label="刷新随心记"
                        />
                    </Tooltip>
                </div>
            </div>

            {/* 第二行：存储分区与内容类型单行筛选轨 */}
            <div className="stash-filter-bar">
                <Segmented
                    size="small"
                    value={storageFilter}
                    onChange={onStorageFilterChange}
                    options={[
                        {
                            value: 'all',
                            label: (
                                <span className="tab-label">
                                    全部
                                    <span className="badge-count">{counts.all}</span>
                                </span>
                            )
                        },
                        {
                            value: 'temp',
                            label: (
                                <span className="tab-label">
                                    临时 20 分钟
                                    <span className="badge-count is-temp">{counts.temp}</span>
                                </span>
                            )
                        },
                        {
                            value: 'permanent',
                            label: (
                                <span className="tab-label">
                                    永久保存
                                    <span className="badge-count is-perm">{counts.permanent}</span>
                                </span>
                            )
                        }
                    ]}
                />

                {viewMode === 'timeline' && (
                    <div className="kind-filter-pills">
                        {KIND_FILTER_OPTIONS.map(f => (
                            <button
                                key={f.key}
                                type="button"
                                className={`kind-pill-btn ${kindFilter === f.key ? 'is-active' : ''}`}
                                onClick={() => onKindFilterChange?.(f.key)}
                            >
                                {f.label}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
