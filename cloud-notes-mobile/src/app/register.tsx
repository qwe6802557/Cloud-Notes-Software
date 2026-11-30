import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import * as authApi from '../api/authApi';
import { AuthFormField, AuthScreenShell, authStyles } from '../components/AuthScreenShell';
import {
  FieldErrors,
  RegisterFieldName,
  RegisterFormValues,
  validateEmailForCode,
  validateRegisterField,
  validateRegisterForm,
} from '../utils/authFormValidator';

const RESEND_COUNTDOWN_SECONDS = 60;

interface StatusNotice {
  type: 'success' | 'error';
  text: string;
}

export default function RegisterScreen() {
  const router = useRouter();
  const { register } = useAuth();

  const [values, setValues] = useState<RegisterFormValues>({
    username: '',
    password: '',
    confirmPassword: '',
    email: '',
    verificationCode: '',
  });
  const [errors, setErrors] = useState<FieldErrors<RegisterFieldName>>({});
  const [touched, setTouched] = useState<Partial<Record<RegisterFieldName, boolean>>>({});
  const [focusedField, setFocusedField] = useState<RegisterFieldName | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [countdown, setCountdown] = useState(0);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<StatusNotice | null>(null);

  // 发送验证码 60 秒倒计时
  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => {
      setCountdown(prev => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const handleFieldChange = (field: RegisterFieldName, text: string) => {
    const nextValues = { ...values, [field]: text };
    setValues(nextValues);
    if (notice) setNotice(null);

    setErrors(prev => {
      const next = { ...prev };
      if (touched[field]) {
        next[field] = validateRegisterField(field, nextValues) || undefined;
      }
      // 修改密码时同步刷新已输入确认密码的一致性校验
      if (field === 'password' && touched.confirmPassword) {
        next.confirmPassword = validateRegisterField('confirmPassword', nextValues) || undefined;
      }
      return next;
    });
  };

  const handleFieldBlur = (field: RegisterFieldName) => {
    setFocusedField(prev => (prev === field ? null : prev));
    setTouched(prev => ({ ...prev, [field]: true }));
    setErrors(prev => ({
      ...prev,
      [field]: validateRegisterField(field, values) || undefined,
    }));
  };

  const handleSendCode = async () => {
    if (countdown > 0 || isSendingCode) return;

    const emailError = validateEmailForCode(values.email);
    setTouched(prev => ({ ...prev, email: true }));
    if (emailError) {
      setErrors(prev => ({ ...prev, email: emailError }));
      return;
    }

    try {
      setNotice(null);
      setIsSendingCode(true);
      const cleanEmail = values.email.trim();
      const res = await authApi.sendVerificationCode(cleanEmail);
      setCountdown(RESEND_COUNTDOWN_SECONDS);
      const devCode = res?.data?.verifyCode;
      setNotice({
        type: 'success',
        text: devCode
          ? `验证码已发送至 ${cleanEmail}（测试验证码：${devCode}）`
          : `验证码已发送至 ${cleanEmail}，请注意查收`,
      });
    } catch (error: any) {
      setNotice({
        type: 'error',
        text: error?.message || '发送验证码失败，请检查网络或稍后重试',
      });
    } finally {
      setIsSendingCode(false);
    }
  };

  const handleRegister = async () => {
    const validation = validateRegisterForm(values);
    setTouched({
      username: true,
      password: true,
      confirmPassword: true,
      email: true,
      verificationCode: true,
    });
    setErrors(validation.errors);
    if (!validation.valid) return;

    try {
      setNotice(null);
      setIsSubmitting(true);
      await register({
        username: values.username.trim(),
        password: values.password,
        confirmPassword: values.confirmPassword,
        email: values.email.trim(),
        verificationCode: values.verificationCode.trim(),
      });
      router.replace('/(tabs)');
    } catch (error: any) {
      setNotice({
        type: 'error',
        text: error?.message || '注册失败，请检查输入信息后重试',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const isCodeBtnDisabled = countdown > 0 || isSendingCode;

  return (
    <AuthScreenShell subtitle="创建云端账号，多端同步你的灵感与笔记" cardTitle="注册账号">
      <AuthFormField
        label="用户名"
        icon="person-outline"
        focused={focusedField === 'username'}
        error={errors.username}
        placeholder="仅限字母和数字（3-50位）"
        value={values.username}
        onChangeText={text => handleFieldChange('username', text)}
        onFocus={() => setFocusedField('username')}
        onBlur={() => handleFieldBlur('username')}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={50}
      />

      <AuthFormField
        label="密码"
        icon="lock-closed-outline"
        focused={focusedField === 'password'}
        error={errors.password}
        placeholder="不少于 6 位字符"
        secureTextEntry={!showPassword}
        value={values.password}
        onChangeText={text => handleFieldChange('password', text)}
        onFocus={() => setFocusedField('password')}
        onBlur={() => handleFieldBlur('password')}
        autoCapitalize="none"
        rightElement={
          <TouchableOpacity
            onPress={() => setShowPassword(prev => !prev)}
            style={authStyles.eyeBtn}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? '隐藏密码' : '显示密码'}
          >
            <Ionicons
              name={showPassword ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color="#94a3b8"
            />
          </TouchableOpacity>
        }
      />

      <AuthFormField
        label="确认密码"
        icon="lock-closed-outline"
        focused={focusedField === 'confirmPassword'}
        error={errors.confirmPassword}
        placeholder="请再次输入密码"
        secureTextEntry={!showConfirmPassword}
        value={values.confirmPassword}
        onChangeText={text => handleFieldChange('confirmPassword', text)}
        onFocus={() => setFocusedField('confirmPassword')}
        onBlur={() => handleFieldBlur('confirmPassword')}
        autoCapitalize="none"
        rightElement={
          <TouchableOpacity
            onPress={() => setShowConfirmPassword(prev => !prev)}
            style={authStyles.eyeBtn}
            accessibilityRole="button"
            accessibilityLabel={showConfirmPassword ? '隐藏确认密码' : '显示确认密码'}
          >
            <Ionicons
              name={showConfirmPassword ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color="#94a3b8"
            />
          </TouchableOpacity>
        }
      />

      <AuthFormField
        label="邮箱"
        icon="mail-outline"
        focused={focusedField === 'email'}
        error={errors.email}
        placeholder="用于接收验证码及账号找回"
        value={values.email}
        onChangeText={text => handleFieldChange('email', text)}
        onFocus={() => setFocusedField('email')}
        onBlur={() => handleFieldBlur('email')}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
      />

      <AuthFormField
        label="邮箱验证码"
        icon="shield-checkmark-outline"
        focused={focusedField === 'verificationCode'}
        error={errors.verificationCode}
        placeholder="6 位数字验证码"
        value={values.verificationCode}
        onChangeText={text => handleFieldChange('verificationCode', text)}
        onFocus={() => setFocusedField('verificationCode')}
        onBlur={() => handleFieldBlur('verificationCode')}
        keyboardType="number-pad"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={6}
        sideAction={
          <TouchableOpacity
            style={[styles.codeBtn, isCodeBtnDisabled && styles.codeBtnDisabled]}
            onPress={handleSendCode}
            disabled={isCodeBtnDisabled}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="获取邮箱验证码"
          >
            {isSendingCode ? (
              <ActivityIndicator size="small" color="#1890ff" />
            ) : (
              <Text style={[styles.codeBtnText, isCodeBtnDisabled && styles.codeBtnTextDisabled]}>
                {countdown > 0 ? `${countdown}s 后重发` : '获取验证码'}
              </Text>
            )}
          </TouchableOpacity>
        }
      />

      {notice ? (
        <View
          style={[
            styles.noticeBanner,
            notice.type === 'success' ? styles.noticeSuccess : styles.noticeError,
          ]}
          accessibilityRole="alert"
        >
          <Ionicons
            name={notice.type === 'success' ? 'checkmark-circle-outline' : 'alert-circle-outline'}
            size={16}
            color={notice.type === 'success' ? '#059669' : '#dc2626'}
          />
          <Text
            style={[
              styles.noticeText,
              notice.type === 'success' ? styles.noticeTextSuccess : styles.noticeTextError,
            ]}
          >
            {notice.text}
          </Text>
        </View>
      ) : null}

      <TouchableOpacity
        style={[authStyles.primaryBtn, isSubmitting && authStyles.primaryBtnDisabled]}
        onPress={handleRegister}
        disabled={isSubmitting}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="注册账号"
      >
        {isSubmitting ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <Text style={authStyles.primaryBtnText}>注 册</Text>
        )}
      </TouchableOpacity>

      <View style={authStyles.switchRow}>
        <Text style={authStyles.switchPrompt}>已有账号？</Text>
        <TouchableOpacity
          style={authStyles.switchActionBtn}
          onPress={() => router.replace('/login')}
          accessibilityRole="button"
          accessibilityLabel="去登录"
        >
          <Text style={authStyles.switchActionText}>去登录</Text>
        </TouchableOpacity>
      </View>
    </AuthScreenShell>
  );
}

const styles = StyleSheet.create({
  codeBtn: {
    minWidth: 112,
    height: 48,
    paddingHorizontal: 12,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeBtnDisabled: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
  },
  codeBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1890ff',
    fontVariant: ['tabular-nums'],
  },
  codeBtnTextDisabled: {
    color: '#94a3b8',
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  noticeSuccess: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  noticeError: {
    backgroundColor: '#fef2f2',
    borderColor: '#fecaca',
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  noticeTextSuccess: {
    color: '#047857',
  },
  noticeTextError: {
    color: '#dc2626',
  },
});
