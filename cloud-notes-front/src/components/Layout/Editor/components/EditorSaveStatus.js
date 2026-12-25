import React from 'react';
import { Button } from 'antd';
import { CheckCircleOutlined, CloseCircleOutlined, SyncOutlined } from '@ant-design/icons';

/**
 * 编辑器底部保存状态指示组件（复用至 ByteMD 原生状态栏与阅读模式底栏）
 */
const EditorSaveStatus = ({
    saveStatusText,
    savedTimeText,
    saveError,
    selectedNote,
    saving,
    autoSaving,
    uploadingImage,
    onRetrySave
}) => (
    <div className="bytemd-save-status-wrap">
        {saveStatusText ? (
            <div className={saveError ? 'sync-info sync-error' : 'sync-info'}>
                {saveError ? (
                    <CloseCircleOutlined style={{ color: '#ff4d4f', marginRight: 4 }} />
                ) : (
                    <SyncOutlined spin style={{ color: '#1890ff', marginRight: 4 }} />
                )}
                <span>{saveStatusText}</span>
                {saveError && selectedNote && (
                    <Button
                        type="link"
                        size="small"
                        onClick={onRetrySave}
                        disabled={saving || autoSaving || uploadingImage}
                        style={{ padding: '0 4px', height: 'auto', fontSize: 12 }}
                    >
                        重试
                    </Button>
                )}
            </div>
        ) : (
            <div className="sync-info sync-idle">
                <CheckCircleOutlined style={{ color: '#52c41a', marginRight: 4 }} />
                <span>{savedTimeText || '已同步到云端'}</span>
            </div>
        )}
    </div>
);

export default EditorSaveStatus;
