import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Modal, Form, Input, Upload, message, Button, Radio, Switch, Tag, Select, Empty, Spin } from 'antd';
import {
    UserOutlined,
    CameraOutlined,
    LockOutlined,
    SafetyCertificateOutlined,
    CheckCircleFilled,
    SettingOutlined,
    EyeInvisibleOutlined,
    EyeTwoTone,
    DeleteOutlined,
    AppstoreOutlined,
    SyncOutlined,
    RobotOutlined,
    ThunderboltOutlined,
    ApiOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    RocketOutlined,
    BulbOutlined,
    CodeOutlined,
    InfoCircleOutlined,
    DesktopOutlined,
    SunOutlined,
    MoonOutlined,
    FolderOpenOutlined,
    CopyOutlined
} from '@ant-design/icons';
import { updateUserInfo } from '@/api/user';
import { getAIConfig, getActiveAIModels, updateAIConfig, testAIConnection } from '@/api/ai';
import { getUser, setUser } from '@/utils/auth';
import { resolveAssetUrl } from '@/utils/env';
import {
    getEditorPreferences,
    setEditorPreferences,
    setCachedAIConfig,
    setCachedActiveModels
} from '@/utils/preferences';
import { getVaultStatus, updateVault } from '@/api/vault';
import cryptoVault from '@/utils/cryptoVault';
import themeManager from '@/utils/themeManager';
import MirrorSettingsPanel from './MirrorSettingsPanel';
import AIModelCapabilityBadges from '@/components/AIModelCapabilityBadges';
import './index.less';

const getModelVectorIcon = modelOrId => {
    const isObject = modelOrId && typeof modelOrId === 'object';
    const id = String(isObject ? modelOrId.modelId : modelOrId || '').toLowerCase();
    if (id.includes('coder') || id.includes('build')) {
        return <CodeOutlined style={{ color: '#0284c7' }} />;
    }
    if ((isObject && modelOrId.supportsReasoning) || id.includes('deepseek') || id.includes('reason') || id.includes('qwen')) {
        return <BulbOutlined style={{ color: '#1890ff' }} />;
    }
    if (id.includes('grok')) {
        return <RocketOutlined style={{ color: '#1890ff' }} />;
    }
    return <ThunderboltOutlined style={{ color: '#1890ff' }} />;
};

const computePasswordStrength = pwd => {
    if (!pwd) return 0;
    let score = 0;
    if (pwd.length >= 6) score += 1;
    if (pwd.length >= 10) score += 1;
    if (/[0-9]/.test(pwd) && /[a-zA-Z]/.test(pwd)) score += 1;
    return Math.min(score, 3);
};

