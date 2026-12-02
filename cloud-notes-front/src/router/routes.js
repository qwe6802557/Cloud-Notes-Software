import { lazy } from 'react';

// 全站路由配置（根路径根据登录态与 Web/Electron 环境自动分流）
export const routes = [
    {
        path: '/',
        component: lazy(() => import('@/components/Layout/MainLayout')),
        meta: {
            requiresAuth: true,
            landingFallback: true,
            title: '囧人云笔记 · Cloud Notes'
        },
        children: [
            {
                path: '',
                component: lazy(() => import('@/pages/Home')),
                meta: {
                    title: '工作台 - 囧人云笔记',
                    requiresAuth: true
                }
            }
        ]
    },
    {
        path: '/welcome',
        component: lazy(() => import('@/pages/Landing')),
        meta: {
            title: '囧人云笔记 · Cloud Notes — 现代知识工作台',
            requiresAuth: false
        }
    },
    {
        path: '/login',
        component: lazy(() => import('@/pages/Login')),
        meta: {
            title: '登录 - 囧人云笔记',
            requiresAuth: false
        }
    },
    {
        path: '/register',
        component: lazy(() => import('@/pages/Register')),
        meta: {
            title: '注册 - 囧人云笔记',
            requiresAuth: false
        }
    }
];
