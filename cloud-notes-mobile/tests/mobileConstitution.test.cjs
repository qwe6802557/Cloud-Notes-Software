const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const srcDir = path.resolve(__dirname, '..', 'src');

function walkSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const allSrcFiles = walkSourceFiles(srcDir);

describe('cloud-notes-mobile 架构宪章与代码卫生防回退守卫', () => {
  it('不存在 >= 1000 行的非测试巨型源文件', () => {
    const oversized = [];
    for (const file of allSrcFiles) {
      const lineCount = fs.readFileSync(file, 'utf8').split(/\r?\n/).length;
      if (lineCount >= 1000) {
        oversized.push(`${path.relative(srcDir, file)} (${lineCount}L)`);
      }
    }
    assert.deepEqual(oversized, []);
  });

  it('源码中不存在序号化步骤注释与禁止色值 (#000000 / #7c3aed)', () => {
    const stepRegex = /(?:\/\/|\/\*|\{\/\*)\s*(?:第[一二三四五六七八九十\d]+步|Step\s*\d+|\d+[.、]\s)/;
    const stepViolations = [];
    const colorViolations = [];

    for (const file of allSrcFiles) {
      const rel = path.relative(srcDir, file);
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (stepRegex.test(line)) {
          stepViolations.push(`${rel}:${idx + 1}`);
        }
        if (/#000000|#7c3aed/i.test(line)) {
          colorViolations.push(`${rel}:${idx + 1}`);
        }
      });
    }

    assert.deepEqual(stepViolations, []);
    assert.deepEqual(colorViolations, []);
  });

  it('源码中不存在原始 UI Emoji 与模块级静态 Dimensions.get 尺寸锁死', () => {
    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const emojiViolations = [];
    const dimViolations = [];

    for (const file of allSrcFiles) {
      const rel = path.relative(srcDir, file);
      const content = fs.readFileSync(file, 'utf8');
      if (emojiRegex.test(content)) {
        emojiViolations.push(rel);
      }
      if (/Dimensions\.get\s*\(/.test(content)) {
        dimViolations.push(rel);
      }
    }

    assert.deepEqual(emojiViolations, []);
    assert.deepEqual(dimViolations, []);
  });

  it('src/utils 与 src/api 底层目录严禁反向依赖 src/components、src/app 或 src/features', () => {
    const violations = [];
    const importRegex = /from\s+['"]([^'"]+)['"]/g;

    for (const file of allSrcFiles) {
      const rel = path.relative(srcDir, file).replace(/\\/g, '/');
      if (!rel.startsWith('utils/') && !rel.startsWith('api/')) continue;

      const content = fs.readFileSync(file, 'utf8');
      let match;
      while ((match = importRegex.exec(content)) !== null) {
        const spec = match[1];
        if (!spec.startsWith('.')) continue;
        const resolved = path.relative(srcDir, path.resolve(path.dirname(file), spec)).replace(/\\/g, '/');
        if (
          resolved.startsWith('components/') ||
          resolved.startsWith('app/') ||
          resolved.startsWith('features/')
        ) {
          violations.push(`${rel} -> ${resolved}`);
        }
      }
    }

    assert.deepEqual(violations, []);
  });

  it('全移动端显式 any 计数严格低于 20 处', () => {
    const anyRegex = /(?:(?::|\bas)\s+any\b|<any>)/g;
    let total = 0;
    const breakdown = [];

    for (const file of allSrcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const matches = content.match(anyRegex);
      if (matches && matches.length > 0) {
        total += matches.length;
        breakdown.push(`${path.relative(srcDir, file)}: ${matches.length}`);
      }
    }

    assert.ok(total < 20, `Expected < 20 explicit any, got ${total} (${breakdown.join(', ')})`);
  });
});
