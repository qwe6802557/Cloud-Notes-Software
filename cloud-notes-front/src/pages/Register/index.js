import React, { useState, useEffect, useRef } from 'react';
import { Form, Input, Button, Row, Col, message } from 'antd';
import { UserOutlined, LockOutlined, SafetyCertificateOutlined, MailOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { register, sendVerificationCode } from '@/api/user';
import AuthSplitShell from '@/components/AuthSplitShell';
import './index.less';

/**
 * 商业双栏注册页（支持用户名、密码确认与 60s 邮箱验证码校验）
 */
const Register = () => {
    const [form] = Form.useForm();
    const [countdown, setCountdown] = useState(0);
    const [sendingCode, setSendingCode] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const redirectTimerRef = useRef(null);
    const navigate = useNavigate();

    useEffect(() => () => {
        if (redirectTimerRef.current) {
            clearTimeout(redirectTimerRef.current);
        }
    }, []);

    const handleSendCode = () => {
        form.validateFields(['email']).then(async values => {
            try {
                setSendingCode(true);
                await sendVerificationCode({ email: values.email });
                setCountdown(60);
                message.success(`验证码已成功发送至邮箱: ${values.email}`);
            } catch {
                message.error('发送验证码失败，请检查网络或稍后重试');
            } finally {
                setSendingCode(false);
            }
        }).catch(() => {});
    };

    const handleRegister = async values => {
        try {
            setSubmitting(true);
            await register({
                username: values.username,
                email: values.email,
                password: values.password,
                confirmPassword: values.confirmPassword,
                verificationCode: values.emailCode
            });
            message.success('注册成功，即将跳转到登录页');
            redirectTimerRef.current = setTimeout(() => navigate('/login'), 1200);
        } catch (error) {
            console.error('注册失败:', error);
        } finally {
            setSubmitting(false);
        }
    };

    useEffect(() => {
        if (countdown <= 0) return undefined;
        const timer = setTimeout(() => setCountdown(c => c - 1), 1000);
        return () => clearTimeout(timer);
    }, [countdown]);

    return (
        <AuthSplitShell
            mode="register"
            title="创建你的知识工作台"
            subtitle="通过邮箱验证极速开启全端同步云笔记。"
            footer={
                <span>
                    已有账号？{' '}
                    <button
                        type="button"
                        className="auth-inline-link"
                        onClick={() => navigate('/login')}
                    >
                        返回账号登录
                    </button>
                </span>
            }
        >
            <Form
                form={form}
                name="register_form"
                layout="vertical"
                requiredMark={false}
                onFinish={handleRegister}
                scrollToFirstError
            >
                <Form.Item
                    name="username"
                    label="用户名"
                    rules={[
                        { required: true, message: '请输入用户名' },
                        { min: 3, message: '用户名至少 3 个字符' },
                        { max: 50, message: '用户名最多 50 个字符' },
                        { pattern: /^[a-zA-Z0-9]+$/, message: '用户名只能包含字母和数字' }
                    ]}
                >
                    <Input
                        prefix={<UserOutlined style={{ color: 'var(--text-muted)' }} />}
                        placeholder="3-50 位英文字母和数字"
                        maxLength={50}
                        size="large"
                    />
                </Form.Item>

                <Form.Item
                    name="email"
                    label="邮箱地址"
                    rules={[
                        { required: true, message: '请输入邮箱' },
                        { type: 'email', message: '请输入有效的邮箱地址' }
                    ]}
                >
                    <Input
                        prefix={<MailOutlined style={{ color: 'var(--text-muted)' }} />}
                        placeholder="name@company.com"
                        size="large"
                    />
                </Form.Item>

                <Form.Item label="邮箱验证码" required>
                    <Row gutter={10}>
                        <Col span={14}>
                            <Form.Item
                                name="emailCode"
                                noStyle
                                rules={[{ required: true, message: '请输入邮箱验证码' }]}
                            >
                                <Input
                                    prefix={<SafetyCertificateOutlined style={{ color: 'var(--text-muted)' }} />}
                                    placeholder="6 位验证码"
                                    size="large"
                                />
                            </Form.Item>
                        </Col>
                        <Col span={10}>
                            <Button
                                className="verification-code-btn"
                                size="large"
                                block
                                loading={sendingCode}
                                disabled={countdown > 0}
                                onClick={handleSendCode}
                            >
                                {countdown > 0 ? `${countdown}s 后重发` : '获取验证码'}
                            </Button>
                        </Col>
                    </Row>
                </Form.Item>

                <Row gutter={12}>
                    <Col span={12}>
                        <Form.Item
                            name="password"
                            label="设置密码"
                            rules={[
                                { required: true, message: '请输入密码' },
                                { min: 6, message: '不少于 6 位' }
                            ]}
                        >
                            <Input.Password
                                prefix={<LockOutlined style={{ color: 'var(--text-muted)' }} />}
                                placeholder="不少于 6 位"
                                size="large"
                            />
                        </Form.Item>
                    </Col>
                    <Col span={12}>
                        <Form.Item
                            name="confirmPassword"
                            label="确认密码"
                            dependencies={['password']}
                            rules={[
                                { required: true, message: '请确认密码' },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        if (!value || getFieldValue('password') === value) {
                                            return Promise.resolve();
                                        }
                                        return Promise.reject(new Error('密码不一致'));
                                    }
                                })
                            ]}
                        >
                            <Input.Password
                                prefix={<LockOutlined style={{ color: 'var(--text-muted)' }} />}
                                placeholder="再次输入"
                                size="large"
                            />
                        </Form.Item>
                    </Col>
                </Row>

                <Form.Item style={{ marginBottom: 0, marginTop: 4 }}>
                    <Button
                        type="primary"
                        htmlType="submit"
                        size="large"
                        block
                        loading={submitting}
                        className="auth-submit-btn"
                    >
                        立即注册
                    </Button>
                </Form.Item>
            </Form>
        </AuthSplitShell>
    );
};

export default Register;
