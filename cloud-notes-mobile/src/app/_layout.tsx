import React, { useEffect } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { UpdateProvider } from '../context/UpdateContext';
import { UpdateModal } from '../components/UpdateModal';

function RootNavigation() {
  const { token, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    // 登录与注册页面均属于未登录态可访问的认证路由组
    const inAuthGroup = segments[0] === 'login' || segments[0] === 'register';

    if (!token && !inAuthGroup) {
      // 未登录且不在认证页，重定向到登录
      router.replace('/login');
    } else if (token && inAuthGroup) {
      // 已登录且停留在认证页，重定向到主页
      router.replace('/(tabs)');
    }
  }, [token, isLoading, segments, router]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const fontLinkId = 'cloud-notes-mobile-google-fonts';
    if (!document.getElementById(fontLinkId)) {
      const linkEl = document.createElement('link');
      linkEl.id = fontLinkId;
      linkEl.rel = 'stylesheet';
      linkEl.href =
        'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Noto+Sans+SC:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap';
      document.head.appendChild(linkEl);
    }

    const styleId = 'cloud-notes-mobile-web-polish';
    if (!document.getElementById(styleId)) {
      const styleEl = document.createElement('style');
      styleEl.id = styleId;
      styleEl.textContent = `
        * { scrollbar-width: none; }
        *::-webkit-scrollbar { width: 0px; height: 0px; display: none; }
        html, body, #root {
          font-family: 'Plus Jakarta Sans', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
          font-feature-settings: "tnum" 1;
          font-variant-numeric: tabular-nums;
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
        }
      `;
      document.head.appendChild(styleEl);
    }
  }, []);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#1890ff" />
      </View>
    );
  }

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: {
            backgroundColor: '#ffffff',
          },
          headerTintColor: '#0f172a',
          headerTitleStyle: {
            fontWeight: '600',
            fontSize: 17,
          },
          headerShadowVisible: false,
          contentStyle: {
            backgroundColor: '#f8fafc',
          },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="register" options={{ headerShown: false }} />
        <Stack.Screen
          name="note/[id]"
          options={{
            headerTitle: '笔记详情',
            headerBackTitle: '返回',
          }}
        />
        <Stack.Screen
          name="note/edit"
          options={{
            headerTitle: '编辑笔记',
            headerBackTitle: '取消',
          }}
        />
        <Stack.Screen
          name="folder/[id]"
          options={{
            headerTitle: '文件夹',
            headerBackTitle: '返回',
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <UpdateProvider>
          <RootNavigation />
          <UpdateModal />
        </UpdateProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
