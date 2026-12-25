import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Modal, Form, message, Button, Tag } from 'antd';
import {
    UserOutlined,
    LockOutlined,
    SettingOutlined,
    SlidersOutlined,
    InfoCircleOutlined,
    FolderOpenOutlined
} from '@ant-design/icons';
import { updateUserInfo } from '@/api/user';
import { getAIConfig, getActiveAIModels, updateAIConfig, testAIConnection } from '@/api/ai';
import { getUser, setUser } from '@/utils/auth';
import { dismissActiveTooltips } from '@/utils/uiOverlayHelper';
import { copyTextToClipboard } from '@/utils/formatters';
import {
    getEditorPreferences,
    setEditorPreferences,
    setCachedAIConfig,
    setCachedActiveModels
} from '@/utils/preferences';
import { getVaultStatus, setupVault, updateVault } from '@/api/vault';
import cryptoVault from '@/utils/cryptoVault';
import themeManager from '@/utils/themeManager';
import MirrorSettingsPanel from './MirrorSettingsPanel';
import ProfileTab from './tabs/ProfileTab';
import SecurityTab from './tabs/SecurityTab';
import PreferencesTab from './tabs/PreferencesTab';
import AISettingsTab from './tabs/AISettingsTab';
import AboutSystemTab from './tabs/AboutSystemTab';
import './index.less';

