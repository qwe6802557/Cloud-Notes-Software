const TOKEN_KEY = 'token';
const USER_KEY = 'userInfo';
const OWNER_USER_KEY = 'cloud_notes_owner_user_id';
export const AUTH_CLEARED_EVENT = 'cloud-notes-auth-cleared';

export const getToken = () => localStorage.getItem(TOKEN_KEY);

export const setToken = token => {
    localStorage.setItem(TOKEN_KEY, token);
};

export const removeToken = () => {
    localStorage.removeItem(TOKEN_KEY);
};

export const getUser = () => {
    const userInfo = localStorage.getItem(USER_KEY);

    if (!userInfo) {
        return null;
    }

    try {
        return JSON.parse(userInfo);
    } catch (error) {
        localStorage.removeItem(USER_KEY);
        return null;
    }
};

/**
 * 提取用户唯一标识，兼容 id 与 _id 字段
 */
export const getUserId = (user = getUser()) => {
    if (!user) return '';
    if (typeof user === 'string') return user.trim();
    return String(user.id || user._id || '').trim();
};

export const getOwnerUserId = () => localStorage.getItem(OWNER_USER_KEY) || '';

export const setOwnerUserId = userId => {
    const normalized = String(userId || '').trim();
    if (normalized) {
        localStorage.setItem(OWNER_USER_KEY, normalized);
    } else {
        localStorage.removeItem(OWNER_USER_KEY);
    }
};

/**
 * 生成绑定当前账号 ID 的本地存储键，隔离不同用户的持久化状态
 */
export const getScopedStorageKey = (baseKey, user = getUser()) => {
    const userId = getUserId(user);
    return userId ? `${baseKey}_${userId}` : baseKey;
};

export const setUser = user => {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
};

export const removeUser = () => {
    localStorage.removeItem(USER_KEY);
};

/**
 * 清理本地认证凭据并广播清理事件，通知各内存单例同步复位
 * @param {object} [options] - { preserveOwner?: boolean }
 */
export const clearAuth = ({ preserveOwner = false } = {}) => {
    removeToken();
    removeUser();
    if (!preserveOwner) {
        localStorage.removeItem(OWNER_USER_KEY);
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(AUTH_CLEARED_EVENT, { detail: { preserveOwner } }));
    }
};

export const isAuthenticated = () => Boolean(getToken());
