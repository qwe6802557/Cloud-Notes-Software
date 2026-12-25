const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const ragGraphPath = path.resolve(
  __dirname,
  '..',
  'src',
  'components',
  'rag',
  'ragGraphHelper.ts'
);
const { buildGalaxySubgraph } = loadFreshTsModule(ragGraphPath);

describe('ragGraphHelper 局部知识星系子图组装测试', () => {
  it('空节点输入返回空星系结构', () => {
    const res = buildGalaxySubgraph({
      rawNodes: [],
      explicitRawLinks: [],
      semanticRawLinks: [],
    });
    assert.equal(res.focusId, '');
    assert.deepEqual(res.nodes, []);
    assert.deepEqual(res.links, []);
  });

  it('优先选取最高连接度枢纽节点，并限制显式边上限 4、总邻居上限 6 且按语义相似度排序', () => {
    const rawNodes = Array.from({ length: 9 }, (_, i) => ({
      id: `n${i}`,
      title: `节点${i}`,
      totalDegree: i === 2 ? 10 : 1,
    }));

    const explicitRawLinks = [
      { source: 'n2', target: 'n0' },
      { source: 'n2', target: 'n1' },
      { source: 'n3', target: 'n2' },
      { source: 'n2', target: 'n4' },
      { source: 'n2', target: 'n5' },
    ];

    const semanticRawLinks = [
      { source: 'n2', target: 'n6', similarity: 0.72 },
      { source: 'n2', target: 'n7', similarity: 0.91 },
      { source: 'n2', target: 'n8', similarity: 0.85 },
      { source: 'n2', target: 'n0', similarity: 0.99 },
    ];

    const res = buildGalaxySubgraph({
      rawNodes,
      explicitRawLinks,
      semanticRawLinks,
    });

    assert.equal(res.focusId, 'n2');
    assert.equal(res.nodes.length, 7);
    const explicitLinks = res.links.filter(l => l.kind === 'explicit');
    const semanticLinks = res.links.filter(l => l.kind === 'semantic');
    assert.equal(explicitLinks.length, 4);
    assert.equal(semanticLinks.length, 2);
    assert.deepEqual(
      semanticLinks.map(l => l.target),
      ['n7', 'n8']
    );
  });

  it('无任何显式或语义边时自动选取最多 5 个邻近节点防止空白画布', () => {
    const rawNodes = Array.from({ length: 7 }, (_, i) => ({
      id: `doc-${i}`,
      title: `文档 ${i}`,
    }));

    const res = buildGalaxySubgraph({
      rawNodes,
      explicitRawLinks: [],
      semanticRawLinks: [],
      overrideFocusId: 'doc-3',
    });

    assert.equal(res.focusId, 'doc-3');
    assert.equal(res.nodes.length, 6);
    assert.equal(res.links.length, 5);
    assert.equal(res.links.every(l => l.kind === 'semantic'), true);
  });
});
