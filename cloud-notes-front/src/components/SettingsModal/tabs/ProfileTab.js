import React from 'react';
import { Form, Input, Upload, Button, Tag } from 'antd';
import {
    UserOutlined,
    CameraOutlined,
    DeleteOutlined,
    CheckCircleFilled
} from '@ant-design/icons';
import { resolveAssetUrl } from '@/utils/env';

const ProfileTab = ({
    active,
    user,
    avatarUrl,
    hasCustomAvatar,
    uploadProps,
    onResetAvatar
}) => (
    <div className={`tab-panel ${active ? 'is-visible' : 'is-hidden'}`}>
        <div className="panel-section-title">头像档案</div>
        <div className="avatar-section">
            <Upload {...uploadProps}>
                <div className="avatar-circle-wrapper" title="点击更换头像">
                    {hasCustomAvatar ? (
                        <img src={resolveAssetUrl(avatarUrl)} alt="头像" className="avatar-circle-img" />
                    ) : (
                        <div className="avatar-circle-placeholder">
                            <UserOutlined />
                        </div>
                    )}
                    <div className="avatar-overlay">
                        <CameraOutlined />
                        <span>更换</span>
                    </div>
                </div>
            </Upload>
            <div className="avatar-info">
                <div className="avatar-info-title">支持 JPG / PNG 格式，小于 2MB</div>
                <div className="avatar-info-desc">建议上传正方形头像以获得最佳展示效果</div>
                {hasCustomAvatar && (
                    <Button
                        type="link"
                        size="small"
                        danger
                        className="reset-avatar-btn"
                        icon={<DeleteOutlined />}
                        onClick={onResetAvatar}
                    >
                        恢复默认头像
                    </Button>
                )}
            </div>
        </div>

        <div className="panel-divider" />

        <div className="panel-section-title">基本信息</div>
        <Form.Item
            name="username"
            label="用户昵称"
            extra="3-50 个字符，支持英文字母与数字组合"
            rules={[
                { required: true, message: '请输入用户昵称' },
                { min: 3, message: '昵称至少 3 个字符' },
                { max: 50, message: '昵称最多 50 个字符' },
                { pattern: /^[a-zA-Z0-9]+$/, message: '昵称仅支持英文字母和数字' }
            ]}
        >
            <Input placeholder="输入新的用户名" maxLength={50} autoComplete="off" />
        </Form.Item>

        <Form.Item label="绑定邮箱">
            <div className="readonly-field-box">
                <span className="readonly-text">{user.email || '未绑定'}</span>
                <Tag color="success" icon={<CheckCircleFilled />}>已验证</Tag>
            </div>
        </Form.Item>
    </div>
);

export default ProfileTab;
