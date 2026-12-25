// 转义用户输入中的正则元字符，防范正则注入与 ReDoS
const escapeRegExp = str => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

module.exports = {
    escapeRegExp
};
