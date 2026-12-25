// 真实抽样 + 校准度验证：检验新落地的高阶均匀性统计口径"准不准"
//  - 从真实开奖历史抽取不同规模/区段的期数子集，跑 Joe(1993) 校正卡方与数对共现检验
//  - 用同构合成均匀历史（严格无放回 Fisher-Yates）给出经验双侧 p 值
//  - 校准度：合成均匀下校正前后 z 的均值/标准差/虚警率是否匹配名义 N(0,1) 与 5%/1%
// 固定种子 20261225，纯确定性，可复现。
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./_env');
const loadRaw = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'raw_' + n + '.json'), 'utf8'));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function fy(rng, n, k) {
  const a = Array.from({ length: n }, (_, i) => i + 1);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a.slice(0, k).sort((x, y) => x - y);
}
const synthHistory = (rng, D, N, k) => {
  const out = new Array(D);
  for (let t = 0; t < D; t++) out[t] = [String(t), fy(rng, N, k)];
  return out;
};
// Pearson χ²（未校正）与 Joe(1993) 校正 χ²
function chiStats(rows, N, k) {
  const cnt = new Array(N + 1).fill(0);
  for (const r of rows) for (const v of r[1]) cnt[v]++;
  const E = rows.length * k / N;
  let pearson = 0;
  for (let n = 1; n <= N; n++) pearson += (cnt[n] - E) ** 2 / E;
  const joe = pearson * (N - 1) / (N - k);
  const sd = Math.sqrt(2 * (N - 1));
  return { pearson, joe, df: N - 1, rawZ: (pearson - (N - 1)) / sd, joeZ: (joe - (N - 1)) / sd };
}
// 数对共现：χ²（连续）与最大 |z|（离散）
function pairStats(rows, N, k) {
  const D = rows.length, E = D * k * (k - 1) / (N * (N - 1));
  const cnt = new Map();
  for (const r of rows) {
    const a = r[1];
    for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
      const key = a[i] * 100 + a[j];
      cnt.set(key, (cnt.get(key) || 0) + 1);
    }
  }
  let chi2 = 0, mx = 0;
  for (const c of cnt.values()) { chi2 += (c - E) ** 2 / E; mx = Math.max(mx, Math.abs((c - E) / Math.sqrt(E * (1 - E / D)))); }
  return { chi2, maxZ: mx, pairs: cnt.size };
}
const fmt = (v) => (v >= 0 ? '+' : '') + v.toFixed(2);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const rate = (a, th) => a.filter(x => x > th).length / a.length;

const SPECS = [
  { g: 'ssq', label: 'SSQ 双色球', N: 33, k: 6 },
  { g: 'dlt', label: 'DLT 大乐透', N: 35, k: 5 },
];
const SEED = 20261225;
const R_Z = 1200;   // 每组真实抽样的合成对照轮数
const R_CAL = 2000; // 校准度模拟轮数
const calIssues = [];

console.log('════════ 真实抽样跑新检验 + 校准度验证（固定种子 ' + SEED + '）════════');