const SettingsModal = ({ open, onClose, onCancel }) => {
    const handleClose = onClose || onCancel;
    const [form] = Form.useForm();
    const [activeTab, setActiveTab] = useState('profile');
    const [submitting, setSubmitting] = useState(false);
    const [avatarUrl, setAvatarUrl] = useState('');
    const [testingAI, setTestingAI] = useState(false);
    const [testResult, setTestResult] = useState(null);
    const [systemModel, setSystemModel] = useState('');
    const [activeModels, setActiveModels] = useState([]);
    const [loadingModels, setLoadingModels] = useState(false);
    const [vaultStatus, setVaultStatus] = useState({ enabled: false, hint: '' });
    const [vaultLoading, setVaultLoading] = useState(false);
    const [isChangingVaultPin, setIsChangingVaultPin] = useState(false);
    const initialThemeRef = useRef('system');

    const handleThemeModeChange = e => {
        const nextMode = e.target.value;
        themeManager.setThemeMode(nextMode, false);
    };
    const [checkingUpdate, setCheckingUpdate] = useState(false);
    const [updateStatusText, setUpdateStatusText] = useState('');
    const [appInfo, setAppInfo] = useState(null);
    const isElectronEnv = Boolean(window.electronAPI?.isElectron);

    useEffect(() => {
        if (!open || !window.electronAPI?.appInfo?.get) return;
        window.electronAPI.appInfo.get().then(info => {
            if (info) setAppInfo(info);
        }).catch(() => {});
    }, [open]);

    const displayVersion = appInfo?.version || '1.0.0';
    const displayBuild = appInfo?.buildNumber || 1;
    const channelLabel = isElectronEnv
        ? (appInfo?.distribution === 'portable' ? 'Portable 便携版' : 'NSIS 安装版')
        : (process.env.NODE_ENV === 'production' ? 'Web 生产端' : 'Web 开发端');

    const handleCopyDiagnostics = async () => {
        const runtimeLabel = isElectronEnv
            ? `Electron v${window.electronAPI?.versions?.electron || ''} (Chromium v${window.electronAPI?.versions?.chrome || ''})`
            : 'Web Browser';
        const archLabel = window.electronAPI?.platform === 'win32'
            ? 'Windows x64'
            : (window.electronAPI?.platform || navigator.platform || 'Unknown');
        const summary = `Cloud Notes v${displayVersion} (Build #${displayBuild}) | ${channelLabel} | ${runtimeLabel} | ${archLabel}`;
        try {
            if (navigator?.clipboard?.writeText) {
                await navigator.clipboard.writeText(summary);
                message.success('系统环境摘要已复制');
                return;
            }
        } catch {
            // fallback
        }
        message.info(summary);
    };

    const handleCheckUpdate = async () => {
        if (!window.electronAPI?.updater) {
            message.info('当前运行于 Web 浏览器环境，桌面端更新仅在桌面应用内生效');
            return;
        }
        setCheckingUpdate(true);
        setUpdateStatusText('正在检查新版本...');
        try {
            const res = await window.electronAPI.updater.check(true);
            if (res?.hasUpdate) {
                setUpdateStatusText(`发现新版本 v${res.updateInfo?.version || ''}`);
            } else {
                setUpdateStatusText(`当前已是最新版本 (v${res?.currentVersion || displayVersion})`);
            }
        } catch (err) {
            setUpdateStatusText('检查更新失败，请稍后重试');
        } finally {
            setCheckingUpdate(false);
        }
    };
    const [vaultForm] = Form.useForm();
    const user = getUser() || {};

    const watchedPassword = Form.useWatch('password', form) || '';
    const watchedAiEnabled = Form.useWatch('aiEnabled', form) || false;
    const passwordStrength = useMemo(() => computePasswordStrength(watchedPassword), [watchedPassword]);
    const hasCustomAvatar = avatarUrl && avatarUrl !== 'default-avatar.png';

    const loadAISettingsData = useCallback(() => {
        setLoadingModels(true);
        Promise.allSettled([getAIConfig(), getActiveAIModels()])
            .then(([cfgRes, modelsRes]) => {
                const modelsPayload = modelsRes.status === 'fulfilled' ? modelsRes.value : null;
                const modelList = Array.isArray(modelsPayload?.models) ? modelsPayload.models : [];
                const defaultModelId = modelsPayload?.defaultModelId || modelList[0]?.modelId || '';
                setActiveModels(modelList);
                setCachedActiveModels(modelList);

                if (cfgRes.status === 'fulfilled' && cfgRes.value) {
                    const cfg = cfgRes.value;
                    const activeIds = new Set(modelList.map(m => m.modelId));
                    const chosenId = (cfg.systemModel && (activeIds.size === 0 || activeIds.has(cfg.systemModel)))
                        ? cfg.systemModel
                        : defaultModelId;
                    const chosenItem = modelList.find(m => m.modelId === chosenId);
                    setCachedAIConfig({
                        ...cfg,
                        systemModel: chosenId,
                        systemModelName: chosenItem?.modelName || cfg.systemModelName || chosenId
                    });
                    form.setFieldsValue({
                        aiEnabled: Boolean(cfg.enabled),
                        aiBaseUrl: cfg.baseUrl || '',
                        aiApiKey: cfg.apiKey || '',
                        aiModel: cfg.model || '',
                        aiSystemModel: chosenId
                    });
                    setSystemModel(chosenId);
                } else if (defaultModelId) {
                    form.setFieldsValue({ aiSystemModel: defaultModelId });
                    setSystemModel(defaultModelId);
                }
            })
            .finally(() => {
                setLoadingModels(false);
            });
    }, [form]);

    useEffect(() => {
        if (!open) return;
        const handleModelsUpdated = () => loadAISettingsData();
        window.addEventListener('ai-models-updated', handleModelsUpdated);
        return () => {
            window.removeEventListener('ai-models-updated', handleModelsUpdated);
        };
    }, [open, loadAISettingsData]);

    useEffect(() => {
        if (open) {
            const currentUser = getUser() || {};
            const currentPrefs = getEditorPreferences();
            initialThemeRef.current = currentPrefs.themeMode || 'system';
            form.resetFields();
            form.setFieldsValue({
                username: currentUser.username || '',
                password: '',
                confirmPassword: '',
                defaultMode: currentPrefs.defaultMode || 'split',
                defaultSyncScroll: currentPrefs.defaultSyncScroll ?? true,
                fontFamily: currentPrefs.fontFamily || 'lxgw',
                fontSize: currentPrefs.fontSize || 'medium',
                themeMode: currentPrefs.themeMode || 'system',
                aiEnabled: false,
                aiBaseUrl: '',
                aiApiKey: '',
                aiModel: '',
                aiSystemModel: ''
            });
            setAvatarUrl(currentUser.avatar || '');
            setActiveTab('profile');
            setTestResult(null);
            setSystemModel('');
            loadAISettingsData();

            getVaultStatus().then(res => {
                if (res) {
                    setVaultStatus({
                        enabled: Boolean(res.enabled),
                        hint: res.hint || ''
                    });
                }
            }).catch(() => {});
            setIsChangingVaultPin(false);
            vaultForm.resetFields();
        }
    }, [open, form, vaultForm, loadAISettingsData]);

    // 修改私密安全密码（验证当前登录密码与原安全密码）
    const handleUpdateVaultPin = async () => {
        try {
            const vals = await vaultForm.validateFields();
            setVaultLoading(true);
            await updateVault({
                loginPassword: vals.loginPassword,
                oldPin: vals.oldPin,
                newPin: vals.newPin,
                hint: vals.hint || ''
            });
            message.success('私密安全密码已成功修改');
            cryptoVault.clearSessionKey();
            setVaultStatus({
                enabled: true,
                hint: vals.hint || ''
            });
            setIsChangingVaultPin(false);
            vaultForm.resetFields();
        } catch (err) {
            if (!err?.response && !err?.isAxiosError && err?.message && !err?.errorFields) {
                message.error(err.message);
            }
        } finally {
            setVaultLoading(false);
        }
    };

    const handleOk = async () => {
        try {
            setSubmitting(true);

            // 仅在当前处于对应面板或字段被编辑时进行针对性校验
            const fieldsToValidate = [];
            if (activeTab === 'profile' || form.isFieldTouched('username')) {
                fieldsToValidate.push('username');
            }

            const currentPwd = (form.getFieldValue('password') || '').trim();
            const isPasswordTouched = form.isFieldTouched('password') || form.isFieldTouched('confirmPassword');
            const shouldValidatePassword = (activeTab === 'security' && currentPwd) || (isPasswordTouched && currentPwd);

            if (shouldValidatePassword) {
                fieldsToValidate.push('password', 'confirmPassword');
            }

            if (fieldsToValidate.length > 0) {
                await form.validateFields(fieldsToValidate);
            }

            const values = form.getFieldsValue(true);

            // 保存偏好设置并分发事件
            const nextPrefs = {
                themeMode: values.themeMode || 'system',
                defaultMode: values.defaultMode,
                defaultSyncScroll: values.defaultSyncScroll,
                fontFamily: values.fontFamily,
                fontSize: values.fontSize
            };
            setEditorPreferences(nextPrefs);
            initialThemeRef.current = values.themeMode || 'system';
            themeManager.setThemeMode(values.themeMode || 'system', true);
            window.dispatchEvent(new CustomEvent('editor-preferences-changed', { detail: nextPrefs }));

            // 仅在资料或密码发生实质变更时请求后端
            const trimmedUsername = (values.username || '').trim();
            const isUsernameModified = trimmedUsername && trimmedUsername !== (user.username || '');
            const isAvatarModified = avatarUrl && avatarUrl !== (user.avatar || '');
            const isPasswordModified = Boolean(shouldValidatePassword && currentPwd);

            if (isUsernameModified || isAvatarModified || isPasswordModified) {
                const payload = {
                    username: trimmedUsername || user.username,
                    avatar: avatarUrl || 'default-avatar.png'
                };

                if (isPasswordModified) {
                    payload.password = currentPwd;
                }

                const result = await updateUserInfo(payload);
                if (result?.user) {
                    setUser(result.user);
                    window.dispatchEvent(new CustomEvent('user-info-changed', { detail: result.user }));
                }
            }

            // 保存 AI 模型配置
            const isAiTouched = activeTab === 'ai' || form.isFieldTouched('aiEnabled') || form.isFieldTouched('aiApiKey') || form.isFieldTouched('aiBaseUrl') || form.isFieldTouched('aiModel') || form.isFieldTouched('aiSystemModel');
            if (isAiTouched) {
                const selectedModelId = values.aiSystemModel || systemModel || '';
                const matchedModel = activeModels.find(item => item.modelId === selectedModelId);
                const aiPayload = {
                    enabled: Boolean(values.aiEnabled),
                    baseUrl: (values.aiBaseUrl || '').trim(),
                    apiKey: (values.aiApiKey || '').trim(),
                    model: (values.aiModel || '').trim(),
                    systemModel: selectedModelId
                };
                const savedAi = await updateAIConfig(aiPayload);
                const cachedPayload = {
                    ...aiPayload,
                    systemModel: savedAi?.systemModel || selectedModelId,
                    systemModelName: savedAi?.systemModelName || matchedModel?.modelName || ''
                };
                setCachedAIConfig(cachedPayload);
                window.dispatchEvent(new CustomEvent('ai-config-changed', { detail: cachedPayload }));
            }

            message.success('个人设置已成功更新');
            handleClose?.();
        } catch (error) {
            if (error?.errorFields?.length) {
                const firstError = error.errorFields[0];
                const fieldName = firstError.name?.[0];
                const errorMsg = firstError.errors?.[0] || '请完善表单必填项';
                message.warning(errorMsg);
                if (fieldName === 'username') {
                    setActiveTab('profile');
                } else if (fieldName === 'password' || fieldName === 'confirmPassword') {
                    setActiveTab('security');
                }
                return;
            }
            message.error(error?.message || '保存设置失败，请稍后重试');
            console.error('Settings submit failed:', error);
        } finally {
            setSubmitting(false);
        }
    };

    const handleSelectSystemModel = modelId => {
        setSystemModel(modelId);
        form.setFieldsValue({ aiSystemModel: modelId });
    };

    const applyAiPreset = presetKey => {
        if (presetKey === 'deepseek') {
            form.setFieldsValue({
                aiBaseUrl: 'https://api.deepseek.com/v1',
                aiModel: 'deepseek-chat'
            });
        } else if (presetKey === 'qwen') {
            form.setFieldsValue({
                aiBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
                aiModel: 'qwen-plus'
            });
        } else if (presetKey === 'openai') {
            form.setFieldsValue({
                aiBaseUrl: 'https://api.openai.com/v1',
                aiModel: 'gpt-4o-mini'
            });
        } else if (presetKey === 'ollama') {
            form.setFieldsValue({
                aiBaseUrl: 'http://localhost:11434/v1',
                aiModel: 'llama3'
            });
        }
    };

    const handleTestAI = async () => {
        const baseUrl = form.getFieldValue('aiBaseUrl');
        const apiKey = form.getFieldValue('aiApiKey');
        const model = form.getFieldValue('aiModel');

        try {
            setTestingAI(true);
            setTestResult(null);
            const res = await testAIConnection({ baseUrl, apiKey, model });
            setTestResult({ ok: true, message: `连通成功！延迟 ${res?.latencyMs || 0}ms` });
            message.success(`模型连通性测试通过！延迟 ${res?.latencyMs || 0}ms`);
        } catch (err) {
            setTestResult({ ok: false, message: err.message || '连接失败' });
            message.error(`模型连接测试失败: ${err.message || '网络异常'}`);
        } finally {
            setTestingAI(false);
        }
    };

    const handleCancel = () => {
        if (submitting) {
            return;
        }
        if (themeManager.getThemeMode() !== initialThemeRef.current) {
            themeManager.setThemeMode(initialThemeRef.current, false);
        }
        handleClose?.();
    };

    const uploadProps = {
        name: 'avatar',
        showUploadList: false,
        beforeUpload: file => {
            const isJpgOrPng = file.type === 'image/jpeg' || file.type === 'image/png';
            if (!isJpgOrPng) {
                message.error('只支持上传 JPG 或 PNG 格式图片');
                return false;
            }
            const isLt2M = file.size / 1024 / 1024 < 2;
            if (!isLt2M) {
                message.error('头像大小不能超过 2MB');
                return false;
            }
            const reader = new FileReader();
            reader.addEventListener('load', () => setAvatarUrl(reader.result));
            reader.readAsDataURL(file);
            return false;
        }
    };

    const navTabs = [
        {
            key: 'profile',
            label: '个人资料',
            icon: <UserOutlined />,
            desc: '基础信息与头像档案'
        },
        {
            key: 'security',
            label: '账号安全',
            icon: <LockOutlined />,
            desc: '登录密码与安全校验'
        },
        {
            key: 'preferences',
            label: '偏好设置',
            icon: <SettingOutlined />,
            desc: '编辑器视图与交互习惯'
        },
        {
            key: 'mirror',
            label: '目录镜像',
            icon: <FolderOpenOutlined />,
            desc: '本地文件夹单向只读备份'
        },
        {
            key: 'ai',
            label: 'AI 创作助手',
            icon: <RobotOutlined />,
            desc: '大模型与驱动引擎'
        },
        {
            key: 'about',
            label: '关于系统',
            icon: <InfoCircleOutlined />,
            desc: '版本信息与静默更新'
        }
    ];

    return (
        <Modal
            title={(
                <div className="settings-header">
                    <div className="header-left">
                        <span className="header-title">个人设置</span>
                        <span className="header-subtitle">管理个人档案、密码安全与编辑器习惯</span>
                    </div>
                    <div className="header-badge">
                        <Tag color="blue" className="account-tag">
                            {user.role === 'admin' ? '管理员' : '个人版账户'}
                        </Tag>
                    </div>
                </div>
            )}
            open={open}
            onCancel={handleCancel}
            centered
            className="modern-settings-modal"
            destroyOnClose
            width={780}
            footer={(
                <div className="settings-footer">
                    <span className="footer-tip">修改后将实时同步至当前工作区</span>
                    <div className="footer-actions">
                        <Button disabled={submitting} onClick={handleCancel}>
                            取消
                        </Button>
                        <Button type="primary" loading={submitting} onClick={handleOk}>
                            保存更改
                        </Button>
                    </div>
                </div>
            )}
        >
            <div className="settings-layout">
                {/* 左侧分类导航 */}
                <div className="settings-sidebar">
                    {navTabs.map(tab => {
                        const isActive = activeTab === tab.key;
                        return (
                            <div
                                key={tab.key}
                                className={`settings-tab-btn ${isActive ? 'is-active' : ''}`}
                                onClick={() => setActiveTab(tab.key)}
                            >
                                <span className="tab-icon">{tab.icon}</span>
                                <div className="tab-text">
                                    <span className="tab-label">{tab.label}</span>
                                    <span className="tab-desc">{tab.desc}</span>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* 右侧表单配置区 */}
                <div className="settings-content">
                    <Form
                        form={form}
                        layout="vertical"
                        requiredMark={false}
                        className="settings-form"
                        autoComplete="off"
                    >
                        {/* 个人资料面板 */}
                        <div className={`tab-panel ${activeTab === 'profile' ? 'is-visible' : 'is-hidden'}`}>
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
                                            onClick={() => setAvatarUrl('default-avatar.png')}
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

                        {/* 账号安全面板 */}
                        <div className={`tab-panel ${activeTab === 'security' ? 'is-visible' : 'is-hidden'}`}>
                            <div className="security-notice-card">
                                <SafetyCertificateOutlined className="notice-icon" />
                                <div className="notice-body">
                                    <div className="notice-title">账号防护提示</div>
                                    <div className="notice-text">定期更换包含字母与数字的复杂密码，能有效保障笔记数据安全。若不修改密码，留空下方输入框即可。</div>
                                </div>
                            </div>

                            <div className="panel-section-title" style={{ marginTop: 20 }}>修改登录密码</div>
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
                                                    {/* 私密保险箱安全管理 */}
                            <div className="panel-section-title" style={{ marginTop: 24, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <LockOutlined style={{ color: '#D97706' }} />
                                    <span>私密保险箱安全管理</span>
                                </span>
                                {vaultStatus.enabled ? (
                                    <Tag color="warning" style={{ margin: 0 }}>已启用端到端加密</Tag>
                                ) : (
                                    <Tag color="default" style={{ margin: 0 }}>未配置</Tag>
                                )}
                            </div>

                            <div style={{ padding: '14px 16px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', marginTop: 10 }}>
                                <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.6 }}>
                                    <div>用于对笔记本、文件夹和单篇笔记进行零知识端到端加密保护。</div>
                                    {vaultStatus.enabled && vaultStatus.hint && (
                                        <div style={{ marginTop: 6, color: '#64748b' }}>
                                            当前密码提示词：<span style={{ color: '#0f172a', fontWeight: 500 }}>{vaultStatus.hint}</span>
                                        </div>
                                    )}
                                </div>

                                {!isChangingVaultPin ? (
                                    <div style={{ marginTop: 12 }}>
                                        <Button
                                            type="default"
                                            size="middle"
                                            onClick={() => setIsChangingVaultPin(true)}
                                        >
                                            {vaultStatus.enabled ? '修改私密安全密码' : '初始化安全密码'}
                                        </Button>
                                    </div>
                                ) : (
                                    <div style={{ marginTop: 16, borderTop: '1px dashed #CBD5E1', paddingTop: 14 }}>
                                        <Form form={vaultForm} layout="vertical">
                                            <Form.Item
                                                name="loginPassword"
                                                label="当前账号登录密码"
                                                extra="需验证您的登录密码以确保本人操作"
                                                rules={[{ required: true, message: '请输入当前账号登录密码' }]}
                                            >
                                                <Input.Password placeholder="请输入当前登录密码" />
                                            </Form.Item>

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

                                            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                                                <Button type="primary" loading={vaultLoading} onClick={handleUpdateVaultPin}>
                                                    保存新安全密码
                                                </Button>
                                                <Button onClick={() => { setIsChangingVaultPin(false); vaultForm.resetFields(); }}>
                                                    取消
                                                </Button>
                                            </div>
                                        </Form>
                                    </div>
                                )}
                            </div>
                        </div>

{/* 偏好设置面板 */}
                        <div className={`tab-panel ${activeTab === 'preferences' ? 'is-visible' : 'is-hidden'}`}>
                            <div className="panel-section-title">应用外观与色彩</div>
                            <Form.Item name="themeMode" label="色彩主题">
                                <Radio.Group className="preference-mode-group" onChange={handleThemeModeChange}>
                                    <Radio.Button value="system" className="mode-option">
                                        <DesktopOutlined /> 跟随系统
                                    </Radio.Button>
                                    <Radio.Button value="light" className="mode-option">
                                        <SunOutlined /> 纯净浅色
                                    </Radio.Button>
                                    <Radio.Button value="dark" className="mode-option">
                                        <MoonOutlined /> 墨炭深色
                                    </Radio.Button>
                                </Radio.Group>
                            </Form.Item>

                            <div className="panel-divider" />

                            <div className="panel-section-title">Markdown 编辑器视图习惯</div>
                            <Form.Item name="defaultMode" label="默认编辑模式">
                                <Radio.Group className="preference-mode-group">
                                    <Radio.Button value="split" className="mode-option">
                                        <AppstoreOutlined /> 双栏分屏对照
                                    </Radio.Button>
                                    <Radio.Button value="edit" className="mode-option">
                                        <UserOutlined /> 纯编辑录入
                                    </Radio.Button>
                                    <Radio.Button value="preview" className="mode-option">
                                        <EyeInvisibleOutlined /> 纯预览阅读
                                    </Radio.Button>
                                </Radio.Group>
                            </Form.Item>

                            <div className="panel-divider" />

                            <div className="panel-section-title">滚动与同步</div>
                            <div className="switch-setting-row">
                                <div className="switch-setting-info">
                                    <div className="setting-title">
                                        <SyncOutlined style={{ color: '#2563eb', marginRight: 6 }} />
                                        默认开启双向同步滚动
                                    </div>
                                    <div className="setting-desc">双栏分屏状态下，编辑区与预览区滚动条自动保持同屏比例对照。</div>
                                </div>
                                <Form.Item name="defaultSyncScroll" valuePropName="checked" noStyle>
                                    <Switch />
                                </Form.Item>
                            </div>

                            <div className="panel-divider" />

                            <div className="panel-section-title">排版与正文字体</div>
                            <Form.Item
                                name="fontFamily"
                                label="默认阅读字体"
                                extra="推荐【霞鹜文楷】，接近有道云笔记/微信读书温润墨水质感，久读不累"
                            >
                                <Radio.Group className="preference-font-group">
                                    <Radio.Button value="lxgw" className="font-option font-lxgw-preview">
                                        霞鹜文楷 (推荐)
                                    </Radio.Button>
                                    <Radio.Button value="sans" className="font-option font-sans-preview">
                                        思源黑体
                                    </Radio.Button>
                                    <Radio.Button value="system" className="font-option font-system-preview">
                                        系统默认
                                    </Radio.Button>
                                </Radio.Group>
                            </Form.Item>

                            <Form.Item name="fontSize" label="默认正文字号">
                                <Radio.Group className="preference-size-group">
                                    <Radio.Button value="small">小 (14px)</Radio.Button>
                                    <Radio.Button value="medium">标准 (16px / 默认)</Radio.Button>
                                    <Radio.Button value="large">大 (18px)</Radio.Button>
                                </Radio.Group>
                            </Form.Item>
                        
                            {/* 私密偏好状态指示 */}
                            <div className="panel-section-title" style={{ marginTop: 24 }}>私密保护偏好</div>
                            <div style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <div style={{ fontSize: 13, color: '#475569', display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <LockOutlined style={{ color: '#d97706' }} />
                                    <span>私密保险箱已就绪（支持笔记本、文件夹及笔记单独加密）。安全密码修改请前往「账号安全」。</span>
                                </div>
                                <Button type="link" size="small" onClick={() => setActiveTab('security')}>
                                    前往设置
                                </Button>
                            </div>
                        </div>

{/* AI 创作助手面板 */}
                        <div className={`tab-panel ${activeTab === 'ai' ? 'is-visible' : 'is-hidden'}`}>
                            <div className="ai-system-card">
                                <div className="ai-system-header">
                                    <ThunderboltOutlined className="ai-card-icon" />
                                    <div className="ai-card-titles">
                                        <div className="ai-card-main-title">系统内置 AI 创作引擎</div>
                                        <div className="ai-card-sub-title">默认免配置开箱即用，已集成主流写作与推理大模型。划词创作、续写润色时默认生效所选模型：</div>
                                    </div>
                                </div>

                                <Form.Item name="aiSystemModel" hidden>
                                    <Input />
                                </Form.Item>

                                {loadingModels ? (
                                    <div style={{ padding: '24px 0', textAlign: 'center' }}>
                                        <Spin size="small" />
                                    </div>
                                ) : activeModels.length === 0 ? (
                                    <Empty
                                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                                        description="当前暂无已启用的系统模型，请联系管理员同步并启用模型"
                                    />
                                ) : (
                                    <>
                                        <div className="ai-models-grid">
                                            {activeModels.slice(0, 4).map(item => {
                                                const isSelected = systemModel === item.modelId;
                                                return (
                                                    <div
                                                        key={item.modelId}
                                                        className={`model-card-item ${isSelected ? 'is-selected' : ''}`}
                                                        onClick={() => handleSelectSystemModel(item.modelId)}
                                                    >
                                                        <div className="model-card-header">
                                                            <div className="model-title-wrap">
                                                                <span className="model-vector-icon">{getModelVectorIcon(item)}</span>
                                                                <span className="model-name" title={item.modelName}>
                                                                    {item.modelName}
                                                                </span>
                                                            </div>
                                                            <span
                                                                className={`model-tag ${item.isDefault ? 'tag-amber' : 'tag-blue'}`}
                                                                title={item.isDefault ? '系统默认' : item.providerName}
                                                            >
                                                                {item.isDefault ? '系统默认' : item.providerName}
                                                            </span>
                                                        </div>
                                                        <div className="model-card-footer">
                                                            <div className="model-desc" title={item.description || item.modelId}>
                                                                {item.description || item.modelId}
                                                            </div>
                                                            <AIModelCapabilityBadges
                                                                compact
                                                                supportsVision={item.supportsVision}
                                                                supportsReasoning={item.supportsReasoning}
                                                            />
                                                        </div>
                                                        {isSelected && (
                                                            <CheckCircleFilled className="model-checked-badge" />
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {activeModels.length > 4 && (
                                            <div className="more-models-row">
                                                <span className="more-models-label">全部启用模型 ({activeModels.length})：</span>
                                                <Select
                                                    value={systemModel || undefined}
                                                    onChange={handleSelectSystemModel}
                                                    style={{ flex: 1, minWidth: 0 }}
                                                    optionLabelProp="label"
                                                    popupMatchSelectWidth={false}
                                                    dropdownStyle={{ minWidth: 360 }}
                                                    options={activeModels.map(m => ({
                                                        value: m.modelId,
                                                        label: (
                                                            <span className="selected-model-label">
                                                                {getModelVectorIcon(m)}
                                                                <span className="selected-model-name">{m.modelName}</span>
                                                            </span>
                                                        ),
                                                        renderItem: (
                                                            <div className="select-model-dropdown-item">
                                                                <span className="item-left">
                                                                    {getModelVectorIcon(m)}
                                                                    <span className="item-name">{m.modelName}</span>
                                                                    <AIModelCapabilityBadges
                                                                        compact
                                                                        supportsVision={m.supportsVision}
                                                                        supportsReasoning={m.supportsReasoning}
                                                                    />
                                                                </span>
                                                                <span className="item-id" title={m.modelId}>
                                                                    {m.modelId}
                                                                </span>
                                                            </div>
                                                        )
                                                    }))}
                                                    optionRender={option => option.data.renderItem}
                                                />
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>

                            <div className="panel-divider" />

                            <div className="panel-section-title">大模型运行模式</div>
                            <div className="switch-setting-row">
                                <div className="switch-setting-info">
                                    <div className="setting-title">
                                        <ApiOutlined style={{ color: '#1890ff', marginRight: 6 }} />
                                        启用个人专属自定义大模型
                                    </div>
                                    <div className="setting-desc">
                                        开启后将优先使用您自备的 API Key 和端点；若关闭，则自动安全回退至系统内置引擎。
                                    </div>
                                </div>
                                <Form.Item name="aiEnabled" valuePropName="checked" noStyle>
                                    <Switch />
                                </Form.Item>
                            </div>

                            {watchedAiEnabled && (
                                <div className="custom-ai-config-area" style={{ marginTop: 20 }}>
                                    <div className="panel-section-title">服务商快捷预设</div>
                                    <div className="preset-buttons-row" style={{ marginBottom: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                        <Button size="small" onClick={() => applyAiPreset('deepseek')}>DeepSeek (推荐)</Button>
                                        <Button size="small" onClick={() => applyAiPreset('qwen')}>阿里通义千问</Button>
                                        <Button size="small" onClick={() => applyAiPreset('openai')}>OpenAI</Button>
                                        <Button size="small" onClick={() => applyAiPreset('ollama')}>本地 Ollama</Button>
                                    </div>

                                    <Form.Item
                                        name="aiBaseUrl"
                                        label="API 接口端点 (Base URL)"
                                        extra="遵循 OpenAI 格式标准端点，如 https://api.deepseek.com/v1"
                                        rules={[{ required: watchedAiEnabled, message: '请输入 Base URL' }]}
                                    >
                                        <Input placeholder="https://api.deepseek.com/v1" />
                                    </Form.Item>

                                    <Form.Item
                                        name="aiApiKey"
                                        label="个人 API Key"
                                        extra="您的 API Key 仅保存在个人加密配置中，绝不对外公开"
                                        rules={[{ required: watchedAiEnabled, message: '请输入 API Key' }]}
                                    >
                                        <Input.Password
                                            placeholder="sk-..."
                                            iconRender={visible => (visible ? <EyeTwoTone /> : <EyeInvisibleOutlined />)}
                                        />
                                    </Form.Item>

                                    <Form.Item
                                        name="aiModel"
                                        label="模型名称 (Model)"
                                        extra="例如: deepseek-chat, qwen-plus, gpt-4o-mini, llama3"
                                        rules={[{ required: watchedAiEnabled, message: '请输入模型名称' }]}
                                    >
                                        <Input placeholder="deepseek-chat" />
                                    </Form.Item>

                                    <div className="test-connection-row" style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
                                        <Button
                                            icon={<ApiOutlined />}
                                            loading={testingAI}
                                            onClick={handleTestAI}
                                        >
                                            测试模型连通性
                                        </Button>
                                        {testResult && (
                                            <Tag
                                                color={testResult.ok ? 'success' : 'error'}
                                                icon={testResult.ok ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
                                            >
                                                {testResult.message}
                                            </Tag>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* 本地目录镜像面板 */}
                        <div className={`tab-panel ${activeTab === 'mirror' ? 'is-visible' : 'is-hidden'}`}>
                            <MirrorSettingsPanel active={open && activeTab === 'mirror'} />
                        </div>

                        {/* 关于与系统面板 */}
                        <div className={`tab-panel ${activeTab === 'about' ? 'is-visible' : 'is-hidden'}`}>
                            <div className="about-system-card">
                                <div className="about-app-header">
                                    <div className="about-brand-logo">
                                        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                                            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                                        </svg>
                                    </div>
                                    <div className="about-brand-details">
                                        <h4 className="app-name">云笔记 Cloud Notes</h4>
                                        <div className="app-version-line">
                                            <span className="version-tag">v{displayVersion}</span>
                                            {isElectronEnv && (
                                                <span className="build-tag">Build #{displayBuild}</span>
                                            )}
                                            <span className={`build-channel ${appInfo?.distribution === 'portable' ? 'is-portable' : ''}`}>
                                                {channelLabel}
                                            </span>
                                        </div>
                                    </div>
                                    <Button
                                        type="text"
                                        size="small"
                                        icon={<CopyOutlined />}
                                        onClick={handleCopyDiagnostics}
                                        className="copy-diagnostics-btn"
                                    >
                                        复制摘要
                                    </Button>
                                </div>

                                <div className="about-info-rows">
                                    <div className="about-info-row">
                                        <span className="info-label">客户端形态</span>
                                        <span className="info-value">
                                            {isElectronEnv
                                                ? `Electron v${window.electronAPI.versions?.electron || '33.4'} (Chromium v${window.electronAPI.versions?.chrome || '130'})`
                                                : 'Web 浏览器现代端'}
                                        </span>
                                    </div>
                                    <div className="about-info-row">
                                        <span className="info-label">运行架构</span>
                                        <span className="info-value">
                                            {window.electronAPI?.platform === 'win32'
                                                ? 'Windows x64'
                                                : (window.electronAPI?.platform || navigator.platform || 'Unknown')}
                                        </span>
                                    </div>
                                    <div className="about-info-row">
                                        <span className="info-label">{isElectronEnv ? '本地存储隔离' : '服务连接模式'}</span>
                                        <span className="info-value">
                                            {isElectronEnv
                                                ? (appInfo?.distribution === 'portable'
                                                    ? 'Portable 便携模式 (./data)'
                                                    : 'NSIS 安装模式 (%APPDATA%)')
                                                : window.location.origin}
                                        </span>
                                    </div>
                                    <div className="about-info-row">
                                        <span className="info-label">数据同步通道</span>
                                        <span className="info-value">端对端 AES-GCM + 离线静默队列</span>
                                    </div>
                                </div>

                                <div className="about-update-action-card">
                                    <div className="update-status-section">
                                        <div className="update-status-label">自动静默更新</div>
                                        <div className="update-status-desc">
                                            {isElectronEnv
                                                ? (updateStatusText || '启动 5 秒后静默检测新版本，有可用更新时在沉浸式顶栏展示非阻断提示。')
                                                : '当前运行于 Web 浏览器，在线刷新即可获取最新网页版；桌面更新仅在客户端内生效。'}
                                        </div>
                                    </div>
                                    {isElectronEnv ? (
                                        <Button
                                            type="primary"
                                            loading={checkingUpdate}
                                            onClick={handleCheckUpdate}
                                            className="check-update-btn"
                                        >
                                            {checkingUpdate ? '正在检测...' : '检查新版本'}
                                        </Button>
                                    ) : (
                                        <Button disabled className="check-update-btn is-web-disabled">
                                            仅桌面端可用
                                        </Button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </Form>
                </div>
            </div>
        </Modal>
    );
};

export default SettingsModal;