const AI_PRESET_MAP = {
    deepseek: { aiBaseUrl: 'https://api.deepseek.com/v1', aiModel: 'deepseek-chat' },
    qwen: { aiBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', aiModel: 'qwen-plus' },
    openai: { aiBaseUrl: 'https://api.openai.com/v1', aiModel: 'gpt-4o-mini' },
    ollama: { aiBaseUrl: 'http://localhost:11434/v1', aiModel: 'llama3' }
};

const NAV_TABS = [
    { key: 'profile', label: '个人资料', icon: <UserOutlined />, desc: '个人档案与头像' },
    { key: 'security', label: '账号安全', icon: <LockOutlined />, desc: '密码与安全校验' },
    { key: 'preferences', label: '偏好设置', icon: <SettingOutlined />, desc: '视图与交互偏好' },
    { key: 'mirror', label: '目录镜像', icon: <FolderOpenOutlined />, desc: '本地目录只读备份' },
    { key: 'ai', label: 'AI 创作助手', icon: <SlidersOutlined />, desc: '模型与接口配置' },
    { key: 'about', label: '关于系统', icon: <InfoCircleOutlined />, desc: '版本与更新状态' }
];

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
    const [vaultForm] = Form.useForm();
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
    const [checkingUpdate, setCheckingUpdate] = useState(false);
    const [updateStatusText, setUpdateStatusText] = useState('');
    const [appInfo, setAppInfo] = useState(null);
    const initialThemeRef = useRef('system');

    const isElectronEnv = Boolean(window.electronAPI?.isElectron);
    const user = getUser() || {};

    const watchedPassword = Form.useWatch('password', form) || '';
    const watchedAiEnabled = Form.useWatch('aiEnabled', form) || false;
    const passwordStrength = useMemo(() => computePasswordStrength(watchedPassword), [watchedPassword]);
    const hasCustomAvatar = Boolean(avatarUrl && avatarUrl !== 'default-avatar.png');

    useEffect(() => {
        if (!open || !window.electronAPI?.appInfo?.get) return;
        window.electronAPI.appInfo.get().then(info => {
            if (info) setAppInfo(info);
        }).catch(() => {});
    }, [open]);

    const displayVersion = appInfo?.version || process.env.REACT_APP_VERSION || '';
    const displayBuild = appInfo?.buildNumber
        || (process.env.REACT_APP_BUILD_NUMBER ? Number(process.env.REACT_APP_BUILD_NUMBER) : null);
    const channelLabel = isElectronEnv
        ? (appInfo?.distribution === 'portable' ? 'Portable 便携版' : 'NSIS 安装版')
        : (process.env.NODE_ENV === 'production' ? 'Web 生产端' : 'Web 开发端');

    const handleThemeModeChange = e => {
        themeManager.setThemeMode(e.target.value, false);
    };

    const handleCopyDiagnostics = async () => {
        const runtimeLabel = isElectronEnv
            ? `Electron v${window.electronAPI?.versions?.electron || ''} (Chromium v${window.electronAPI?.versions?.chrome || ''})`
            : 'Web Browser';
        const archLabel = window.electronAPI?.platform === 'win32'
            ? 'Windows x64'
            : (window.electronAPI?.platform || navigator.platform || 'Unknown');
        const versionPart = displayVersion ? `v${displayVersion}` : 'Unknown';
        const buildPart = displayBuild ? ` (Build #${displayBuild})` : '';
        const summary = `Cloud Notes ${versionPart}${buildPart} | ${channelLabel} | ${runtimeLabel} | ${archLabel}`;
        const copied = await copyTextToClipboard(summary);
        if (copied) {
            message.success('系统环境摘要已复制');
        } else {
            message.info(summary);
        }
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
                const verLabel = res?.currentVersion || displayVersion;
                setUpdateStatusText(verLabel ? `当前已是最新版本 (v${verLabel})` : '当前已是最新版本');
            }
        } catch {
            setUpdateStatusText('检查更新失败，请稍后重试');
        } finally {
            setCheckingUpdate(false);
        }
    };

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
        return () => window.removeEventListener('ai-models-updated', handleModelsUpdated);
    }, [open, loadAISettingsData]);

    useEffect(() => {
        if (!open) return;
        dismissActiveTooltips();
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
                setVaultStatus({ enabled: Boolean(res.enabled), hint: res.hint || '' });
            }
        }).catch(() => {});
        setIsChangingVaultPin(false);
        vaultForm.resetFields();
    }, [open, form, vaultForm, loadAISettingsData]);

    // 首次启用走 setupVault，已启用走 DEK/KEK 重包装以保留历史密文可读性
    const handleUpdateVaultPin = async () => {
        try {
            const vals = await vaultForm.validateFields();
            setVaultLoading(true);
            const currentVault = await getVaultStatus();

            if (!currentVault?.enabled) {
                const fresh = await cryptoVault.createFreshVaultEnvelope(vals.newPin);
                await setupVault({
                    pin: vals.newPin,
                    hint: vals.hint || '',
                    salt: fresh.salt,
                    wrappedKey: fresh.wrappedKey
                });
                cryptoVault.setSessionKey(fresh.sessionKey, fresh.salt, fresh.wrappedKey);
                message.success('私密安全箱已初始化启用');
            } else {
                if (!currentVault.salt) {
                    throw new Error('未能读取当前安全箱盐值，请重试');
                }
                const rotated = await cryptoVault.rotateVaultEnvelope(
                    vals.oldPin,
                    currentVault.salt,
                    currentVault.wrappedKey || null,
                    vals.newPin
                );
                await updateVault({
                    loginPassword: vals.loginPassword,
                    oldPin: vals.oldPin,
                    newPin: vals.newPin,
                    hint: vals.hint || '',
                    salt: rotated.salt,
                    wrappedKey: rotated.wrappedKey
                });
                cryptoVault.clearSessionKey();
                message.success('私密安全密码已成功修改');
            }

            setVaultStatus({ enabled: true, hint: vals.hint || '' });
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

            const aiEnabledNow = Boolean(form.getFieldValue('aiEnabled'));
            if (aiEnabledNow && (
                activeTab === 'ai'
                || form.isFieldTouched('aiEnabled')
                || form.isFieldTouched('aiBaseUrl')
                || form.isFieldTouched('aiApiKey')
                || form.isFieldTouched('aiModel')
            )) {
                fieldsToValidate.push('aiBaseUrl', 'aiApiKey', 'aiModel');
            }

            if (fieldsToValidate.length > 0) {
                await form.validateFields(fieldsToValidate);
            }

            const values = form.getFieldsValue(true);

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

            const trimmedUsername = (values.username || '').trim();
            const isUsernameModified = trimmedUsername && trimmedUsername !== (user.username || '');
            const isAvatarModified = avatarUrl && avatarUrl !== (user.avatar || '');
            const isPasswordModified = Boolean(shouldValidatePassword && currentPwd);

            if (isUsernameModified || isAvatarModified || isPasswordModified) {
                const payload = {
                    username: trimmedUsername || user.username,
                    avatar: avatarUrl || 'default-avatar.png'
                };
                if (isPasswordModified) payload.password = currentPwd;

                const result = await updateUserInfo(payload);
                if (result?.user) {
                    setUser(result.user);
                    window.dispatchEvent(new CustomEvent('user-info-changed', { detail: result.user }));
                }
            }

            const isAiTouched = activeTab === 'ai'
                || form.isFieldTouched('aiEnabled')
                || form.isFieldTouched('aiApiKey')
                || form.isFieldTouched('aiBaseUrl')
                || form.isFieldTouched('aiModel')
                || form.isFieldTouched('aiSystemModel');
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
                message.warning(firstError.errors?.[0] || '请完善表单必填项');
                if (fieldName === 'username') setActiveTab('profile');
                else if (fieldName === 'password' || fieldName === 'confirmPassword') setActiveTab('security');
                else if (fieldName && String(fieldName).startsWith('ai')) setActiveTab('ai');
                return;
            }
            message.error(error?.message || '保存设置失败，请稍后重试');
        } finally {
            setSubmitting(false);
        }
    };

    const handleSelectSystemModel = modelId => {
        setSystemModel(modelId);
        form.setFieldsValue({ aiSystemModel: modelId });
    };

    const handleApplyAiPreset = presetKey => {
        const preset = AI_PRESET_MAP[presetKey];
        if (preset) form.setFieldsValue(preset);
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
        if (submitting) return;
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
            if (file.size / 1024 / 1024 >= 2) {
                message.error('头像大小不能超过 2MB');
                return false;
            }
            const reader = new FileReader();
            reader.addEventListener('load', () => setAvatarUrl(reader.result));
            reader.readAsDataURL(file);
            return false;
        }
    };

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
            width={840}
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
                <div className="settings-sidebar">
                    {NAV_TABS.map(tab => (
                        <div
                            key={tab.key}
                            className={`settings-tab-btn ${activeTab === tab.key ? 'is-active' : ''}`}
                            onClick={() => setActiveTab(tab.key)}
                        >
                            <span className="tab-icon">{tab.icon}</span>
                            <div className="tab-text">
                                <span className="tab-label">{tab.label}</span>
                                <span className="tab-desc">{tab.desc}</span>
                            </div>
                        </div>
                    ))}
                </div>

                <div className="settings-content">
                    <Form
                        form={form}
                        layout="vertical"
                        requiredMark={false}
                        className="settings-form"
                        autoComplete="off"
                    >
                        <ProfileTab
                            active={activeTab === 'profile'}
                            user={user}
                            avatarUrl={avatarUrl}
                            hasCustomAvatar={hasCustomAvatar}
                            uploadProps={uploadProps}
                            onResetAvatar={() => setAvatarUrl('default-avatar.png')}
                        />

                        <SecurityTab
                            active={activeTab === 'security'}
                            watchedPassword={watchedPassword}
                            passwordStrength={passwordStrength}
                            vaultStatus={vaultStatus}
                            vaultLoading={vaultLoading}
                            isChangingVaultPin={isChangingVaultPin}
                            vaultForm={vaultForm}
                            onStartChangeVaultPin={() => setIsChangingVaultPin(true)}
                            onCancelChangeVaultPin={() => {
                                setIsChangingVaultPin(false);
                                vaultForm.resetFields();
                            }}
                            onUpdateVaultPin={handleUpdateVaultPin}
                        />

                        <PreferencesTab
                            active={activeTab === 'preferences'}
                            onThemeModeChange={handleThemeModeChange}
                            onNavigateSecurity={() => setActiveTab('security')}
                        />

                        <AISettingsTab
                            active={activeTab === 'ai'}
                            activeModels={activeModels}
                            loadingModels={loadingModels}
                            systemModel={systemModel}
                            watchedAiEnabled={watchedAiEnabled}
                            testingAI={testingAI}
                            testResult={testResult}
                            onSelectSystemModel={handleSelectSystemModel}
                            onApplyPreset={handleApplyAiPreset}
                            onTestAI={handleTestAI}
                        />

                        <div className={`tab-panel ${activeTab === 'mirror' ? 'is-visible' : 'is-hidden'}`}>
                            <MirrorSettingsPanel active={open && activeTab === 'mirror'} />
                        </div>

                        <AboutSystemTab
                            active={activeTab === 'about'}
                            isElectronEnv={isElectronEnv}
                            appInfo={appInfo}
                            displayVersion={displayVersion}
                            displayBuild={displayBuild}
                            channelLabel={channelLabel}
                            checkingUpdate={checkingUpdate}
                            updateStatusText={updateStatusText}
                            onCopyDiagnostics={handleCopyDiagnostics}
                            onCheckUpdate={handleCheckUpdate}
                        />
                    </Form>
                </div>
            </div>
        </Modal>
    );
};

export default SettingsModal;