// ── 一、真实抽样逐组检验 ──
for (const s of SPECS) {
  const data = loadRaw(s.g);
  console.log('\n【' + s.label + '】全历史 ' + data.length + ' 期，' + s.N + ' 选 ' + s.k);
  const rngPick = mulberry32(SEED + s.N);
  const pickRandom = (D) => {
    const idx = new Set();
    while (idx.size < D) idx.add(Math.floor(rngPick() * data.length));
    return [...idx].sort((a, b) => a - b).map(i => data[i]);
  };
  const samples = [
    { name: '近端连续 60 期', rows: data.slice(0, 60) },
    { name: '全史随机 60 期', rows: pickRandom(60) },
    { name: '全史随机 120 期', rows: pickRandom(120) },
    { name: '近端连续 240 期', rows: data.slice(0, 240) },
  ];
  for (const sm of samples) {
    const st = chiStats(sm.rows, s.N, s.k);
    const D = sm.rows.length;
    const rng = mulberry32(SEED + s.N * 101 + D);
    const nullZ = new Array(R_Z), nullPair = new Array(R_Z);
    for (let t = 0; t < R_Z; t++) {
      const h = synthHistory(rng, D, s.N, s.k);
      nullZ[t] = Math.abs(chiStats(h, s.N, s.k).joeZ);
      nullPair[t] = pairStats(h, s.N, s.k).maxZ;
    }
    const realPair = pairStats(sm.rows, s.N, s.k).maxZ;
    const pMarg = (nullZ.filter(v => v >= Math.abs(st.joeZ)).length + 1) / (R_Z + 1);
    const pPair = (nullPair.filter(v => v >= realPair).length + 1) / (R_Z + 1);
    const issues = sm.rows.slice(0, 3).map(r => r[0]).join(',');
    console.log('  · ' + sm.name + '（示例期号 ' + issues + '…）');
    console.log('      边际：未校正 z=' + fmt(st.rawZ) + ' → Joe 校正 z=' + fmt(st.joeZ)
      + '  经验双侧 p=' + pMarg.toFixed(3) + '  ' + (Math.abs(st.joeZ) < 1.96 ? '✅ 均匀' : '⚠️ 5% 显著'));
    console.log('      数对：最大|z|=' + realPair.toFixed(2) + '  经验 p=' + pPair.toFixed(3)
      + '  ' + (pPair > 0.01 ? '✅ 与均匀不可区分' : '⚠️ Bonferroni 显著'));
  }
}

// ── 二、校准度：合成均匀下"名义水平 vs 实际虚警率" ──
console.log('\n【校准度】严格均匀合成历史下重复 ' + R_CAL + ' 轮，检查校正是否真的准');
for (const s of SPECS) {
  console.log('  ' + s.label + '：');
  for (const D of [60, 120, 240, 600, 1200]) {
    const rng = mulberry32(SEED + s.N * 1000 + D);
    const zJ = new Array(R_CAL), zR = new Array(R_CAL);
    for (let t = 0; t < R_CAL; t++) {
      const st = chiStats(synthHistory(rng, D, s.N, s.k), s.N, s.k);
      zJ[t] = st.joeZ; zR[t] = st.rawZ;
    }
    const mJ = mean(zJ), sJ = sd(zJ), fJ = rate(zJ, 1.96), f1 = rate(zJ, 2.576);
    if (Math.abs(mJ) > 0.15 || sJ < 0.85 || sJ > 1.15 || fJ > 0.08 || f1 > 0.03)
      calIssues.push(s.label + ' D=' + D + ' Joe 校准越界');
    console.log('    D=' + String(D).padStart(4)
      + '  Joe z: 均值=' + fmt(mJ) + ' 标准差=' + sJ.toFixed(2)
      + ' 虚警(5%)=' + (fJ * 100).toFixed(1) + '%  严格(1%)=' + (f1 * 100).toFixed(2) + '%'
      + '   ‖ 未校正 z: 均值=' + fmt(mean(zR)) + ' 虚警(5%)=' + (rate(zR, 1.96) * 100).toFixed(1) + '%');
  }
}

