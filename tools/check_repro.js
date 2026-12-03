/*
 * check_repro.js — 資料建置可重現檢查：重跑 build 後，data.json 除了 meta.date（建置日）以外，
 * 必須與 git HEAD 的版本完全相同。
 * 為什麼不能直接用 git diff：meta.date 是建置當天日期，提交後隔天重跑 build 必然不同，
 * 用 git diff --exit-code 會讓主分支 CI 隔天必定失敗（與資料正確性無關）。
 * 用法：node tools/build_data.js && node tools/check_repro.js（CI 同此流程）
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const REL = 'site/data/data.json';

const readJson = (text, label) => {
  let s = text;
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1); // 去 BOM（與 bump.js 的 hashFile 同步）
  try { return JSON.parse(s); } catch (e) {
    console.error(`✗ ${label} 不是合法 JSON: ${e.message}`);
    process.exit(1);
  }
};

let committedText;
try {
  committedText = cp.execSync(`git show HEAD:${REL}`, { cwd: ROOT, maxBuffer: 512 * 1024 * 1024 }).toString('utf8');
} catch (e) {
  console.error(`✗ 無法讀取 HEAD:${REL}（需在 git 工作區內、且該檔已提交）`);
  process.exit(1);
}
const committed = readJson(committedText, `HEAD:${REL}`);
const current = readJson(fs.readFileSync(path.join(ROOT, REL), 'utf8'), REL);

// 建置日必然不同，比對時統一成佔位符
for (const o of [committed, current]) {
  if (o.meta && 'date' in o.meta) o.meta.date = '<build-date>';
}

const show = v => {
  if (v === undefined) return '(缺欄位)';
  if (v === null) return 'null';
  const s = typeof v === 'string' ? v : JSON.stringify(v) ?? String(v);
  return s.length > 160 ? s.slice(0, 160) + '…' : s;
};

// 回傳第一個差異 { path, a, b }；完全相同回 null
function firstDiff(a, b, at = '') {
  if (a === b) return null;
  const obj = x => x !== null && typeof x === 'object';
  if (obj(a) && obj(b)) {
    if (Array.isArray(a) !== Array.isArray(b)) return { path: at || '(root)', a, b }; // [] ↔ {} 也算差異
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      const d = firstDiff(a[k], b[k], Array.isArray(a) || Array.isArray(b) ? `${at}[${k}]` : at ? `${at}.${k}` : k);
      if (d) return d;
    }
    return null;
  }
  return { path: at || '(root)', a, b };
}

const diff = firstDiff(committed, current);
if (diff) {
  console.error(`✗ 建置不可重現：${REL} 的 ${diff.path} 與 HEAD 不同（meta.date 已排除）`);
  console.error(`  HEAD: ${show(diff.a)}`);
  console.error(`  重建: ${show(diff.b)}`);
  process.exit(1);
}

console.log(`✓ 建置可重現：${REL} 與 HEAD 相同（僅 meta.date 允許不同）`);
