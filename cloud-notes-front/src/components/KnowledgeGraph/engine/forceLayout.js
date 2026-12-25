import { buildNotebookColorPalette, normalizeNodeDegrees } from '../graphPalette';

export const ALPHA_SLEEP_THRESHOLD = 0.005;
export const ALPHA_DECAY_FACTOR = 0.992;

/**
 * 构建带初始环形布局与度数分层的模拟节点与显式连线
 */
export function buildSimulationGraph(rawData, { width = 800, height = 600, existingNodes = [] } = {}) {
    const safeData = rawData || { nodes: [], links: [], notebooks: [] };
    const { notebooks: normalizedNotebooks, colorMap } = buildNotebookColorPalette(safeData.notebooks);

    const existingMap = new Map();
    existingNodes.forEach(n => {
        existingMap.set(n.id, { x: n.x, y: n.y, vx: n.vx, vy: n.vy });
    });

    const rawNodes = safeData.nodes || [];
    const nodes = rawNodes.map((node, index) => {
        const existing = existingMap.get(node.id);
        const { inDegree, outDegree, totalDegree } = normalizeNodeDegrees(node);
        const angle = (index / Math.max(1, rawNodes.length)) * Math.PI * 2;
        const baseSpread = Math.min(width, height) * (totalDegree > 0 ? 0.24 : 0.4);
        const spreadRadius = (totalDegree > 0 ? 36 : 90) + Math.random() * baseSpread;

        const nodeRadius = totalDegree >= 2
            ? Math.min(20, 10 + Math.sqrt(totalDegree) * 3.2)
            : (totalDegree === 1 ? 8 : 5.5);

        const resolvedColor = colorMap.get(node.notebookId) || node.notebookColor || '#0958d9';

        return {
            ...node,
            inDegree,
            outDegree,
            totalDegree,
            notebookColor: resolvedColor,
            radius: nodeRadius,
            x: existing ? existing.x : Math.cos(angle) * spreadRadius,
            y: existing ? existing.y : Math.sin(angle) * spreadRadius,
            vx: existing ? existing.vx * 0.5 : (Math.random() - 0.5) * 2,
            vy: existing ? existing.vy * 0.5 : (Math.random() - 0.5) * 2
        };
    });

    const nodeById = new Map();
    nodes.forEach(n => nodeById.set(n.id, n));

    const links = (safeData.links || [])
        .map(link => {
            const sourceNode = nodeById.get(link.source);
            const targetNode = nodeById.get(link.target);
            if (!sourceNode || !targetNode) return null;
            return { source: sourceNode, target: targetNode };
        })
        .filter(Boolean);

    return {
        nodes,
        links,
        notebooks: normalizedNotebooks
    };
}

/**
 * 收集存在语义引力连线的节点集合，供孤岛筛选与节点视觉分级复用
 */
export function buildSemanticConnectedSet(semanticLinks, semanticGravityEnabled) {
    const connected = new Set();
    if (!semanticGravityEnabled || !Array.isArray(semanticLinks) || semanticLinks.length === 0) {
        return connected;
    }
    for (let i = 0; i < semanticLinks.length; i += 1) {
        connected.add(semanticLinks[i].source.id);
        connected.add(semanticLinks[i].target.id);
    }
    return connected;
}

/**
 * 判断节点在当前孤岛过滤条件下是否隐藏
 */
export function isNodeHiddenByFilter(node, { hideOrphans, focusNoteId, semanticGravityEnabled, semanticConnectedSet }) {
    if (!hideOrphans) return false;
    if (node.id === focusNoteId) return false;
    if (node.totalDegree > 0) return false;
    if (semanticGravityEnabled && semanticConnectedSet.has(node.id)) return false;
    return true;
}

/**
 * 判定当前物理引擎是否已收敛且无交互动作，可进入零消耗休眠
 */
export function shouldSimulationSleep({ alpha, isDraggingNode, isDraggingCanvas }) {
    return alpha <= ALPHA_SLEEP_THRESHOLD && !isDraggingNode && !isDraggingCanvas;
}

/**
 * 执行单帧力导向物理步进，返回衰减后的下一帧能量值 alpha
 */
export function stepForceSimulation({
    visibleNodes,
    links,
    semanticLinks,
    semanticGravityEnabled,
    repulsion,
    linkDistance,
    alpha,
    dragNode = null
}) {
    if (alpha <= ALPHA_SLEEP_THRESHOLD) {
        return alpha;
    }

    const kRepulsion = repulsion * 20;
    const kSpring = 0.04;
    const damping = 0.88;

    for (let i = 0; i < visibleNodes.length; i += 1) {
        const n1 = visibleNodes[i];
        for (let j = i + 1; j < visibleNodes.length; j += 1) {
            const n2 = visibleNodes[j];
            const dx = n2.x - n1.x;
            const dy = n2.y - n1.y;
            const distSq = dx * dx + dy * dy + 100;
            const dist = Math.sqrt(distSq);

            const force = (kRepulsion / distSq) * alpha;
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;

            if (n1 !== dragNode) {
                n1.vx -= fx;
                n1.vy -= fy;
            }
            if (n2 !== dragNode) {
                n2.vx += fx;
                n2.vy += fy;
            }
        }
    }

    for (let i = 0; i < links.length; i += 1) {
        const { source, target } = links[i];
        const dx = target.x - source.x;
        const dy = target.y - source.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;

        const force = (dist - linkDistance) * kSpring * alpha;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        if (source !== dragNode) {
            source.vx += fx;
            source.vy += fy;
        }
        if (target !== dragNode) {
            target.vx -= fx;
            target.vy -= fy;
        }
    }

    if (semanticGravityEnabled && semanticLinks.length > 0) {
        const kSemanticSpring = 0.022;
        for (let i = 0; i < semanticLinks.length; i += 1) {
            const { source, target, similarity = 0.72 } = semanticLinks[i];
            const dx = target.x - source.x;
            const dy = target.y - source.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;

            const idealDist = linkDistance * (1.15 - Math.min(similarity, 0.95) * 0.45);
            const force = (dist - idealDist) * kSemanticSpring * alpha;
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;

            if (source !== dragNode) {
                source.vx += fx;
                source.vy += fy;
            }
            if (target !== dragNode) {
                target.vx -= fx;
                target.vy -= fy;
            }
        }
    }

    for (let i = 0; i < visibleNodes.length; i += 1) {
        const node = visibleNodes[i];
        if (node === dragNode) continue;

        node.vx += (0 - node.x) * 0.0022 * alpha;
        node.vy += (0 - node.y) * 0.0022 * alpha;

        node.vx *= damping;
        node.vy *= damping;

        node.x += node.vx;
        node.y += node.vy;
    }

    return alpha * ALPHA_DECAY_FACTOR;
}