// ── 三、数对共现经验 p 的均匀性（Bonferroni 阈值 0.01 的虚警率）──
// 用连续型 pair χ² 做 p 值分桶；max|z| 因计数为整数而高度离散，不适合分桶均匀性检查
console.log('\n【数对共现校准】D=240，400 轮建零分布 + 400 轮独立测得经验 p');
for (const s of SPECS) {
  const D = 240, S = 400;
  const rng0 = mulberry32(SEED + s.N * 77);
  const nullP = new Array(S);
  for (let t = 0; t < S; t++) nullP[t] = pairStats(synthHistory(rng0, D, s.N, s.k), s.N, s.k).chi2;
  const rng1 = mulberry32(SEED + s.N * 99);
  const ps = new Array(S);
  for (let t = 0; t < S; t++) {
    const v = pairStats(synthHistory(rng1, D, s.N, s.k), s.N, s.k).chi2;
    ps[t] = (nullP.filter(x => x >= v).length + 1) / (S + 1);
  }
  const buckets = new Array(10).fill(0);
  for (const p of ps) buckets[Math.min(9, Math.floor(p * 10))]++;
  const fp = ps.filter(p => p <= 0.01).length / S;
  if (fp > 0.04) calIssues.push(s.label + ' 数对共现 Bonferroni 虚警越界');
  console.log('  ' + s.label + '：p<0.01 虚警率=' + (fp * 100).toFixed(2)
    + '%（名义 1%）；p 十分位桶=' + buckets.join('/') + '（均匀应≈40/桶）');
}

// ── 四、QXC 逐位卡方两种分母口径的校准对照 ──
// 口径 A（marginal_probe.js）：二项标准化平方和 Σ(O−Dp)²/(D p(1−p))，期望 = cat
// 口径 B（Pearson）：Σ(O−Dp)²/(D p)，期望 = df = cat−1
console.log('\n【QXC 逐位卡方口径对照】多项式计数下两种分母各自对应的正确中心');
{
  const qxc = loadRaw('qxc');
  const D = 240, R = 1000, rng = mulberry32(SEED + 404);
  const zA = Array.from({ length: 7 }, () => []), zB = Array.from({ length: 7 }, () => []);
  const realA = new Array(7), realB = new Array(7);
  for (let pos = 0; pos < 7; pos++) {
    const cat = (pos === 6 ? 14 : 9) + 1, df = cat - 1, p = 1 / cat;
    const c = new Array(cat).fill(0);
    for (const row of qxc) c[row[1][pos]]++;
    let a = 0, b = 0;
    for (const v of c) { a += (v - qxc.length * p) ** 2 / (qxc.length * p * (1 - p)); b += (v - qxc.length * p) ** 2 / (qxc.length * p); }
    realA[pos] = (a - cat) / Math.sqrt(2 * df);
    realB[pos] = (b - df) / Math.sqrt(2 * df);
    for (let t = 0; t < R; t++) {
      let sa = 0, sb = 0; const cc = new Array(cat).fill(0);
      for (let i = 0; i < D; i++) cc[Math.floor(rng() * cat)]++;
      for (const v of cc) { sa += (v - D * p) ** 2 / (D * p * (1 - p)); sb += (v - D * p) ** 2 / (D * p); }
      zA[pos].push((sa - cat) / Math.sqrt(2 * df));
      zB[pos].push((sb - df) / Math.sqrt(2 * df));
    }
    if (Math.abs(mean(zB[pos])) > 0.2 || rate(zB[pos], 1.96) > 0.09)
      calIssues.push('QXC 位' + (pos + 1) + ' Pearson 口径校准越界');
    console.log('  位' + (pos + 1) + ' 真实 A=' + fmt(realA[pos]) + ' B=' + fmt(realB[pos])
      + '  ‖ 合成 A: 均值=' + fmt(mean(zA[pos])) + ' 标准差=' + sd(zA[pos]).toFixed(2) + ' 虚警=' + (rate(zA[pos], 1.96) * 100).toFixed(1) + '%'
      + '  ‖ 合成 B: 均值=' + fmt(mean(zB[pos])) + ' 标准差=' + sd(zB[pos]).toFixed(2) + ' 虚警=' + (rate(zB[pos], 1.96) * 100).toFixed(1) + '%');
  }
}
console.log('\n校准结论：' + (calIssues.length ? '❌ ' + calIssues.join('；') : '✅ 新检验在严格均匀合成下校准良好，名义 5%/1% 虚警率符合预期'));
if (calIssues.length) process.exit(1);
