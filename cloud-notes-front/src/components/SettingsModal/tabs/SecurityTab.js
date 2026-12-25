import React from 'react';
import { Form, Input, Button, Tag } from 'antd';
import {
    LockOutlined,
    SafetyCertificateOutlined,
    EyeInvisibleOutlined,
    EyeTwoTone
} from '@ant-design/icons';
import PersonalAccessTokensSection from '../PersonalAccessTokensSection';

const SecurityTab = ({
    active,
    watchedPassword,
    passwordStrength,
    vaultStatus,
    vaultLoading,
    isChangingVaultPin,
    vaultForm,
    onStartChangeVaultPin,
    onCancelChangeVaultPin,
    onUpdateVaultPin
}) => (
    <div className={`tab-panel ${active ? 'is-visible' : 'is-hidden'}`}>
        <div className="security-notice-card">
            <SafetyCertificateOutlined className="notice-icon" />
            <div className="notice-body">
                <div className="notice-title">账号防护提示</div>
                <div className="notice-text">定期更换包含字母与数字的复杂密码，能有效保障笔记数据安全。若不修改密码，留空下方输入框即可。</div>
            </div>
        </div>

        <div className="panel-section-title security-section-spacer">修改登录密码</div>
        <Form.Item
            name="password"
            label="新登录密码"
            extra="留空则保持原密码不变；若修改则不可少于 6 位"
            rules={[
                {
                    validator: (_, val) => {
                        const trimmed = (val || '').trim();
                        if (!trimmed || trimmed.length >= 6) return Promise.resolve();
                        return Promise.reject(new Error('密码长度不能少于 6 位'));
                    }
                }
            ]}
        >
            <Input.Password
                placeholder="请输入新密码（留空则不修改）"
                autoComplete="new-password"
                iconRender={visible => (visible ? <EyeTwoTone /> : <EyeInvisibleOutlined />)}
            />
        </Form.Item>

        {watchedPassword && (
            <div className="password-strength-container">
                <div className="strength-header">
                    <span>密码强度：</span>
                    <span className={`strength-text level-${passwordStrength}`}>
                        {passwordStrength === 1 ? '弱' : passwordStrength === 2 ? '中等' : '高强度'}
                    </span>
                </div>
                <div className="strength-bars">
                    <div className={`bar ${passwordStrength >= 1 ? 'is-active level-1' : ''}`} />
                    <div className={`bar ${passwordStrength >= 2 ? 'is-active level-2' : ''}`} />
                    <div className={`bar ${passwordStrength >= 3 ? 'is-active level-3' : ''}`} />
                </div>
            </div>
        )}

        <Form.Item
            name="confirmPassword"
            label="确认新密码"
            dependencies={['password']}
            rules={[
                ({ getFieldValue }) => ({
                    validator(_, val) {
                        const pwd = (getFieldValue('password') || '').trim();
                        if (!pwd) return Promise.resolve();
                        const confirmTrimmed = (val || '').trim();
                        if (!confirmTrimmed) return Promise.reject(new Error('请再次输入新密码进行确认'));
                        if (confirmTrimmed !== pwd) return Promise.reject(new Error('两次输入的新密码不一致'));
                        return Promise.resolve();
                    }
                })
            ]}
        >
            <Input.Password
                placeholder="请再次输入新密码"
                autoComplete="new-password"
                iconRender={visible => (visible ? <EyeTwoTone /> : <EyeInvisibleOutlined />)}
            />
        </Form.Item>

        <div className="panel-section-title vault-section-header">
            <span className="vault-section-title">
                <LockOutlined className="vault-lock-icon" />
                <span>私密保险箱安全管理</span>
            </span>
            {vaultStatus.enabled ? (
                <Tag color="warning" className="vault-status-tag">已启用端到端加密</Tag>
            ) : (
                <Tag color="default" className="vault-status-tag">未配置</Tag>
            )}
        </div>

        <div className="vault-manage-card">
            <div className="vault-manage-desc">
                <div>用于对笔记本、文件夹和单篇笔记进行零知识端到端加密保护。</div>
                {vaultStatus.enabled && vaultStatus.hint && (
                    <div className="vault-hint-row">
                        当前密码提示词：<span className="vault-hint-value">{vaultStatus.hint}</span>
                    </div>
                )}
            </div>

            {!isChangingVaultPin ? (
                <div className="vault-trigger-row">
                    <Button type="default" size="middle" onClick={onStartChangeVaultPin}>
                        {vaultStatus.enabled ? '修改私密安全密码' : '初始化安全密码'}
                    </Button>
                </div>
            ) : (
                <div className="vault-pin-form-wrap">
                    <Form form={vaultForm} component="div" layout="vertical">
                        {vaultStatus.enabled && (
                            <Form.Item
                                name="loginPassword"
                                label="当前账号登录密码"
                                extra="需验证您的登录密码以确保本人操作"
                                rules={[{ required: true, message: '请输入当前账号登录密码' }]}
                            >
                                <Input.Password placeholder="请输入当前登录密码" />
                            </Form.Item>
                        )}

                        {vaultStatus.enabled && (
                            <Form.Item
                                name="oldPin"
                                label="原私密安全密码"
                                extra="需验证原密码以平滑解密旧笔记并重新加密"
                                rules={[{ required: true, message: '请输入原私密安全密码' }]}
                            >
                                <Input.Password placeholder="请输入原私密安全密码" />
                            </Form.Item>
                        )}

                        <Form.Item
                            name="newPin"
                            label="新私密安全密码"
                            rules={[
                                { required: true, message: '请输入新安全密码' },
                                { min: 6, message: '安全密码不能少于 6 位' }
                            ]}
                        >
                            <Input.Password placeholder="请输入新安全密码 (至少 6 位)" />
                        </Form.Item>

                        <Form.Item
                            name="confirmNewPin"
                            label="确认新安全密码"
                            dependencies={['newPin']}
                            rules={[
                                { required: true, message: '请确认新安全密码' },
                                ({ getFieldValue }) => ({
                                    validator(_, val) {
                                        if (!val || getFieldValue('newPin') === val) return Promise.resolve();
                                        return Promise.reject(new Error('两次输入的安全密码不一致'));
                                    }
                                })
                            ]}
                        >
                            <Input.Password placeholder="请再次输入新安全密码" />
                        </Form.Item>

                        <Form.Item name="hint" label="新密码提示词 (可选)">
                            <Input placeholder="例如：生日后六位、常用数字" maxLength={30} />
                        </Form.Item>

                        <div className="vault-form-actions">
                            <Button type="primary" loading={vaultLoading} onClick={onUpdateVaultPin}>
                                保存新安全密码
                            </Button>
                            <Button onClick={onCancelChangeVaultPin}>
                                取消
                            </Button>
                        </div>
                    </Form>
                </div>
            )}
        </div>

        <PersonalAccessTokensSection active={active} />
    </div>
);

export default SecurityTab;
