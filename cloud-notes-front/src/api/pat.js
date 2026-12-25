import request from '@/utils/request';

/**
 * 获取当前用户已签发的个人访问令牌列表（仅返回脱敏元信息）
 */
export const listPersonalTokens = () => request({
    url: '/auth/tokens',
    method: 'get'
});

/**
 * 签发个人访问令牌（明文仅本次返回）
 */
export const createPersonalToken = data => request({
    url: '/auth/tokens',
    method: 'post',
    data
});

/**
 * 吊销指定个人访问令牌
 */
export const revokePersonalToken = tokenId => request({
    url: `/auth/tokens/${tokenId}`,
    method: 'delete'
});
