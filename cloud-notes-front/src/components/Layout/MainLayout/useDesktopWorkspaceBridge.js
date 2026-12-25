import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import syncManager from '@/utils/storage/syncManager';
import { isDesktopMirrorSupported, runLocalMirrorSync } from '@/utils/mirrorSyncClient';

/**
 * 桌面端工作区桥接 Hook：托管 Electron 元数据、托盘热键/状态同步、自动镜像与自动更新调度器
 */
export function useDesktopWorkspaceBridge({
    onQuickNewNote,
    onOpenCommandPalette,
    onOpenMemo,
    onOpenUpdateModal
}) {
    const [appInfo, setAppInfo] = useState(null);
    const [updateInfo, setUpdateInfo] = useState(null);
    const [downloadProgress, setDownloadProgress] = useState({ percent: 0, speed: 0, transferred: 0, total: 0 });
    const [downloadStatus, setDownloadStatus] = useState('idle');
    const [updateError, setUpdateError] = useState('');

    const appInfoRef = useRef(null);
    appInfoRef.current = appInfo;
    const onOpenUpdateModalRef = useRef(onOpenUpdateModal);
    onOpenUpdateModalRef.current = onOpenUpdateModal;

    useEffect(() => {
        if (!window.electronAPI?.appInfo?.get) return;
        window.electronAPI.appInfo.get().then(info => {
            if (info) setAppInfo(info);
        }).catch(() => {});
    }, []);

    // 桌面端启用自动镜像时，云端同步完成后防抖触发增量本地镜像
    useEffect(() => {
        if (!isDesktopMirrorSupported()) return undefined;
        let timer = null;
        const unsubscribe = syncManager.subscribeNoteEvents(event => {
            if (event.type !== 'synced' && event.type !== 'resolved') return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(async () => {
                try {
                    const cfg = await window.electronAPI.mirror.getConfig();
                    if (cfg?.enabled && cfg?.autoSync && cfg?.rootDir) {
                        await runLocalMirrorSync({ fullSync: false });
                    }
                } catch {}
            }, 4000);
        });
        return () => {
            if (timer) clearTimeout(timer);
            unsubscribe();
        };
    }, []);

    useEffect(() => {
        if (!window.electronAPI?.tray?.onQuickNewNote) return undefined;
        const unsubscribe = window.electronAPI.tray.onQuickNewNote(() => {
            onQuickNewNote();
        });
        return () => unsubscribe?.();
    }, [onQuickNewNote]);

    useEffect(() => {
        if (!window.electronAPI?.tray?.onOpenCommandPalette) return undefined;
        const unsubscribe = window.electronAPI.tray.onOpenCommandPalette(() => {
            onOpenCommandPalette();
        });
        return () => unsubscribe?.();
    }, [onOpenCommandPalette]);

    useEffect(() => {
        if (!window.electronAPI?.tray?.onOpenMemo) return undefined;
        const unsubscribe = window.electronAPI.tray.onOpenMemo(() => {
            onOpenMemo();
        });
        return () => unsubscribe?.();
    }, [onOpenMemo]);

    useEffect(() => {
        if (!window.electronAPI?.tray?.updateSyncStatus) return undefined;
        const unsubscribe = syncManager.subscribe(snapshot => {
            window.electronAPI.tray.updateSyncStatus({
                status: snapshot?.status || 'synced',
                queuedCount: snapshot?.queuedCount || 0
            });
        });
        return () => unsubscribe?.();
    }, []);

    // 使用 ref 读取 appInfo 版本，避免监听随 appInfo 异步加载反复拆装漏收早期更新事件
    useEffect(() => {
        if (!window.electronAPI?.updater) return undefined;

        const unsubs = [
            window.electronAPI.updater.onUpdateAvailable(info => {
                setUpdateInfo(info);
                setDownloadStatus('idle');
                setUpdateError('');
                if (info?.isManual || info?.forceUpdate) {
                    onOpenUpdateModalRef.current?.();
                }
            }),
            window.electronAPI.updater.onUpdateNotAvailable(info => {
                if (info?.isManual) {
                    const versionLabel = info.currentVersion || appInfoRef.current?.version || '';
                    message.info(versionLabel ? `当前已是最新版本 (v${versionLabel})` : '当前已是最新版本');
                }
            }),
            window.electronAPI.updater.onDownloadProgress(prog => {
                setDownloadProgress(prog);
                setDownloadStatus('downloading');
            }),
            window.electronAPI.updater.onUpdateDownloaded(() => {
                setDownloadStatus('downloaded');
                onOpenUpdateModalRef.current?.();
            }),
            window.electronAPI.updater.onError(err => {
                setDownloadStatus('error');
                setUpdateError(err?.message || '更新处理失败');
                if (err?.isManual) {
                    message.error(err?.message || '检查更新失败');
                }
            })
        ];

        return () => {
            unsubs.forEach(fn => fn?.());
        };
    }, []);

    const handleStartDownload = useCallback(async () => {
        try {
            setDownloadStatus('downloading');
            setUpdateError('');
            await window.electronAPI?.updater?.download();
        } catch (err) {
            setDownloadStatus('error');
            setUpdateError(err?.message || '下载启动失败');
        }
    }, []);

    const handleInstallUpdate = useCallback(async () => {
        try {
            const res = await window.electronAPI?.updater?.install();
            if (res?.action === 'revealed') {
                message.success('已为您定位到更新压缩包，请关闭应用后解压覆盖运行');
            }
        } catch (err) {
            message.error(err?.message || '安装更新失败');
        }
    }, []);

    return {
        appInfo,
        updateInfo,
        downloadProgress,
        downloadStatus,
        updateError,
        handleStartDownload,
        handleInstallUpdate
    };
}
