import {
    clearAuth,
    getOwnerUserId,
    getScopedStorageKey,
    getUser,
    getUserId,
    setOwnerUserId
} from './auth';
import { clearSessionKey } from './cryptoVault';
import { localSearchEngine } from './search/localSearchEngine';
import { clearAllLocalData, closeLocalDB, getLocalDBName } from './storage/localNotesDB';
import syncManager from './storage/syncManager';
import { resetPendingNotebooksRequest } from '@/api/notes';

const USER_SCOPED_KEY_BASES = [
    'cloud_notes_tabs_workspace_v2',
    'cloud_notes_last_active_note_id',
    'cloud_notes_last_active_notebook_id',
    'cloud_notes_ai_config',
    'cloud_notes_active_ai_models'
];
const EXPANDED_FOLDERS_PREFIX = 'cloud_notes_expanded_folders_';

const hasLegacyWorkspaceResidue = () => {
    if (typeof localStorage === 'undefined') return false;
    if (USER_SCOPED_KEY_BASES.some(key => localStorage.getItem(key) !== null)) {
        return true;
    }
    return Object.keys(localStorage).some(k => k.startsWith(EXPANDED_FOLDERS_PREFIX));
};

/**
 * 清理指定用户隔离键及历史无用户后缀的残留键（保留主题/字号等设备级外观偏好）
 */
export const clearUserLocalStorage = (targetUserId = '') => {
    if (typeof localStorage === 'undefined') return;

    USER_SCOPED_KEY_BASES.forEach(baseKey => {
        localStorage.removeItem(baseKey);
        if (targetUserId) {
            localStorage.removeItem(getScopedStorageKey(baseKey, targetUserId));
        }
    });

    const userSuffix = targetUserId ? `_${targetUserId}` : '';

    Object.keys(localStorage).forEach(key => {
        if (!key.startsWith(EXPANDED_FOLDERS_PREFIX)) return;
        const tail = key.slice(EXPANDED_FOLDERS_PREFIX.length);
        const isTargetUserKey = Boolean(userSuffix && key.endsWith(userSuffix));
        const isLegacyUnscopedKey = !tail.includes('_');
        if (isTargetUserKey || isLegacyUnscopedKey) {
            localStorage.removeItem(key);
        }
    });
};

const resetInMemoryAccountSingletons = ({ rebootstrapSync = false } = {}) => {
    clearSessionKey();
    resetPendingNotebooksRequest();
    localSearchEngine.reset();
    syncManager.resetSession({ rebootstrap: rebootstrapSync });
};

const syncDesktopMirrorUser = userId => {
    if (typeof window !== 'undefined' && typeof window.electronAPI?.mirror?.setActiveUser === 'function') {
        void window.electronAPI.mirror.setActiveUser(userId || '');
    }
};

const clearServiceWorkerShellCache = () => {
    try {
        if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
            navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHE' });
        }
    } catch {}
};

/**
 * 主动退出登录：清理当前账号的本地 IndexedDB、localStorage 缓存及全部内存态凭据
 */
export const clearAccountSession = async () => {
    const currentUserId = getUserId() || getOwnerUserId();
    try {
        if (currentUserId) {
            await clearAllLocalData(getLocalDBName(currentUserId));
        }
        if (hasLegacyWorkspaceResidue()) {
            await clearAllLocalData(getLocalDBName(''));
        }
    } catch {}

    closeLocalDB();
    clearUserLocalStorage(currentUserId);
    clearServiceWorkerShellCache();
    syncDesktopMirrorUser('');
    clearAuth({ preserveOwner: false });
};

/**
 * 登录前置校验：若检测到切换账号或历史未归属遗留缓存，在挂载主工作台前彻底清理旧数据
 * @param {object} nextUser 登录接口返回的新用户实体
 */
export const prepareSessionForUser = async nextUser => {
    const prevOwnerId = getOwnerUserId() || getUserId(getUser());
    const nextUserId = getUserId(nextUser);
    const isDifferentUser = Boolean(prevOwnerId && nextUserId && prevOwnerId !== nextUserId);
    const hasUnownedLegacy = !prevOwnerId && hasLegacyWorkspaceResidue();

    if (isDifferentUser || hasUnownedLegacy) {
        try {
            if (prevOwnerId) {
                await clearAllLocalData(getLocalDBName(prevOwnerId));
            }
            if (hasUnownedLegacy) {
                await clearAllLocalData(getLocalDBName(''));
            }
        } catch {}

        closeLocalDB();
        clearUserLocalStorage(prevOwnerId);
        resetInMemoryAccountSingletons({ rebootstrapSync: false });
    }

    setOwnerUserId(nextUserId);
    syncDesktopMirrorUser(nextUserId);
};

/**
 * 主工作台挂载兜底校验：对齐当前登录态 owner，并清理早期版本遗留的无主全局键
 */
export const ensureCurrentSessionOwnership = async () => {
    const currentUserId = getUserId(getUser());
    if (!currentUserId) return;

    const ownerId = getOwnerUserId();
    if (ownerId && ownerId !== currentUserId) {
        try {
            await clearAllLocalData(getLocalDBName(ownerId));
        } catch {}
        closeLocalDB();
        clearUserLocalStorage(ownerId);
        resetInMemoryAccountSingletons({ rebootstrapSync: true });
        setOwnerUserId(currentUserId);
        syncDesktopMirrorUser(currentUserId);
        return;
    }

    if (!ownerId) {
        if (hasLegacyWorkspaceResidue()) {
            clearUserLocalStorage('');
        }
        setOwnerUserId(currentUserId);
    }
    syncDesktopMirrorUser(currentUserId);
};
