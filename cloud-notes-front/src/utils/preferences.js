import { getScopedStorageKey } from './auth';

const PREFERENCES_KEY = 'cloud_notes_user_preferences';

export const DEFAULT_PREFERENCES = {
    defaultMode: 'split',
    defaultSyncScroll: true,
    fontFamily: 'lxgw',
    fontSize: 'medium',
    themeMode: 'system'
};

export const getEditorPreferences = () => {
    try {
        const raw = localStorage.getItem(PREFERENCES_KEY);
        if (!raw) {
            return { ...DEFAULT_PREFERENCES };
        }
        const parsed = JSON.parse(raw);
        return {
            defaultMode: parsed.defaultMode || DEFAULT_PREFERENCES.defaultMode,
            defaultSyncScroll: typeof parsed.defaultSyncScroll === 'boolean' ? parsed.defaultSyncScroll : DEFAULT_PREFERENCES.defaultSyncScroll,
            fontFamily: parsed.fontFamily || DEFAULT_PREFERENCES.fontFamily,
            fontSize: parsed.fontSize || DEFAULT_PREFERENCES.fontSize,
            themeMode: ['system', 'light', 'dark'].includes(parsed.themeMode) ? parsed.themeMode : DEFAULT_PREFERENCES.themeMode
        };
    } catch {
        return { ...DEFAULT_PREFERENCES };
    }
};

export const setEditorPreferences = (prefs = {}) => {
    try {
        const current = getEditorPreferences();
        const next = { ...current, ...prefs };
        localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
        return next;
    } catch {
        return { ...DEFAULT_PREFERENCES, ...prefs };
    }
};

const AI_CONFIG_KEY = 'cloud_notes_ai_config';
const AI_MODELS_CACHE_KEY = 'cloud_notes_active_ai_models';

export const getCachedAIConfig = () => {
    try {
        const raw = localStorage.getItem(getScopedStorageKey(AI_CONFIG_KEY));
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
};

export const setCachedAIConfig = (config = {}) => {
    try {
        const current = getCachedAIConfig() || {};
        const next = { ...current, ...config };
        localStorage.setItem(getScopedStorageKey(AI_CONFIG_KEY), JSON.stringify(next));
        return next;
    } catch {
        return config;
    }
};

export const getCachedActiveModels = () => {
    try {
        const raw = localStorage.getItem(getScopedStorageKey(AI_MODELS_CACHE_KEY));
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

export const setCachedActiveModels = (models = []) => {
    try {
        const safeList = Array.isArray(models) ? models : [];
        localStorage.setItem(getScopedStorageKey(AI_MODELS_CACHE_KEY), JSON.stringify(safeList));
        return safeList;
    } catch {
        return [];
    }
};

export const getAIModelDisplayTag = (config = null) => {
    const aiConfig = config || getCachedAIConfig() || {};
    if (aiConfig.enabled && aiConfig.model) {
        return aiConfig.model;
    }
    const sysId = (aiConfig.systemModel || '').trim();
    if (aiConfig.systemModelName) {
        return aiConfig.systemModelName;
    }
    if (sysId) {
        const cached = getCachedActiveModels().find(item => item.modelId === sysId);
        if (cached?.modelName) {
            return cached.modelName;
        }
        return sysId;
    }
    return '未配置模型';
};


