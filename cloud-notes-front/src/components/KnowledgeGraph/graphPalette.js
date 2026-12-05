/**
 * 知识网络图谱调色板与节点度量归一化工具
 * 严格遵循 Daylight Editorial / Slate Dark 设计宪法（零紫色、零纯黑）
 */

// 8 组高区分度建筑级调色板，解决多笔记本默认色同为蓝色的问题
export const GRAPH_NOTEBOOK_PALETTE = [
    '#0958d9', // 品牌钴蓝
    '#0f766e', // 深青语义色
    '#d97706', // 琥珀金
    '#059669', // 翠绿
    '#0284c7', // 钢青蓝
    '#dc2626', // 绯红
    '#475569', // 岩板灰
    '#0d9488'  // 碧青
];

// 视为“未自定义默认色”的色值集合
const DEFAULT_BLUE_COLORS = new Set([
    '',
    '#3b82f6',
    '#1890ff',
    '#1677ff',
    '#2563eb'
]);

/**
 * 为笔记本列表分配高区分度颜色，避免所有笔记本均退化为同色蓝点
 * @param {Array} notebooks 后端返回的笔记本列表
 * @returns {{ notebooks: Array, colorMap: Map<string, string> }}
 */
export const buildNotebookColorPalette = (notebooks = []) => {
    const colorMap = new Map();
    let paletteIndex = 0;

    const normalized = (notebooks || []).map(nb => {
        const rawColor = (nb.color || '').trim().toLowerCase();
        const isDefaultColor = DEFAULT_BLUE_COLORS.has(rawColor);
        const resolvedColor = isDefaultColor
            ? GRAPH_NOTEBOOK_PALETTE[paletteIndex++ % GRAPH_NOTEBOOK_PALETTE.length]
            : nb.color;

        colorMap.set(nb.id, resolvedColor);
        return {
            ...nb,
            color: resolvedColor
        };
    });

    return { notebooks: normalized, colorMap };
};

/**
 * 归一化节点入链、出链与总度数，兼容后端 backlinkCount/outlinkCount 与历史 inDegree/outDegree
 * @param {object} node 原始节点
 * @returns {{ inDegree: number, outDegree: number, totalDegree: number }}
 */
export const normalizeNodeDegrees = node => {
    const inDegree = Number(node?.backlinkCount ?? node?.inDegree ?? 0);
    const outDegree = Number(node?.outlinkCount ?? node?.outDegree ?? 0);
    const totalDegree = Number(node?.totalDegree ?? (inDegree + outDegree));
    return { inDegree, outDegree, totalDegree };
};

/**
 * 统计指定节点当前参与的语义引力连线数
 * @param {string} nodeId 节点 ID
 * @param {Array} semanticLinks 语义连线集合
 * @returns {number}
 */
export const countNodeSemanticLinks = (nodeId, semanticLinks = []) => {
    if (!nodeId || !Array.isArray(semanticLinks) || semanticLinks.length === 0) {
        return 0;
    }
    let count = 0;
    for (let i = 0; i < semanticLinks.length; i++) {
        const edge = semanticLinks[i];
        const srcId = edge.source?.id || edge.source;
        const tgtId = edge.target?.id || edge.target;
        if (srcId === nodeId || tgtId === nodeId) {
            count += 1;
        }
    }
    return count;
};
