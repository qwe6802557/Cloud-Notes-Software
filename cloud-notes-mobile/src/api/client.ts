import { create as createAxios, AxiosInstance, AxiosResponse } from 'axios';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Config } from '../constants/Config';

/** 透传 HTTP 状态码与服务端响应体的请求错误接口 */
export interface ApiError extends Error {
  status?: number;
  data?: unknown;
}

let currentServerUrl = Config.defaultServerUrl;
let onUnauthorizedCallback: (() => void) | null = null;
let onNetworkStateChange: ((online: boolean) => void) | null = null;

export const setOnUnauthorizedCallback = (cb: () => void) => {
  onUnauthorizedCallback = cb;
};

export const setOnNetworkStateChange = (cb: (online: boolean) => void) => {
  onNetworkStateChange = cb;
};

export const getServerUrl = () => currentServerUrl;

export const setServerUrl = async (url: string) => {
  const cleanUrl = url.trim().replace(/\/+$/, '');
  currentServerUrl = cleanUrl;
  await AsyncStorage.setItem(Config.storageKeys.serverUrl, cleanUrl);
  axiosInstance.defaults.baseURL = `${cleanUrl}/api`;
};

// 初始化创建 Axios 实例
const axiosInstance: AxiosInstance = createAxios({
  baseURL: `${currentServerUrl}/api`,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json;charset=UTF-8',
  },
});

// 从本地存储装载上次配置的服务器地址
(async () => {
  if (typeof window === 'undefined' && Platform.OS === 'web') return;
  try {
    const savedUrl = await AsyncStorage.getItem(Config.storageKeys.serverUrl);
    if (savedUrl) {
      currentServerUrl = savedUrl;
      axiosInstance.defaults.baseURL = `${savedUrl}/api`;
    }
  } catch {
    // 忽略 SSR 或首屏异步读取警告
  }
})();

// 请求拦截器：动态追加 JWT Token 及防缓存时间戳
axiosInstance.interceptors.request.use(
  async (config) => {
    try {
      const token = await AsyncStorage.getItem(Config.storageKeys.token);
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch (e) {
      console.warn('Failed to attach token', e);
    }

    if (config.method === 'get') {
      config.params = config.params || {};
      config.params.t = Date.now();
    }

    if (Platform.OS === 'web' && typeof FormData !== 'undefined' && config.data instanceof FormData) {
      if (config.headers) {
        const headersObj = config.headers as unknown as {
          delete?: (key: string) => void;
          [key: string]: unknown;
        };
        if (typeof headersObj.delete === 'function') {
          headersObj.delete('Content-Type');
          headersObj.delete('content-type');
        } else {
          delete headersObj['Content-Type'];
          delete headersObj['content-type'];
        }
      }
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// 响应拦截器：统一格式提取与 401 鉴权失效拦截
axiosInstance.interceptors.response.use(
  (response: AxiosResponse) => {
    if (onNetworkStateChange) {
      onNetworkStateChange(true);
    }
    return response.data;
  },
  async (error) => {
    // 无响应体或断网超时时标记离线
    if (!error.response && onNetworkStateChange) {
      onNetworkStateChange(false);
    }

    if (error.response && error.response.status === 401) {
      // Token 过期或未授权，清理本地凭据并唤起重新登录
      try {
        await AsyncStorage.removeItem(Config.storageKeys.token);
        await AsyncStorage.removeItem(Config.storageKeys.user);
      } catch {}

      if (onUnauthorizedCallback) {
        onUnauthorizedCallback();
      }
    }

    const message = error.response?.data?.message || error.message || '网络请求错误，请稍后重试';
    const apiError: ApiError = new Error(message);
    apiError.status = error.response?.status;
    apiError.data = error.response?.data;
    return Promise.reject(apiError);
  }
);

export default axiosInstance;
