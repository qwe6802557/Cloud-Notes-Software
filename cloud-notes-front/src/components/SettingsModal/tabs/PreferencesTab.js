import React from 'react';
import { Form, Radio, Switch, Button } from 'antd';
import {
    DesktopOutlined,
    SunOutlined,
    MoonOutlined,
    AppstoreOutlined,
    UserOutlined,
    EyeInvisibleOutlined,
    SyncOutlined,
    LockOutlined
} from '@ant-design/icons';

const PreferencesTab = ({ active, onThemeModeChange, onNavigateSecurity }) => (
    <div className={`tab-panel ${active ? 'is-visible' : 'is-hidden'}`}>
        <div className="panel-section-title">应用外观与色彩</div>
        <Form.Item name="themeMode" label="色彩主题">
            <Radio.Group className="preference-mode-group" onChange={onThemeModeChange}>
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
                    <SyncOutlined className="setting-accent-icon" />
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

        <div className="panel-section-title preferences-vault-title">私密保护偏好</div>
        <div className="vault-pref-banner">
            <div className="vault-pref-text">
                <LockOutlined className="vault-lock-icon" />
                <span>私密保险箱已就绪（支持笔记本、文件夹及笔记单独加密）。安全密码修改请前往「账号安全」。</span>
            </div>
            <Button type="link" size="small" onClick={onNavigateSecurity}>
                前往设置
            </Button>
        </div>
    </div>
);

export default PreferencesTab;
