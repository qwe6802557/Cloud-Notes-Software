import React from 'react';
import './index.less';

export const ICP_LICENSE_NUMBER = '蜀ICP备2026054363号-1';
export const ICP_OFFICIAL_URL = 'https://beian.miit.gov.cn/';

/**
 * 工信部 ICP 备案号合规外链
 *
 * @param {object} props
 * @param {string} [props.className] 附加样式类名
 */
const SiteIcpLink = ({ className = '' }) => (
    <a
        href={ICP_OFFICIAL_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={className ? `site-icp-link ${className}` : 'site-icp-link'}
    >
        {ICP_LICENSE_NUMBER}
    </a>
);

export default SiteIcpLink;
