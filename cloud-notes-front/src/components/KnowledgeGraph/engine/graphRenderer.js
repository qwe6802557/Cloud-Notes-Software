/**
 * 将当前知识网络状态渲染到 2D Canvas（支持 DPR 缩放、语义虚线、三层节点视觉与 LOD 标签）
 */
export function renderGraphCanvas({
    canvas,
    ctx,
    visibleNodes,
    links,
    semanticLinks,
    semanticConnectedSet,
    semanticGravityEnabled,
    transform,
    hoverNode,
    focusNoteId,
    showLabels,
    isDark
}) {
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    ctx.save();
    ctx.translate(transform.x, transform.y);
    ctx.scale(transform.scale, transform.scale);

    const connectedNodeIds = new Set();
    if (hoverNode) {
        connectedNodeIds.add(hoverNode.id);
        links.forEach(link => {
            if (link.source.id === hoverNode.id) connectedNodeIds.add(link.target.id);
            if (link.target.id === hoverNode.id) connectedNodeIds.add(link.source.id);
        });
        if (semanticGravityEnabled && semanticLinks.length > 0) {
            semanticLinks.forEach(link => {
                if (link.source.id === hoverNode.id) connectedNodeIds.add(link.target.id);
                if (link.target.id === hoverNode.id) connectedNodeIds.add(link.source.id);
            });
        }
    }

    if (semanticGravityEnabled && semanticLinks.length > 0) {
        const semanticStroke = isDark ? '#2dd4bf' : '#0f766e';
        ctx.save();
        ctx.setLineDash([4.5 / transform.scale, 4 / transform.scale]);
        for (let i = 0; i < semanticLinks.length; i += 1) {
            const { source, target, similarity = 0.72 } = semanticLinks[i];
            const isHighlighted = hoverNode && (source.id === hoverNode.id || target.id === hoverNode.id);

            ctx.beginPath();
            ctx.moveTo(source.x, source.y);
            ctx.lineTo(target.x, target.y);

            if (isHighlighted) {
                ctx.strokeStyle = semanticStroke;
                ctx.lineWidth = 2.0 / transform.scale;
                ctx.globalAlpha = 0.95;
            } else if (hoverNode) {
                ctx.strokeStyle = semanticStroke;
                ctx.lineWidth = 1.0 / transform.scale;
                ctx.globalAlpha = 0.12;
            } else {
                ctx.strokeStyle = semanticStroke;
                ctx.lineWidth = 1.25 / transform.scale;
                ctx.globalAlpha = Math.min(0.68, Math.max(0.24, (similarity - 0.5) * 1.25));
            }
            ctx.stroke();
        }
        ctx.restore();
    }

    for (let i = 0; i < links.length; i += 1) {
        const { source, target } = links[i];
        const isHighlighted = hoverNode && (source.id === hoverNode.id || target.id === hoverNode.id);

        ctx.beginPath();
        ctx.moveTo(source.x, source.y);
        ctx.lineTo(target.x, target.y);

        if (isHighlighted) {
            ctx.strokeStyle = isDark ? '#38bdf8' : '#0958d9';
            ctx.lineWidth = 2.2 / transform.scale;
            ctx.globalAlpha = 0.95;
        } else if (hoverNode) {
            ctx.strokeStyle = isDark ? '#475569' : '#cbd5e1';
            ctx.lineWidth = 1 / transform.scale;
            ctx.globalAlpha = 0.16;
        } else {
            ctx.strokeStyle = isDark ? '#64748b' : '#94a3b8';
            ctx.lineWidth = 1.25 / transform.scale;
            ctx.globalAlpha = 0.5;
        }
        ctx.stroke();
    }
    ctx.globalAlpha = 1.0;

    for (let i = 0; i < visibleNodes.length; i += 1) {
        const node = visibleNodes[i];
        const isHovered = hoverNode && hoverNode.id === node.id;
        const isConnected = hoverNode && connectedNodeIds.has(node.id);
        const isFocus = node.id === focusNoteId;
        const isHub = node.totalDegree >= 2 || isFocus;
        const isLinkedSatellite = !isHub && (node.totalDegree === 1 || semanticConnectedSet.has(node.id));
        const baseColor = node.notebookColor || '#0958d9';

        ctx.save();
        ctx.translate(node.x, node.y);

        let radius = node.radius;
        if (isHovered) radius += 3.5;
        if (isFocus) radius += 2;

        if (isHovered || isFocus) {
            ctx.beginPath();
            ctx.arc(0, 0, radius + 6, 0, Math.PI * 2);
            ctx.fillStyle = isFocus
                ? 'rgba(217, 119, 6, 0.24)'
                : (isDark ? 'rgba(56, 189, 248, 0.22)' : 'rgba(9, 88, 217, 0.16)');
            ctx.fill();
        }

        if (hoverNode && !isConnected) {
            ctx.globalAlpha = 0.18;
        } else if (!isHub && !isLinkedSatellite) {
            ctx.globalAlpha = isDark ? 0.55 : 0.65;
        }

        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);

        if (isHub || isHovered) {
            ctx.fillStyle = baseColor;
            ctx.fill();
            ctx.lineWidth = 2 / transform.scale;
            ctx.strokeStyle = isFocus ? '#d97706' : (isDark ? '#0f172a' : '#ffffff');
            ctx.stroke();
        } else if (isLinkedSatellite) {
            ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
            ctx.fill();
            ctx.lineWidth = 1.8 / transform.scale;
            ctx.strokeStyle = baseColor;
            ctx.stroke();
        } else {
            ctx.fillStyle = isDark ? '#1e293b' : '#ffffff';
            ctx.fill();
            ctx.lineWidth = 1.25 / transform.scale;
            ctx.strokeStyle = baseColor;
            ctx.stroke();
        }

        let shouldDrawLabel = false;
        let isFullText = false;

        if (showLabels) {
            if (hoverNode) {
                if (isHovered || isConnected || isFocus) {
                    shouldDrawLabel = true;
                    isFullText = isHovered;
                }
            } else if (isFocus) {
                shouldDrawLabel = true;
                isFullText = true;
            } else if (isHub && transform.scale >= 0.65) {
                shouldDrawLabel = true;
            } else if (isLinkedSatellite && transform.scale >= 0.95) {
                shouldDrawLabel = true;
            } else if (transform.scale >= 1.8 || (transform.scale >= 1.1 && visibleNodes.length <= 45)) {
                shouldDrawLabel = true;
            }
        }

        if (shouldDrawLabel) {
            const rawTitle = node.title || '未命名';
            const label = isFullText || rawTitle.length <= 12
                ? rawTitle
                : `${rawTitle.slice(0, 10)}...`;

            const fontSize = Math.max(10.5, 12 / Math.min(1.4, Math.max(0.85, transform.scale)));
            ctx.font = `${isHovered || isHub ? 600 : 500} ${fontSize}px "Plus Jakarta Sans", "Noto Sans SC", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';

            const textY = radius + 5;
            const textW = ctx.measureText(label).width;
            const padX = 6;
            const padY = 2.5;
            const textH = fontSize + 2;

            if (isHovered) {
                ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
                ctx.beginPath();
                ctx.roundRect(-textW / 2 - padX, textY - padY, textW + padX * 2, textH + padY * 2, 4);
                ctx.fill();
                ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
                ctx.fillText(label, 0, textY);
            } else if (isConnected || isFocus) {
                ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(235, 241, 255, 0.96)';
                ctx.strokeStyle = isDark ? '#38bdf8' : '#93c5fd';
                ctx.lineWidth = 1 / transform.scale;
                ctx.beginPath();
                ctx.roundRect(-textW / 2 - padX, textY - padY, textW + padX * 2, textH + padY * 2, 4);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = isDark ? '#7dd3fc' : '#0958d9';
                ctx.fillText(label, 0, textY);
            } else {
                ctx.strokeStyle = isDark ? 'rgba(11, 17, 32, 0.92)' : 'rgba(248, 250, 252, 0.96)';
                ctx.lineWidth = 3 / transform.scale;
                ctx.strokeText(label, 0, textY);
                ctx.fillStyle = isDark ? '#e2e8f0' : '#1e293b';
                ctx.fillText(label, 0, textY);
            }
        }

        ctx.restore();
    }

    ctx.restore();
    ctx.restore();
}
