import React, { useEffect, useState } from 'react';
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
import {
  ArchitecturalDotCanvasStyle,
  Daylight,
  EditorialShadow,
  MonoFont,
} from '../constants/theme';
import { MobileBrandLogo } from './MobileBrandLogo';
import { MobileIcpLink } from './MobileIcpLink';

interface AuthScreenShellProps {
  /** 当前认证模式 */
  mode?: 'login' | 'register';
  /** 切换登录/注册模式回调 */
  onSwitchMode?: (nextMode: 'login' | 'register') => void;
  /** 品牌主标语 */
  headline?: string;
  /** 品牌副标题 */
  subtitle?: string;
  children: React.ReactNode;
}

/**
 * 商业认证页统一外壳：对齐 Stitch 01 标杆稿（光学微光抬头 + 18px 精工白卡 + 模式分段切换 + 备案号底栏）
 */
export const AuthScreenShell: React.FC<AuthScreenShellProps> = ({
  mode = 'login',
  onSwitchMode,
  headline = '专注思考，万物互联',
  subtitle = '端到端加密安全箱 · 全库语义双链工作台',
  children,
}) => {
  const { serverUrl, updateServerUrl } = useAuth();
  const [showServerModal, setShowServerModal] = useState(false);
  const [tempServerUrl, setTempServerUrl] = useState(serverUrl);
  const [serverError, setServerError] = useState('');

  const displayHost = serverUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');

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

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const styleId = 'cloud-notes-autofill-reset';
    if (document.getElementById(styleId)) return;
    const styleEl = document.createElement('style');
    styleEl.id = styleId;
    styleEl.textContent = `
      input:-webkit-autofill,
      input:-webkit-autofill:hover,
      input:-webkit-autofill:focus,
      input:-webkit-autofill:active {
        -webkit-box-shadow: 0 0 0 1000px #ffffff inset !important;
        -webkit-text-fill-color: #0f172a !important;
        caret-color: #0f172a !important;
        transition: background-color 5000s ease-in-out 0s;
      }
    `;
    document.head.appendChild(styleEl);
  }, []);

  return (
    <SafeAreaView style={[authStyles.container, ArchitecturalDotCanvasStyle]}>
      {/* 右上角柔和光学钴蓝漫射光晕 */}
      <View style={[authStyles.opticalWashOuter, { pointerEvents: 'none' }]} />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={authStyles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={authStyles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Stitch 01 居中堆叠建筑感品牌抬头 */}
          <View style={authStyles.brandHeader}>
            <View style={authStyles.brandCenterStack}>
              <MobileBrandLogo size={36} withText showEnglish />
              <View style={authStyles.workspaceBadge}>
                <Text style={authStyles.workspaceBadgeText}>Daylight Workspace</Text>
              </View>
            </View>
            <Text style={authStyles.headline}>{headline}</Text>
            <Text style={authStyles.subtitle}>{subtitle}</Text>
          </View>

          {/* 18px 精工纯白认证主卡片 */}
          <View style={authStyles.card}>
            {onSwitchMode ? (
              <View style={authStyles.modeSegment} accessibilityRole="tablist">
                <TouchableOpacity
                  style={[
                    authStyles.modeSegmentTab,
                    mode === 'login' && authStyles.modeSegmentTabActive,
                  ]}
                  onPress={() => mode !== 'login' && onSwitchMode('login')}
                  activeOpacity={0.8}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mode === 'login' }}
                >
                  <Text
                    style={[
                      authStyles.modeSegmentText,
                      mode === 'login' && authStyles.modeSegmentTextActive,
                    ]}
                  >
                    账号登录
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    authStyles.modeSegmentTab,
                    mode === 'register' && authStyles.modeSegmentTabActive,
                  ]}
                  onPress={() => mode !== 'register' && onSwitchMode('register')}
                  activeOpacity={0.8}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mode === 'register' }}
                >
                  <Text
                    style={[
                      authStyles.modeSegmentText,
                      mode === 'register' && authStyles.modeSegmentTextActive,
                    ]}
                  >
                    注册新账号
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
            {children}
          </View>

          {/* 底部服务节点胶囊与工信部备案号 */}
          <View style={authStyles.footerArea}>
            <TouchableOpacity
              style={authStyles.serverPill}
              accessibilityRole="button"
              accessibilityLabel="配置服务节点"
              activeOpacity={0.75}
              onPress={() => {
                setTempServerUrl(serverUrl);
                setServerError('');
                setShowServerModal(true);
              }}
            >
              <View style={authStyles.serverStatusDot} />
              <Text style={authStyles.serverText} numberOfLines={1}>
                服务节点 · {displayHost}
              </Text>
            </TouchableOpacity>

            <MobileIcpLink />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* 服务节点切换弹窗 */}
      <Modal visible={showServerModal} transparent animationType="fade">
        <View style={authStyles.modalOverlay}>
          <View style={authStyles.modalCard}>
            <Text style={authStyles.modalTitle}>配置后端服务器地址</Text>
            <Text style={authStyles.modalDesc}>
              默认连接生产云端服务。如需局域网联调，可填入本机地址（如 http://192.168.1.5:3001）
            </Text>

            <TextInput
              style={authStyles.modalInput}
              value={tempServerUrl}
              onChangeText={val => {
                setTempServerUrl(val);
                if (serverError) setServerError('');
              }}
              placeholder={Config.defaultServerUrl}
              placeholderTextColor={Daylight.inkMuted}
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
  /** 左侧图标名称（可选，窄输入框可省略保持留白） */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Web 无障碍表单字段标识 */
  fieldId?: string;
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
 * 统一认证表单输入项：标签上置、错误下置、纯白底面与聚焦钴蓝描边
 */
