import {
    ALPHA_SLEEP_THRESHOLD,
    buildSimulationGraph,
    buildSemanticConnectedSet,
    isNodeHiddenByFilter,
    shouldSimulationSleep,
    stepForceSimulation
} from '../forceLayout';

describe('KnowledgeGraph forceLayout engine', () => {
    test('buildSimulationGraph links nodes and preserves existing positions', () => {
        const raw = {
            notebooks: [{ id: 'nb1', name: '技术' }],
            nodes: [
                { id: 'n1', title: 'Alpha', notebookId: 'nb1', inDegree: 1, outDegree: 1 },
                { id: 'n2', title: 'Beta', notebookId: 'nb1', inDegree: 1, outDegree: 0 },
                { id: 'n3', title: 'Orphan', notebookId: 'nb1', inDegree: 0, outDegree: 0 }
            ],
            links: [
                { source: 'n1', target: 'n2' },
                { source: 'n1', target: 'missing' }
            ]
        };

        const first = buildSimulationGraph(raw, { width: 1000, height: 800 });
        expect(first.nodes).toHaveLength(3);
        expect(first.links).toHaveLength(1);
        expect(first.nodes[0].radius).toBeGreaterThan(first.nodes[2].radius);

        first.nodes[0].x = 42;
        first.nodes[0].y = -18;
        const second = buildSimulationGraph(raw, { width: 1000, height: 800, existingNodes: first.nodes });
        expect(second.nodes[0].x).toBe(42);
        expect(second.nodes[0].y).toBe(-18);
    });

    test('stepForceSimulation converges below ALPHA_SLEEP_THRESHOLD and allows sleep', () => {
        const nodes = [
            { id: 'n1', x: -10, y: 0, vx: 0, vy: 0, totalDegree: 1 },
            { id: 'n2', x: 10, y: 0, vx: 0, vy: 0, totalDegree: 1 }
        ];
        const links = [{ source: nodes[0], target: nodes[1] }];

        let alpha = 0.2;
        for (let step = 0; step < 500 && alpha > ALPHA_SLEEP_THRESHOLD; step += 1) {
            alpha = stepForceSimulation({
                visibleNodes: nodes,
                links,
                semanticLinks: [],
                semanticGravityEnabled: false,
                repulsion: 180,
                linkDistance: 120,
                alpha
            });
        }

        expect(alpha).toBeLessThanOrEqual(ALPHA_SLEEP_THRESHOLD);
        expect(shouldSimulationSleep({ alpha, isDraggingNode: false, isDraggingCanvas: false })).toBe(true);
        expect(shouldSimulationSleep({ alpha, isDraggingNode: true, isDraggingCanvas: false })).toBe(false);
        expect(Math.hypot(nodes[1].x - nodes[0].x, nodes[1].y - nodes[0].y)).toBeGreaterThan(20);
    });

    test('dragged node remains pinned during force step', () => {
        const pinned = { id: 'n1', x: 100, y: 200, vx: 0, vy: 0, totalDegree: 1 };
        const free = { id: 'n2', x: 110, y: 200, vx: 0, vy: 0, totalDegree: 1 };
        stepForceSimulation({
            visibleNodes: [pinned, free],
            links: [{ source: pinned, target: free }],
            semanticLinks: [],
            semanticGravityEnabled: false,
            repulsion: 180,
            linkDistance: 120,
            alpha: 0.8,
            dragNode: pinned
        });

        expect(pinned.x).toBe(100);
        expect(pinned.y).toBe(200);
        expect(free.x).not.toBe(110);
    });

    test('isNodeHiddenByFilter keeps focus nodes and semantically connected nodes visible', () => {
        const orphan = { id: 'o1', totalDegree: 0 };
        const semanticOrphan = { id: 'o2', totalDegree: 0 };
        const semanticSet = buildSemanticConnectedSet(
            [{ source: { id: 'n1' }, target: { id: 'o2' } }],
            true
        );

        expect(isNodeHiddenByFilter(orphan, {
            hideOrphans: true,
            focusNoteId: null,
            semanticGravityEnabled: true,
            semanticConnectedSet: semanticSet
        })).toBe(true);

        expect(isNodeHiddenByFilter(orphan, {
            hideOrphans: true,
            focusNoteId: 'o1',
            semanticGravityEnabled: true,
            semanticConnectedSet: semanticSet
        })).toBe(false);

        expect(isNodeHiddenByFilter(semanticOrphan, {
            hideOrphans: true,
            focusNoteId: null,
            semanticGravityEnabled: true,
            semanticConnectedSet: semanticSet
        })).toBe(false);
    });
});
