const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function loadAuthFormValidator() {
  const filePath = path.resolve(__dirname, '../src/utils/authFormValidator.ts');
  const source = fs.readFileSync(filePath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: filePath,
  });

  const mod = new Module(filePath, module);
  mod.filename = filePath;
  mod.paths = Module._nodeModulePaths(path.dirname(filePath));
  mod._compile(compiled.outputText, filePath);
  return mod.exports;
}

const validator = loadAuthFormValidator();

describe('authFormValidator 移动端登录与注册校验规则单测', () => {
  it('validateEmailForCode 拦截空邮箱与非法格式并放行合规邮箱', () => {
    assert.equal(validator.validateEmailForCode(''), '请先输入注册邮箱');
    assert.equal(validator.validateEmailForCode('invalid-email'), '请输入有效的邮箱地址');
    assert.equal(validator.validateEmailForCode('user@example.com'), '');
  });

  it('validateRegisterForm 严格校验用户名、密码一致性、邮箱与 6 位数字验证码', () => {
    const invalid = validator.validateRegisterForm({
      username: 'ab_非法',
      password: '123',
      confirmPassword: '456',
      email: 'bad@',
      verificationCode: '12a',
    });

    assert.equal(invalid.valid, false);
    assert.equal(invalid.errors.username, '用户名只能包含字母和数字');
    assert.equal(invalid.errors.password, '密码长度不能少于 6 位');
    assert.equal(invalid.errors.confirmPassword, '两次输入的密码不一致');
    assert.equal(invalid.errors.email, '请输入有效的邮箱地址');
    assert.equal(invalid.errors.verificationCode, '验证码必须为 6 位数字');

    const shortUsername = validator.validateRegisterField('username', {
      username: 'ab',
      password: '',
      confirmPassword: '',
      email: '',
      verificationCode: '',
    });
    assert.equal(shortUsername, '用户名需为 3 到 50 位字符');

    const valid = validator.validateRegisterForm({
      username: 'CloudUser01',
      password: 'password123',
      confirmPassword: 'password123',
      email: 'user@example.com',
      verificationCode: '123456',
    });
    assert.equal(valid.valid, true);
    assert.deepEqual(valid.errors, {});
  });

  it('validateLoginForm 校验账号、密码长度与 4 位图形验证码', () => {
    const invalid = validator.validateLoginForm({
      account: ' ',
      password: '123',
      captcha: 'ab',
    });
    assert.equal(invalid.valid, false);
    assert.equal(invalid.errors.account, '请输入用户名或登录邮箱');
    assert.equal(invalid.errors.password, '密码长度至少为 6 位');
    assert.equal(invalid.errors.captcha, '请输入 4 位图形验证码');

    const valid = validator.validateLoginForm({
      account: 'luoyang414',
      password: 'secret123',
      captcha: 'ABCD',
    });
    assert.equal(valid.valid, true);
    assert.deepEqual(valid.errors, {});
  });
});
