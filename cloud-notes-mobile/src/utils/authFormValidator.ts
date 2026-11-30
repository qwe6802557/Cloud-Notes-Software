/**
 * 移动端认证表单校验工具（与后端 validator.js 规则保持严格一致）
 */

export type LoginFieldName = 'account' | 'password' | 'captcha';

export interface LoginFormValues {
  account: string;
  password: string;
  captcha: string;
}

export type RegisterFieldName =
  | 'username'
  | 'password'
  | 'confirmPassword'
  | 'email'
  | 'verificationCode';

export interface RegisterFormValues {
  username: string;
  password: string;
  confirmPassword: string;
  email: string;
  verificationCode: string;
}

export type FieldErrors<T extends string> = Partial<Record<T, string>>;

const USERNAME_PATTERN = /^[a-zA-Z0-9]{3,50}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VERIFY_CODE_PATTERN = /^\d{6}$/;

/**
 * 校验单个登录字段，返回空字符串表示通过
 */
export function validateLoginField(field: LoginFieldName, values: LoginFormValues): string {
  if (field === 'account') {
    return values.account.trim() ? '' : '请输入用户名或登录邮箱';
  }
  if (field === 'password') {
    if (!values.password) return '请输入密码';
    return values.password.length >= 6 ? '' : '密码长度至少为 6 位';
  }
  if (field === 'captcha') {
    const code = values.captcha.trim();
    if (!code) return '请输入图形验证码';
    return code.length === 4 ? '' : '请输入 4 位图形验证码';
  }
  return '';
}

/**
 * 全量校验登录表单
 */
export function validateLoginForm(values: LoginFormValues): {
  valid: boolean;
  errors: FieldErrors<LoginFieldName>;
} {
  const fields: LoginFieldName[] = ['account', 'password', 'captcha'];
  const errors: FieldErrors<LoginFieldName> = {};

  for (const field of fields) {
    const err = validateLoginField(field, values);
    if (err) errors[field] = err;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * 单独校验发送邮箱验证码前的邮箱格式
 */
export function validateEmailForCode(email: string): string {
  const trimmed = email.trim();
  if (!trimmed) return '请先输入注册邮箱';
  return EMAIL_PATTERN.test(trimmed) ? '' : '请输入有效的邮箱地址';
}

/**
 * 校验单个注册字段，返回空字符串表示通过
 */
export function validateRegisterField(field: RegisterFieldName, values: RegisterFormValues): string {
  if (field === 'username') {
    const trimmed = values.username.trim();
    if (!trimmed) return '请输入用户名';
    if (!/^[a-zA-Z0-9]+$/.test(trimmed)) return '用户名只能包含字母和数字';
    if (!USERNAME_PATTERN.test(trimmed)) return '用户名需为 3 到 50 位字符';
    return '';
  }

  if (field === 'password') {
    if (!values.password) return '请输入密码';
    return values.password.length >= 6 ? '' : '密码长度不能少于 6 位';
  }

  if (field === 'confirmPassword') {
    if (!values.confirmPassword) return '请再次输入密码确认';
    return values.confirmPassword === values.password ? '' : '两次输入的密码不一致';
  }

  if (field === 'email') {
    const trimmed = values.email.trim();
    if (!trimmed) return '请输入邮箱地址';
    return EMAIL_PATTERN.test(trimmed) ? '' : '请输入有效的邮箱地址';
  }

  if (field === 'verificationCode') {
    const trimmed = values.verificationCode.trim();
    if (!trimmed) return '请输入邮箱验证码';
    return VERIFY_CODE_PATTERN.test(trimmed) ? '' : '验证码必须为 6 位数字';
  }

  return '';
}

/**
 * 全量校验注册表单
 */
export function validateRegisterForm(values: RegisterFormValues): {
  valid: boolean;
  errors: FieldErrors<RegisterFieldName>;
} {
  const fields: RegisterFieldName[] = [
    'username',
    'password',
    'confirmPassword',
    'email',
    'verificationCode',
  ];
  const errors: FieldErrors<RegisterFieldName> = {};

  for (const field of fields) {
    const err = validateRegisterField(field, values);
    if (err) errors[field] = err;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
