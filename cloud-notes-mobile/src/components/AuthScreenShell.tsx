import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { Config } from '../constants/Config';

interface AuthScreenShellProps {
  /** 品牌副标题，默认展示“极简高效的云笔记平台” */
  subtitle?: string;
  /** 卡片内部表单标题 */
  cardTitle?: string;
  children: React.ReactNode;
}

/**
 * 登录与注册页共用的认证外框组件：统一品牌头部、圆角卡片与底部服务节点切换弹窗
 */
export const AuthScreenShell: React.FC<AuthScreenShellProps> = ({
  subtitle = '极简高效的云笔记平台',
  cardTitle,
  children,
}) => {
  const { serverUrl, updateServerUrl } = useAuth();
  const [showServerModal, setShowServerModal] = useState(false);
  const [tempServerUrl, setTempServerUrl] = useState(serverUrl);
  const [serverError, setServerError] = useState('');

  const handleSaveServer = async () => {
    const trimmed = tempServerUrl.trim();
    if (!trimmed) {
      setServerError('请输入有效的服务器地址');
      return;
    }
    try {
      await updateServerUrl(trimmed);
      setServerError('');
      setShowServerModal(false);
    } catch {
      setServerError('更新服务器地址失败，请检查格式');
    }
  };

  return (
    <SafeAreaView style={authStyles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={authStyles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={authStyles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* 品牌识别区 */}
          <View style={authStyles.header}>
            <View style={authStyles.logoBadge}>
              <Text style={authStyles.logoText}>囧</Text>
            </View>
            <Text style={authStyles.title}>囧人云笔记</Text>
            <Text style={authStyles.subtitle}>{subtitle}</Text>
          </View>

          {/* 主表单卡片 */}
          <View style={authStyles.card}>
            {cardTitle ? <Text style={authStyles.cardTitle}>{cardTitle}</Text> : null}
            {children}
          </View>

          {/* 底部服务节点入口（保证 >=44px 触控热区） */}
          <View style={authStyles.serverFooter}>
            <TouchableOpacity
              style={authStyles.serverRow}
              accessibilityRole="button"
              accessibilityLabel="配置服务节点"
              activeOpacity={0.75}
              onPress={() => {
                setTempServerUrl(serverUrl);
                setServerError('');
                setShowServerModal(true);
              }}
            >
              <Ionicons name="server-outline" size={14} color="#64748b" />
              <Text style={authStyles.serverText} numberOfLines={1}>
                服务节点：{serverUrl}
              </Text>
              <Ionicons name="chevron-forward" size={14} color="#94a3b8" />
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* 服务节点切换弹窗 */}
      <Modal visible={showServerModal} transparent animationType="fade">
        <View style={authStyles.modalOverlay}>
          <View style={authStyles.modalCard}>
            <Text style={authStyles.modalTitle}>配置后端服务器地址</Text>
            <Text style={authStyles.modalDesc}>
              默认连接生产云端服务。如果正在局域网联调，可填入本机 IP (如 http://192.168.1.5:3001)
            </Text>

            <TextInput
              style={authStyles.modalInput}
              value={tempServerUrl}
              onChangeText={val => {
                setTempServerUrl(val);
                if (serverError) setServerError('');
              }}
              placeholder={Config.defaultServerUrl}
              placeholderTextColor="#94a3b8"
              autoCapitalize="none"
              autoCorrect={false}
            />
            {serverError ? <Text style={authStyles.errorText}>{serverError}</Text> : null}

            <View style={authStyles.presetRow}>
              <TouchableOpacity
                style={authStyles.presetBtn}
                accessibilityRole="button"
                onPress={() => setTempServerUrl(Config.defaultServerUrl)}
              >
                <Text style={authStyles.presetBtnText}>填入生产线上地址</Text>
              </TouchableOpacity>
            </View>

            <View style={authStyles.modalActions}>
              <TouchableOpacity
                style={[authStyles.modalBtn, authStyles.modalCancelBtn]}
                accessibilityRole="button"
                onPress={() => setShowServerModal(false)}
              >
                <Text style={authStyles.modalCancelText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[authStyles.modalBtn, authStyles.modalConfirmBtn]}
                accessibilityRole="button"
                onPress={handleSaveServer}
              >
                <Text style={authStyles.modalConfirmText}>确认切换</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

interface AuthFormFieldProps extends TextInputProps {
  /** 字段上方标签 */
  label: string;
  /** 左侧图标名称 */
  icon: keyof typeof Ionicons.glyphMap;
  /** 内联错误文案（展示在输入框下方） */
  error?: string;
  /** 是否处于聚焦高亮态 */
  focused?: boolean;
  /** 输入框内部右侧自定义控件（如密码显隐按钮） */
  rightElement?: React.ReactNode;
  /** 输入框外部右侧并排动作区（如图形验证码预览或获取验证码按钮） */
  sideAction?: React.ReactNode;
}

/**
 * 统一规范的认证表单输入项：遵循 Label above, error below、聚焦态描边与 >=48px 触控高度
 */
export const AuthFormField: React.FC<AuthFormFieldProps> = ({
  label,
  icon,
  error,
  focused = false,
  rightElement,
  sideAction,
  style,
  ...inputProps
}) => {
  const borderColor = error ? '#ef4444' : focused ? '#1890ff' : '#cbd5e1';
  const backgroundColor = focused && !error ? '#ffffff' : '#f8fafc';
  const iconColor = error ? '#ef4444' : focused ? '#1890ff' : '#94a3b8';

  const inputBox = (
    <View
      style={[
        authStyles.inputWrapper,
        sideAction ? authStyles.inputWrapperFlex : null,
        { borderColor, backgroundColor },
      ]}
    >
      <Ionicons name={icon} size={20} color={iconColor} style={authStyles.inputIcon} />
      <TextInput
        style={[authStyles.input, style]}
        placeholderTextColor="#94a3b8"
        accessibilityLabel={inputProps.accessibilityLabel || label}
        {...inputProps}
      />
      {rightElement}
    </View>
  );

  return (
    <View style={authStyles.inputGroup}>
      <Text style={authStyles.inputLabel}>{label}</Text>
      {sideAction ? (
        <View style={authStyles.sideActionRow}>
          {inputBox}
          {sideAction}
        </View>
      ) : (
        inputBox
      )}
      {error ? (
        <Text style={authStyles.errorText} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
};

export const authStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingVertical: 28,
    justifyContent: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: 28,
  },
  logoBadge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#1890ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    shadowColor: '#1890ff',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 6,
  },
  logoText: {
    color: '#ffffff',
    fontSize: 40,
    fontWeight: 'bold',
    includeFontPadding: false,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#0f172a',
    letterSpacing: 0.5,
  },
  subtitle: {
    fontSize: 14,
    color: '#64748b',
    marginTop: 6,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
    elevation: 2,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#0f172a',
    textAlign: 'center',
    marginBottom: 20,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 8,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 48,
  },
  inputWrapperFlex: {
    flex: 1,
  },
  inputIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: '#0f172a',
    paddingVertical: 0,
  },
  eyeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -8,
  },
  sideActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  errorText: {
    marginTop: 5,
    fontSize: 12,
    lineHeight: 16,
    color: '#ef4444',
  },
  primaryBtn: {
    backgroundColor: '#1890ff',
    height: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    shadowColor: '#1890ff',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 3,
  },
  primaryBtnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: 2,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    minHeight: 44,
  },
  switchPrompt: {
    fontSize: 14,
    color: '#64748b',
  },
  switchActionBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  switchActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1890ff',
  },
  serverFooter: {
    marginTop: 24,
    alignItems: 'center',
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 22,
    maxWidth: '92%',
  },
  serverText: {
    fontSize: 12,
    color: '#64748b',
    marginHorizontal: 6,
    flexShrink: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 8,
  },
  modalDesc: {
    fontSize: 13,
    color: '#64748b',
    lineHeight: 18,
    marginBottom: 16,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 14,
    color: '#0f172a',
    marginBottom: 12,
  },
  presetRow: {
    marginBottom: 16,
  },
  presetBtn: {
    alignSelf: 'flex-start',
    minHeight: 36,
    justifyContent: 'center',
  },
  presetBtnText: {
    fontSize: 12,
    color: '#1890ff',
    fontWeight: '500',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  modalBtn: {
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    justifyContent: 'center',
  },
  modalCancelBtn: {
    backgroundColor: '#f1f5f9',
  },
  modalCancelText: {
    fontSize: 14,
    color: '#64748b',
  },
  modalConfirmBtn: {
    backgroundColor: '#1890ff',
  },
  modalConfirmText: {
    fontSize: 14,
    color: '#ffffff',
    fontWeight: '600',
  },
});
