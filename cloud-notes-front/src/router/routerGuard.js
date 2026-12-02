import React, { lazy, Suspense } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { isAuthenticated } from '@/utils/auth';
import { isElectronApp } from '@/utils/env';

const LandingPage = lazy(() => import('@/pages/Landing'));

const LoadingSpinner = () => (
    <div style={{
        height: '100%',
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-app)',
        color: 'var(--text-secondary)',
        fontSize: 13
    }}>
        正在加载工作台...
    </div>
);

/**
 * 全局路由守卫
 * - Web 端未登录访问根路径 `/` 时直出商业门户官网，已登录无缝进入工作台
 * - Electron 桌面端跳过门户直达 `/login`
 */
export const RouterGuard = ({ component: Component, meta }) => {
    const location = useLocation();
    const authenticated = isAuthenticated();

    if (meta?.requiresAuth && !authenticated) {
        if (meta?.landingFallback && !isElectronApp()) {
            document.title = '囧人云笔记 · Cloud Notes — 现代知识工作台';
            return (
                <Suspense fallback={<LoadingSpinner />}>
                    <LandingPage />
                </Suspense>
            );
        }
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    if (!meta?.requiresAuth && authenticated && ['/login', '/register'].includes(location.pathname)) {
        return <Navigate to="/" replace />;
    }

    if (meta?.title) {
        document.title = meta.title;
    }

    return (
        <Suspense fallback={<LoadingSpinner />}>
            <Component />
        </Suspense>
    );
};
