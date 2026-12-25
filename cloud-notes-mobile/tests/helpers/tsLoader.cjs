const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

let tsHookRegistered = false;

/**
 * 为 Node 原生测试注册轻量 TypeScript 转译钩子，直测真实 .ts/.tsx 源码
 */
function registerTsHook() {
  if (tsHookRegistered) return;
  tsHookRegistered = true;

  const compileTs = (module, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const result = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        resolveJsonModule: true,
      },
      fileName: filename,
    });
    return module._compile(result.outputText, filename);
  };

  require.extensions['.ts'] = compileTs;
  require.extensions['.tsx'] = compileTs;
}

/**
 * 挂载虚拟模块桩并拦截解析，返回清理函数
 */
function installModuleStubs(stubMap) {
  registerTsHook();
  const originalResolve = Module._resolveFilename;
  const stubKeys = new Set(Object.keys(stubMap));
  const previousCache = new Map();

  for (const [key, exportsObj] of Object.entries(stubMap)) {
    const resolvedKey = path.isAbsolute(key) ? path.normalize(key) : key;
    if (resolvedKey !== key) {
      stubKeys.add(resolvedKey);
    }
    previousCache.set(resolvedKey, require.cache[resolvedKey]);
    require.cache[resolvedKey] = {
      id: resolvedKey,
      filename: resolvedKey,
      loaded: true,
      exports: exportsObj,
    };
  }

  Module._resolveFilename = function (request, parent, isMain, options) {
    if (stubKeys.has(request)) {
      return request;
    }
    const resolved = originalResolve.call(this, request, parent, isMain, options);
    const normalized = path.normalize(resolved);
    if (stubKeys.has(normalized)) {
      return normalized;
    }
    return resolved;
  };

  return () => {
    Module._resolveFilename = originalResolve;
    for (const [key, prev] of previousCache.entries()) {
      if (prev) {
        require.cache[key] = prev;
      } else {
        delete require.cache[key];
      }
    }
  };
}

function loadFreshTsModule(filePath) {
  registerTsHook();
  const normalized = path.normalize(filePath);
  delete require.cache[normalized];
  return require(normalized);
}

module.exports = {
  registerTsHook,
  installModuleStubs,
  loadFreshTsModule,
};
