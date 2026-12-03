import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ColorValue, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SyncStatusPill from '../../components/SyncStatusPill';
import { Daylight } from '../../constants/theme';

interface TabIconProps {
  name: keyof typeof Ionicons.glyphMap;
  activeName: keyof typeof Ionicons.glyphMap;
  color: ColorValue;
  focused: boolean;
}

const TabIcon: React.FC<TabIconProps> = ({ name, activeName, color, focused }) => (
  <View style={[tabStyles.iconWrap, focused && tabStyles.iconWrapActive]}>
    <Ionicons name={focused ? activeName : name} size={20} color={color} />
  </View>
);

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const isIos = Platform.OS === 'ios';

  // 动态自适应底部安全区，保证 Tab 触控与视觉舒展
  const bottomInset = insets.bottom > 0 ? insets.bottom : isIos ? 20 : 6;
  const tabHeight = 62 + bottomInset;

  return (
    <Tabs
      screenOptions={{
        animation: 'fade',
        lazy: true,
        freezeOnBlur: true,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: Daylight.brandCta,
        tabBarInactiveTintColor: Daylight.inkMuted,
        tabBarActiveBackgroundColor: 'transparent',
        tabBarInactiveBackgroundColor: 'transparent',
        tabBarStyle: {
          backgroundColor: Platform.OS === 'web' ? 'rgba(255, 255, 255, 0.94)' : Daylight.surface,
          borderTopColor: Daylight.border,
          borderTopWidth: 1,
          height: tabHeight,
          paddingTop: 5,
          paddingBottom: bottomInset,
          ...(Platform.OS === 'web'
            ? ({
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
              } as any)
            : {}),
        },
        tabBarItemStyle: {
          flex: 1,
          height: '100%',
          justifyContent: 'center',
          alignItems: 'stretch',
          backgroundColor: 'transparent',
        },
        tabBarButton: ({ ref, ...restProps }: any) => (
          <Pressable
            {...restProps}
            android_ripple={null}
            style={({ pressed }) => [
              restProps.style,
              {
                backgroundColor: 'transparent',
                opacity: pressed ? 0.72 : 1,
                cursor: 'pointer',
              },
            ]}
          />
        ),
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
          lineHeight: 14,
          marginTop: 2,
          marginBottom: 0,
        },
        headerStyle: {
          backgroundColor: Daylight.canvas,
        },
        headerTitleStyle: {
          fontWeight: '700',
          fontSize: 18,
          color: Daylight.inkPrimary,
        },
        headerShadowVisible: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: '全部笔记',
          headerShown: false,
          headerRight: () => (
            <View style={{ marginRight: 16 }}>
              <SyncStatusPill />
            </View>
          ),
          tabBarLabel: '笔记',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="document-text-outline"
              activeName="document-text"
              color={color}
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="notebooks"
        options={{
          title: '笔记本',
          tabBarLabel: '笔记本',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="folder-outline" activeName="folder" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="stash"
        options={{
          title: '随心记',
          tabBarLabel: '随心记',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="paper-plane-outline"
              activeName="paper-plane"
              color={color}
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: '我的设置',
          tabBarLabel: '我的',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              name="person-circle-outline"
              activeName="person-circle"
              color={color}
              focused={focused}
            />
          ),
        }}
      />
    </Tabs>
  );
}

const tabStyles = StyleSheet.create({
  iconWrap: {
    width: 44,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapActive: {
    backgroundColor: Daylight.brandTint,
  },
});

