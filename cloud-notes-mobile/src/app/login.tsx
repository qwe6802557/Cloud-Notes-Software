import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useAuth } from '../context/AuthContext';
import * as authApi from '../api/authApi';
import { CaptchaData } from '../api/types';
import { AuthFormField, AuthScreenShell, authStyles } from '../components/AuthScreenShell';
import {
  FieldErrors,
  LoginFieldName,
  LoginFormValues,
  validateLoginField,
  validateLoginForm,
} from '../utils/authFormValidator';

// 兼容纯 JS 环境的 safe base64 编码器（支持 UTF-8 SVG）
const getCaptchaUri = (data: CaptchaData | null) => {
  if (!data) return undefined;
  if (data.dataUri) return data.dataUri;
  if (!data.svg) return undefined;

  try {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
    const str = unescape(encodeURIComponent(data.svg));
    let output = '';
    for (
      let block = 0, charCode, i = 0, map = chars;
      str.charAt(i | 0) || ((map = '='), i % 1);
      output += map.charAt(63 & (block >> (8 - (i % 1) * 8)))
    ) {
      charCode = str.charCodeAt((i += 3 / 4));
      block = (block << 8) | charCode;
    }
    return `data:image/svg+xml;base64,${output}`;
  } catch {
    return undefined;
  }
};

export default function LoginScreen() {
  const router = useRouter();
  const { login, serverUrl } = useAuth();

  const [values, setValues] = useState<LoginFormValues>({
    account: '',
    password: '',
    captcha: '',
  });
  const [errors, setErrors] = useState<FieldErrors<LoginFieldName>>({});
  const [touched, setTouched] = useState<Partial<Record<LoginFieldName, boolean>>>({});
  const [focusedField, setFocusedField] = useState<LoginFieldName | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const [captchaData, setCaptchaData] = useState<CaptchaData | null>(null);
  const [isLoadingCaptcha, setIsLoadingCaptcha] = useState(false);
  const [captchaLoadError, setCaptchaLoadError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const captchaUri = useMemo(() => getCaptchaUri(captchaData), [captchaData]);

  const fetchCaptcha = useCallback(async () => {
    try {
      setIsLoadingCaptcha(true);
      setCaptchaLoadError(false);
      const res = await authApi.getCaptcha();
      if (res.code === 200 && res.data) {
        setCaptchaData(res.data);
      }
    } catch (e: any) {
      console.warn('Captcha fetch failed:', e.message);
    } finally {
      setIsLoadingCaptcha(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchCaptcha();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchCaptcha, serverUrl]);

  const handleFieldChange = (field: LoginFieldName, text: string) => {
    const nextValues = { ...values, [field]: text };
    setValues(nextValues);
    if (formError) setFormError('');
    if (touched[field]) {
      setErrors(prev => ({
        ...prev,
        [field]: validateLoginField(field, nextValues) || undefined,
      }));
    }
  };

  const handleFieldBlur = (field: LoginFieldName) => {
    setFocusedField(prev => (prev === field ? null : prev));
    setTouched(prev => ({ ...prev, [field]: true }));
    setErrors(prev => ({
      ...prev,
      [field]: validateLoginField(field, values) || undefined,
    }));
  };

  const handleLogin = async () => {
    const validation = validateLoginForm(values);
    setTouched({ account: true, password: true, captcha: true });
    setErrors(validation.errors);
    if (!validation.valid) return;

    try {
      setFormError('');
      setIsSubmitting(true);
      await login(
        values.account.trim(),
        values.password,
        values.captcha.trim(),
        captchaData?.captchaKey
      );
      router.replace('/(tabs)');
    } catch (error: any) {
      setFormError(error?.message || '请核对账号、密码及验证码');
      fetchCaptcha();
      setValues(prev => ({ ...prev, captcha: '' }));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthScreenShell>
      <AuthFormField
        label="账号 / 邮箱"
        icon="person-outline"
        focused={focusedField === 'account'}
        error={errors.account}
        placeholder="请输入用户名或登录邮箱"
        value={values.account}
        onChangeText={text => handleFieldChange('account', text)}
        onFocus={() => setFocusedField('account')}
        onBlur={() => handleFieldBlur('account')}
        autoCapitalize="none"
        autoCorrect={false}
      />

      <AuthFormField
        label="密码"
        icon="lock-closed-outline"
        focused={focusedField === 'password'}
        error={errors.password}
        placeholder="请输入密码"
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
        label="图形验证码"
        icon="shield-checkmark-outline"
        focused={focusedField === 'captcha'}
        error={errors.captcha}
        placeholder="输入右侧字符"
        value={values.captcha}
        onChangeText={text => handleFieldChange('captcha', text)}
        onFocus={() => setFocusedField('captcha')}
        onBlur={() => handleFieldBlur('captcha')}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={6}
        sideAction={
          <TouchableOpacity
            style={styles.captchaBox}
            onPress={fetchCaptcha}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="刷新图形验证码"
          >
            {isLoadingCaptcha ? (
              <ActivityIndicator size="small" color="#1890ff" />
            ) : captchaUri && !captchaLoadError ? (
              <Image
                source={{ uri: captchaUri }}
                style={styles.captchaSvg}
                contentFit="contain"
                onError={() => setCaptchaLoadError(true)}
              />
            ) : (
              <Text style={styles.captchaTip}>点击重试</Text>
            )}
          </TouchableOpacity>
        }
      />

      {formError ? (
        <View style={styles.errorBanner} accessibilityRole="alert">
          <Ionicons name="alert-circle-outline" size={16} color="#dc2626" />
          <Text style={styles.errorBannerText}>{formError}</Text>
        </View>
      ) : null}

      <TouchableOpacity
        style={[authStyles.primaryBtn, isSubmitting && authStyles.primaryBtnDisabled]}
        onPress={handleLogin}
        disabled={isSubmitting}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="登录"
      >
        {isSubmitting ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <Text style={authStyles.primaryBtnText}>登 录</Text>
        )}
      </TouchableOpacity>

      <View style={authStyles.switchRow}>
        <Text style={authStyles.switchPrompt}>还没有账号？</Text>
        <TouchableOpacity
          style={authStyles.switchActionBtn}
          onPress={() => router.push('/register')}
          accessibilityRole="button"
          accessibilityLabel="去注册账号"
        >
          <Text style={authStyles.switchActionText}>立即注册</Text>
        </TouchableOpacity>
      </View>
    </AuthScreenShell>
  );
}

const styles = StyleSheet.create({
  captchaBox: {
    width: 108,
    height: 48,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  captchaSvg: {
    width: '100%',
    height: '100%',
  },
  captchaTip: {
    fontSize: 12,
    color: '#1890ff',
    fontWeight: '500',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    color: '#dc2626',
    lineHeight: 18,
  },
});
