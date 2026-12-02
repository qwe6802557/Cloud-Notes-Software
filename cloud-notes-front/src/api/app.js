import request from '@/utils/request';

/**
 * 获取指定平台最新公开客户端安装包信息（免登录，静默容错）
 * @param {'windows'|'android'} platform 目标平台标识
 * @returns {Promise<object|null>}
 */
export const getLatestClientRelease = async platform => {
    try {
        const res = await request({
            url: '/app/check-update',
            method: 'get',
            params: {
                platform,
                currentVersion: '0.0.0',
                buildNumber: 0
            },
            skipErrorToast: true
        });
        return res || null;
    } catch {
        return null;
    }
};
