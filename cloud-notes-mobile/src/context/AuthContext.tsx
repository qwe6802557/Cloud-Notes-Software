import React, { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Config } from '../constants/Config';
import { LoginResponseData, RegisterPayload, User } from '../api/types';
import * as authApi from '../api/authApi';
import { getServerUrl, setOnUnauthorizedCallback, setServerUrl } from '../api/client';
import { getErrorMessage } from '../utils/uiFeedback';

function extractUserPayload(data: User | { user?: User } | null | undefined): User | null {
  if (!data) return null;
  if ('user' in data && data.user) return data.user;
  return data as User;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  serverUrl: string;
  updateServerUrl: (url: string) => Promise<void>;
  login: (account: string, password: string, captcha?: string, captchaKey?: string) => Promise<void>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [serverUrl, setLocalServerUrl] = useState<string>(getServerUrl());

  // 初始化鉴权状态
  useEffect(() => {
    const initAuth = async () => {
      try {
        const storedServerUrl = await AsyncStorage.getItem(Config.storageKeys.serverUrl);
        if (storedServerUrl) {
          setLocalServerUrl(storedServerUrl);
          await setServerUrl(storedServerUrl);
        }

        const storedToken = await AsyncStorage.getItem(Config.storageKeys.token);
        const storedUser = await AsyncStorage.getItem(Config.storageKeys.user);

        if (storedToken) {
          setToken(storedToken);
          if (storedUser) {
            try {
              const parsed = JSON.parse(storedUser);
              setUser(parsed?.user || parsed);
            } catch {}
          }

          // 验证 Token 有效性并静默拉取最新用户信息
          try {
            const res = await authApi.getCurrentUser();
            const userData = extractUserPayload(res?.data as User | { user?: User } | undefined);
            if (res && res.code === 200 && userData) {
              setUser(userData);
              await AsyncStorage.setItem(Config.storageKeys.user, JSON.stringify(userData));
            }
          } catch (err: unknown) {
            // 若 401，拦截器已清理凭证
            console.warn('Silent auth check failed:', getErrorMessage(err, '会话校验失败'));
          }
        }
      } catch (e) {
        console.error('Failed to restore auth state', e);
      } finally {
        setIsLoading(false);
      }
    };

    // 绑定 401 自动登出回调
    setOnUnauthorizedCallback(() => {
      setToken(null);
      setUser(null);
    });

    initAuth();
  }, []);

  const updateServerUrl = useCallback(async (newUrl: string) => {
    await setServerUrl(newUrl);
    setLocalServerUrl(newUrl);
  }, []);

  // 先落盘凭据再更新 React 状态，防止路由跳转瞬间请求拦截器尚未读到 token
  const persistAuthSession = useCallback(async (data: LoginResponseData, fallbackMessage: string) => {
    const receivedToken = data?.token;
    const authUser = extractUserPayload(data as unknown as { user?: User } | User);
    if (!receivedToken || !authUser) {
      throw new Error(fallbackMessage);
    }
    await AsyncStorage.setItem(Config.storageKeys.token, receivedToken);
    await AsyncStorage.setItem(Config.storageKeys.user, JSON.stringify(authUser));
    setUser(authUser);
    setToken(receivedToken);
  }, []);

  const login = useCallback(async (account: string, password: string, captcha?: string, captchaKey?: string) => {
    const res = await authApi.login({ account, password, captcha, captchaKey });
    if (res.code === 200 && res.data) {
      await persistAuthSession(res.data, '登录失败');
    } else {
      throw new Error(res.message || '登录失败');
    }
  }, [persistAuthSession]);

  const register = useCallback(async (payload: RegisterPayload) => {
    const res = await authApi.register(payload);
    if (res.code === 200 && res.data) {
      await persistAuthSession(res.data, '注册失败');
    } else {
      throw new Error(res.message || '注册失败');
    }
  }, [persistAuthSession]);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {}

    await AsyncStorage.removeItem(Config.storageKeys.token);
    await AsyncStorage.removeItem(Config.storageKeys.user);
    setToken(null);
    setUser(null);
  }, []);

  const isRefreshingUserRef = useRef(false);
  const refreshUser = useCallback(async () => {
    if (isRefreshingUserRef.current) return;
    isRefreshingUserRef.current = true;
    try {
      const res = await authApi.getCurrentUser();
      const userData = extractUserPayload(res?.data as User | { user?: User } | undefined);
      if (res.code === 200 && userData) {
        setUser(userData);
        await AsyncStorage.setItem(Config.storageKeys.user, JSON.stringify(userData));
      }
    } catch (e: unknown) {
      console.warn('refreshUser error:', getErrorMessage(e, '刷新用户信息失败'));
    } finally {
      isRefreshingUserRef.current = false;
    }
  }, []);

  const contextValue = useMemo(
    () => ({
      user,
      token,
      isLoading,
      serverUrl,
      updateServerUrl,
      login,
      register,
      logout,
      refreshUser,
    }),
    [user, token, isLoading, serverUrl, updateServerUrl, login, register, logout, refreshUser]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
