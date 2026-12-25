import React from 'react';
import { Form, Input, Switch, Button, Tag } from 'antd';
import {
    ThunderboltOutlined,
    ApiOutlined,
    EyeInvisibleOutlined,
    EyeTwoTone,
    CheckCircleOutlined,
    CloseCircleOutlined
} from '@ant-design/icons';
import AIModelQuickGrid from '../AIModelQuickGrid';

const AI_PRESETS = [
    { key: 'deepseek', label: 'DeepSeek (推荐)' },
    { key: 'qwen', label: '阿里通义千问' },
    { key: 'openai', label: 'OpenAI' },
    { key: 'ollama', label: '本地 Ollama' }
];

const AISettingsTab = ({
    active,
    activeModels,
    loadingModels,
    systemModel,
    watchedAiEnabled,
    testingAI,
    testResult,
    onSelectSystemModel,
    onApplyPreset,
    onTestAI
}) => (
    <div className={`tab-panel ${active ? 'is-visible' : 'is-hidden'}`}>
        <div className="ai-system-card">
            <div className="ai-system-header">
                <ThunderboltOutlined className="ai-card-icon" />
                <div className="ai-card-titles">
                    <div className="ai-card-main-title">系统内置 AI 创作引擎</div>
                    <div className="ai-card-sub-title">默认免配置即用，划词创作与续写润色将优先使用所选模型：</div>
                </div>
            </div>

            <Form.Item name="aiSystemModel" hidden>
                <Input />
            </Form.Item>

            <AIModelQuickGrid
                activeModels={activeModels}
                loading={loadingModels}
                selectedModelId={systemModel}
                onSelectModel={onSelectSystemModel}
            />
        </div>

        <div className="panel-divider" />

        <div className="panel-section-title">大模型运行模式</div>
        <div className="switch-setting-row">
            <div className="switch-setting-info">
                <div className="setting-title">
                    <ApiOutlined className="setting-accent-icon" />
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
            <div className="custom-ai-config-area">
                <div className="panel-section-title">服务商快捷预设</div>
                <div className="preset-buttons-row">
                    {AI_PRESETS.map(preset => (
                        <Button key={preset.key} size="small" onClick={() => onApplyPreset(preset.key)}>
                            {preset.label}
                        </Button>
                    ))}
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

                <div className="test-connection-row">
                    <Button icon={<ApiOutlined />} loading={testingAI} onClick={onTestAI}>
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
);

export default AISettingsTab;