export const AuthFormField: React.FC<AuthFormFieldProps> = ({
  label,
  icon,
  fieldId,
  error,
  focused = false,
  rightElement,
  sideAction,
  style,
  ...inputProps
}) => {
  const borderColor = error
    ? Daylight.crimson
    : focused
      ? Daylight.brandAccent
      : Daylight.border;
  const iconColor = error
    ? Daylight.crimson
    : focused
      ? Daylight.brandCta
      : Daylight.inkMuted;

  const inputBox = (
    <View
      style={[
        authStyles.inputWrapper,
        sideAction ? authStyles.inputWrapperFlex : null,
        { borderColor, backgroundColor: Daylight.surface },
      ]}
    >
      {icon ? (
        <Ionicons name={icon} size={18} color={iconColor} style={authStyles.inputIcon} />
      ) : null}
      <TextInput
        id={fieldId}
        nativeID={fieldId}
        style={[authStyles.input, style]}
        placeholderTextColor={Daylight.inkMuted}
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
    backgroundColor: Daylight.canvas,
    overflow: 'hidden',
  },
  opticalWashOuter: {
    position: 'absolute',
    top: -110,
    right: -90,
    width: 320,
    height: 320,
    borderRadius: 160,
    ...(Platform.OS === 'web'
      ? ({
          backgroundImage:
            'radial-gradient(circle, rgba(24, 144, 255, 0.16) 0%, rgba(248, 250, 252, 0) 70%)',
          filter: 'blur(24px)',
        } as any)
      : {
          backgroundColor: 'rgba(24, 144, 255, 0.055)',
        }),
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 34,
    paddingBottom: 40,
    justifyContent: 'flex-start',
  },
  brandHeader: {
    marginBottom: 22,
    paddingHorizontal: 4,
  },
  brandCenterStack: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 16,
  },
  workspaceBadge: {
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  workspaceBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: Daylight.inkSecondary,
    fontFamily: MonoFont,
  },
  headline: {
    fontSize: 26,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    letterSpacing: -0.5,
    lineHeight: 33,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13.5,
    color: Daylight.inkSecondary,
    marginTop: 6,
    lineHeight: 20,
    textAlign: 'center',
  },
  card: {
    backgroundColor: Daylight.surface,
    borderRadius: 18,
    padding: 22,
    borderWidth: 1,
    borderColor: Daylight.border,
    ...EditorialShadow.elevated,
  },
  modeSegment: {
    flexDirection: 'row',
    backgroundColor: Daylight.subtle,
    borderRadius: 999,
    padding: 4,
    marginBottom: 20,
  },
  modeSegmentTab: {
    flex: 1,
    height: 36,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeSegmentTabActive: {
    backgroundColor: Daylight.surface,
    ...EditorialShadow.card,
  },
  modeSegmentText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Daylight.inkSecondary,
  },
  modeSegmentTextActive: {
    color: Daylight.inkPrimary,
  },
  inputGroup: {
    marginBottom: 15,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Daylight.inkPrimary,
    marginBottom: 7,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 48,
    overflow: 'hidden',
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
    color: Daylight.inkPrimary,
    paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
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
    color: Daylight.crimson,
  },
  primaryBtn: {
    backgroundColor: Daylight.brandCta,
    height: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  primaryBtnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 15.5,
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  footerArea: {
    marginTop: 22,
    alignItems: 'center',
    gap: 6,
  },
  serverPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.border,
    minHeight: 40,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    maxWidth: '94%',
  },
  serverStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Daylight.emerald,
    marginRight: 7,
  },
  serverText: {
    fontSize: 12,
    color: Daylight.inkSecondary,
    fontFamily: MonoFont,
    flexShrink: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    backgroundColor: Daylight.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Daylight.border,
    padding: 20,
    ...EditorialShadow.elevated,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    marginBottom: 8,
  },
  modalDesc: {
    fontSize: 13,
    color: Daylight.inkSecondary,
    lineHeight: 19,
    marginBottom: 16,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: Daylight.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 46,
    fontSize: 14,
    color: Daylight.inkPrimary,
    backgroundColor: Daylight.canvas,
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
    fontSize: 12.5,
    color: Daylight.brandCta,
    fontWeight: '600',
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
    borderRadius: 10,
    justifyContent: 'center',
  },
  modalCancelBtn: {
    backgroundColor: Daylight.subtle,
  },
  modalCancelText: {
    fontSize: 14,
    color: Daylight.inkSecondary,
    fontWeight: '500',
  },
  modalConfirmBtn: {
    backgroundColor: Daylight.brandCta,
  },
  modalConfirmText: {
    fontSize: 14,
    color: '#ffffff',
    fontWeight: '600',
  },
});
