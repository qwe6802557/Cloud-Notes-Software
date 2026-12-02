import React, { useEffect, useState } from 'react';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import { ConfigProvider, theme as antdTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { Router } from './router';
import { themeManager } from './utils/themeManager';
import { shouldUseHashRouter } from './utils/env';
import 'antd/dist/reset.css';

dayjs.locale('zh-cn');

// Web 端沿用 basename 子路径部署；Electron 与 file:// 协议统一切换 HashRouter
const routerBasename = process.env.REACT_APP_ROUTER_URL || '/';
const useHashRouter = shouldUseHashRouter();

function App() {
  const [resolvedTheme, setResolvedTheme] = useState(() => themeManager.init());

  useEffect(() => {
    const unsubscribe = themeManager.subscribe(themeInfo => {
      setResolvedTheme(themeInfo.resolvedTheme);
    });
    return () => unsubscribe();
  }, []);

  const isDark = resolvedTheme === 'dark';

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: isDark ? '#38bdf8' : '#0958d9',
          colorInfo: isDark ? '#38bdf8' : '#1890ff',
          colorSuccess: isDark ? '#34d399' : '#059669',
          colorWarning: isDark ? '#fbbf24' : '#d97706',
          colorError: isDark ? '#f87171' : '#dc2626',
          borderRadius: 8,
          borderRadiusSM: 6,
          borderRadiusLG: 12,
          fontFamily: "'Plus Jakarta Sans', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif",
          colorBgBase: isDark ? '#0b1120' : '#ffffff',
          colorBgContainer: isDark ? '#0f172a' : '#ffffff',
          colorBgElevated: isDark ? '#1e293b' : '#ffffff',
          colorBorder: isDark ? 'rgba(248, 250, 252, 0.1)' : '#e2e8f0',
          colorBorderSecondary: isDark ? 'rgba(248, 250, 252, 0.06)' : '#f1f5f9',
          colorText: isDark ? '#f8fafc' : '#0f172a',
          colorTextSecondary: isDark ? '#94a3b8' : '#64748b'
        },
        components: {
          Button: {
            primaryShadow: 'none',
            defaultShadow: 'none',
            dangerShadow: 'none',
            colorPrimary: isDark ? '#1677ff' : '#0958d9',
            colorPrimaryHover: isDark ? '#4096ff' : '#003eb3',
            colorPrimaryActive: isDark ? '#0958d9' : '#002c8c',
            fontWeight: 500
          },
          Input: {
            activeShadow: isDark ? '0 0 0 2px rgba(56, 189, 248, 0.2)' : '0 0 0 2px rgba(24, 144, 255, 0.14)'
          },
          Modal: {
            borderRadiusLG: 14,
            contentBg: isDark ? '#0f172a' : '#ffffff',
            headerBg: isDark ? '#0f172a' : '#ffffff'
          },
          Table: {
            headerBg: isDark ? '#1e293b' : '#f8fafc',
            borderColor: isDark ? 'rgba(248, 250, 252, 0.08)' : '#e2e8f0'
          },
          Segmented: {
            trackBg: isDark ? '#1e293b' : '#f1f5f9',
            itemSelectedBg: isDark ? '#0f172a' : '#ffffff'
          }
        }
      }}
    >
      {useHashRouter ? (
        <HashRouter>
          <Router />
        </HashRouter>
      ) : (
        <BrowserRouter basename={routerBasename}>
          <Router />
        </BrowserRouter>
      )}
    </ConfigProvider>
  );
}

export default App;
