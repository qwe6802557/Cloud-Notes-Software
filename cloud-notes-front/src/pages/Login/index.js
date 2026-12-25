import React, { useState, useEffect, useCallback } from 'react';
import { Form, Input, Button, Checkbox, message, Row, Col, Spin } from 'antd';
import { UserOutlined, LockOutlined, SafetyCertificateOutlined, ReloadOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { login, getCaptcha } from '@/api/user';
import { setToken, setUser } from '@/utils/auth';
import { prepareSessionForUser } from '@/utils/sessionCleanup';
import syncManager from '@/utils/storage/syncManager';
import AuthSplitShell from '@/components/AuthSplitShell';
import './index.less';

/**
 * 商业双栏登录页（支持账号/邮箱 + 密码 + 4 位图形 SVG 验证码与会话隔离）
 */
const Login = () => {
    const [form] = Form.useForm();
    const navigate = useNavigate();
    const location = useLocation();

    // 优先读取 URL 查询参数中的 redirect 回跳目标，其次读取 routerGuard 的 state.from，保底跳转根路径 '/'
    const getTargetRedirectPath = useCallback(() => {
        const rawBasename = (process.env.REACT_APP_ROUTER_URL || '').trim().replace(/^\/+|\/+$/g, '');
        const params = new URLSearchParams(location.search);
        let redirectParam = params.get('redirect');

        if (redirectParam && redirectParam.startsWith('/') && !redirectParam.startsWith('//')) {
            if (rawBasename) {
                const basePrefix = `/${rawBasename}`;
                if (redirectParam.startsWith(basePrefix)) {
                    redirectParam = redirectParam.slice(basePrefix.length) || '/';
                    if (!redirectParam.startsWith('/')) {
                        redirectParam = `/${redirectParam}`;
                    }
                }
            }
            return redirectParam;
        }

        return location.state?.from?.pathname || '/';
    }, [location.search, location.state]);

    const from = getTargetRedirectPath();

    const [captchaSvg, setCaptchaSvg] = useState('');
    const [captchaKey, setCaptchaKey] = useState('');
    const [captchaLoading, setCaptchaLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const fetchCaptcha = useCallback(async () => {
        try {
            setCaptchaLoading(true);
            const res = await getCaptcha();
            if (res?.captchaKey && res?.svg) {
                setCaptchaKey(res.captchaKey);
                setCaptchaSvg(res.svg);
            }
        } catch {
            message.error('获取验证码失败，请点击刷新');
        } finally {
            setCaptchaLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchCaptcha();
    }, [fetchCaptcha]);

    const handleLogin = async values => {
        if (!captchaKey) {
            message.warning('验证码加载中，请稍候');
            fetchCaptcha();
            return;
        }

        try {
            setSubmitting(true);
            const result = await login({
                account: values.account,
                password: values.password,
                captcha: values.captcha,
                captchaKey
            });
            await prepareSessionForUser(result.user);
            setToken(result.token);
            setUser(result.user);
            syncManager.resetSession({ rebootstrap: true });
            message.success('登录成功');
            navigate(from, { replace: true });
        } catch (error) {
            console.error('登录失败:', error);
            form.setFieldsValue({ captcha: '' });
            fetchCaptcha();
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <AuthSplitShell
            mode="login"
            title="欢迎回到工作台"
            subtitle="输入您的账号凭据以同步云端笔记与安全箱。"
            footer={
                <span>
                    首次使用？切换至{' '}
                    <button
                        type="button"
                        className="auth-inline-link"
                        onClick={() => navigate('/register')}
                    >
                        注册新账号
                    </button>
                    （支持邮箱验证码极速注册）
                </span>
            }
        >
            <Form
                form={form}
                name="account_login"
                layout="vertical"
                requiredMark={false}
                onFinish={handleLogin}
                initialValues={{ remember: true }}
                validateTrigger="onBlur"
            >
                <Form.Item
                    name="account"
                    label="用户名或邮箱"
                    rules={[{ required: true, message: '请输入用户名或邮箱' }]}
                >
                    <Input
                        prefix={<UserOutlined style={{ color: 'var(--text-muted)' }} />}
                        placeholder="name@company.com"
                        size="large"
                    />
                </Form.Item>

                <Form.Item
                    name="password"
                    label="登录密码"
                    rules={[{ required: true, message: '请输入登录密码' }]}
                >
                    <Input.Password
                        prefix={<LockOutlined style={{ color: 'var(--text-muted)' }} />}
                        placeholder="请输入登录密码"
                        size="large"
                    />
                </Form.Item>

                <Form.Item
                    label="图形验证码"
                    className="captcha-form-item"
                >
                    <Row gutter={10} align="top">
                        <Col span={13}>
                            <Form.Item
                                name="captcha"
                                noStyle
                                rules={[
                                    { required: true, message: '请输入图形验证码' },
                                    { len: 4, message: '验证码为 4 位字符' }
                                ]}
                            >
                                <Input
                                    prefix={<SafetyCertificateOutlined />}
                                    placeholder="4 位字符"
                                    size="large"
                                    maxLength={4}
                                    autoComplete="off"
                                />
                            </Form.Item>
                        </Col>
                        <Col span={11}>
                            <div
                                className="captcha-img-box"
                                onClick={fetchCaptcha}
                                role="button"
                                tabIndex={0}
                                onKeyDown={e => e.key === 'Enter' && fetchCaptcha()}
                                title="看不清？点击换一张"
                            >
                                {captchaLoading ? (
                                    <Spin size="small" />
                                ) : captchaSvg ? (
                                    <div className="captcha-svg">
                                        <img
                                            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(captchaSvg)}`}
                                            alt="图形验证码"
                                            style={{ width: '100%', height: '100%', display: 'block' }}
                                        />
                                    </div>
                                ) : (
                                    <span className="captcha-refresh-text">点击获取</span>
                                )}
                                <ReloadOutlined className="captcha-reload-icon" />
                            </div>
                            <div className="captcha-hint-row">
                                <button
                                    type="button"
                                    className="captcha-hint-btn"
                                    onClick={fetchCaptcha}
                                >
                                    点击右侧图片换一张
                                </button>
                            </div>
                        </Col>
                    </Row>
                </Form.Item>

                <div className="login-aux-row">
                    <Form.Item name="remember" valuePropName="checked" noStyle>
                        <Checkbox>记住登录状态</Checkbox>
                    </Form.Item>
                    <button
                        type="button"
                        className="login-form-forgot"
                        onClick={() => message.info('如需重置密码，请通过已绑定邮箱联系管理员处理')}
                    >
                        忘记密码？
                    </button>
                </div>

                <Form.Item style={{ marginBottom: 0 }}>
                    <Button
                        type="primary"
                        htmlType="submit"
                        size="large"
                        block
                        loading={submitting}
                        className="auth-submit-btn"
                    >
                        登录工作台
                    </Button>
                </Form.Item>
            </Form>
        </AuthSplitShell>
    );
};

export default Login;
