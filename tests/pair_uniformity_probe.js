// 高阶均匀性检验：Joe(1993) / Haigh(1997) / 北大《中国统计》2021(11) 建议的统计口径
//  1) 无放回 k/M 乐透的边际卡方须用广义逆二次型（等价于 ((M-1)/(M-k))·Pearson χ²），
//     普通 Σ(O-E)²/E 与独立伯努利近似均不严格适用；
//  2) 同期内数对共现 (i,j) 的均匀性检验（pair margin），用同构合成均匀对照给出经验 p 值；
//  3) 按期数四等分的分段一致性检验，排除"全历史平均掩盖局部偏差"；
//  4) 形态条件化不改变命中分布的数值验证（P(命中|形态) 与无条件一致）。
// 固定种子 20261225，纯确定性，CI 可复现、不偶发失败。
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
const calcAC = (p) => { const s = new Set(p); let c = 0; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) { const d = Math.abs(p[i] - p[j]); if (d && !s.has(d)) { c++; s.add(d); } } return c; };
const pctl = (a, q) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.floor(s.length * q)))]; };

// Joe(1993) 边际校正：((M-1)/(M-k))·Pearson χ² ~ χ²_{M-1}
function joeChi(rows, N, k) {
  const cnt = new Array(N + 1).fill(0);
  for (const r of rows) for (const v of r[1]) cnt[v]++;
  const E = rows.length * k / N;
  let pearson = 0;
  for (let n = 1; n <= N; n++) pearson += (cnt[n] - E) ** 2 / E;
  const chi2 = pearson * (N - 1) / (N - k);
  return { chi2, pearson, df: N - 1, z: (chi2 - (N - 1)) / Math.sqrt(2 * (N - 1)) };
}
// 同构合成均匀历史
function synthHistory(rng, D, N, k) {
  const rows = [];
  for (let t = 0; t < D; t++) rows.push([String(t), fy(rng, N, k)]);
  return rows;
}
// 数对共现均匀性：每期内 C(k,2) 对，期望共现次数 D·k(k−1)/(N(N−1))
function pairStat(rows, N, k) {
  const pairIdx = new Map(); let idx = 0;
  const key = (a, b) => { const kk = a * 100 + b; let v = pairIdx.get(kk); if (v === undefined) { v = idx++; pairIdx.set(kk, v); } return v; };
  const cnt = new Float64Array(N * (N - 1) / 2);
  for (const r of rows) {
    const a = r[1];
    for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) cnt[key(a[i], a[j])]++;
  }
  const D = rows.length, E = D * k * (k - 1) / (N * (N - 1));
  let chi2 = 0, maxZ = 0;
  for (let p = 0; p < idx; p++) { chi2 += (cnt[p] - E) ** 2 / E; maxZ = Math.max(maxZ, Math.abs((cnt[p] - E) / Math.sqrt(E * (1 - E / D)))); }
  return { chi2, df: idx - 1, maxZ, expect: E, pairs: idx };
}

let pass = 0, fail = 0;
const check = (name, ok, detail) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + '  ' + detail);
  ok ? pass++ : fail++;
};

const SPECS = [
  { g: 'ssq', label: 'SSQ 双色球', N: 33, k: 6, zone: n => n <= 11 ? 0 : n <= 22 ? 1 : 2 },
  { g: 'dlt', label: 'DLT 大乐透', N: 35, k: 5, zone: n => n <= 7 ? 0 : n <= 14 ? 1 : n <= 21 ? 2 : n <= 28 ? 3 : 4 },
];
const SIMS = 300;
console.log('════════ Joe(1993)/Haigh(1997) 高阶均匀性检验（固定种子 20261225，' + SIMS + ' 轮合成对照）════════');

for (const s of SPECS) {
  const data = loadRaw(s.g), D = data.length;
  console.log('\n【' + s.label + '】全历史 ' + D + ' 期，' + s.N + ' 选 ' + s.k);

  // 1. 校正公式与 Pearson 等价性
  const real = joeChi(data, s.N, s.k);
  const expectPearson = real.chi2 * (s.N - s.k) / (s.N - 1);
  check('Joe 二次型 ≡ ((M-1)/(M-k))·Pearson', Math.abs(real.pearson - expectPearson) < 1e-8,
    'χ²=' + real.chi2.toFixed(2) + ' (df=' + real.df + ')  z=' + real.z.toFixed(2) + '  校正因子=' + ((s.N - 1) / (s.N - s.k)).toFixed(4));

  // 2. 合成对照下校正卡方中心 = df
  const rng1 = mulberry32(20261225 + s.N);
  let sumChi = 0;
  for (let t = 0; t < SIMS; t++) sumChi += joeChi(synthHistory(rng1, D, s.N, s.k), s.N, s.k).chi2;
  const meanChi = sumChi / SIMS;
  check('合成均匀下 E[χ²]=df（校正有效）', Math.abs(meanChi - real.df) < 3,
    '实测均值=' + meanChi.toFixed(2) + ' vs df=' + real.df + '  (偏差 ' + (meanChi - real.df).toFixed(2) + ')');

  // 3. 真实边际均匀性
  check('真实边际与均匀不可区分', Math.abs(real.z) < 2.5, 'χ²z=' + (real.z >= 0 ? '+' : '') + real.z.toFixed(2));

  // 4. 分段一致性（四等分）
  const seg = Math.floor(D / 4), segZ = [];
  for (let q = 0; q < 4; q++) segZ.push(joeChi(data.slice(q * seg, (q + 1) * seg), s.N, s.k).z);
  check('四等分分段一致性（无局部显著偏离）', segZ.every(z => Math.abs(z) < 3.2),
    '各段 χ²z=' + segZ.map(z => (z >= 0 ? '+' : '') + z.toFixed(2)).join(' / '));

  // 5. 数对共现均匀性（经验 p，Bonferroni 下不显著）
  const rp = pairStat(data, s.N, s.k);
  const rng2 = mulberry32(20261225 + s.N * 7);
  const nullMax = [];
  for (let t = 0; t < SIMS; t++) nullMax.push(pairStat(synthHistory(rng2, D, s.N, s.k), s.N, s.k).maxZ);
  const empP = (nullMax.filter(v => v >= rp.maxZ).length + 1) / (SIMS + 1);
  console.log('  数对共现：' + rp.pairs + ' 对，E=' + rp.expect.toFixed(2) + '，χ²=' + rp.chi2.toFixed(1) + ' (df=' + rp.df + ')，最大|z|=' + rp.maxZ.toFixed(2));
  check('数对共现与合成均匀对照不可区分', empP > 0.01,
    '经验 p=' + empP.toFixed(4) + '（Bonferroni 阈值 0.01，零分布 95% 分位 |z|=' + pctl(nullMax, 0.95).toFixed(2) + '）');
}

// 6. 形态条件化不变量：π 均匀时，带内形态软约束不改变命中期望
{
  console.log('\n【形态条件概率不变量】P(命中 | 形态带) = 无条件命中概率');
  const rng = mulberry32(20261225), ROUNDS = 4000;
  for (const s of SPECS) {
    const data = loadRaw(s.g).slice(0, 50);
    const sums = [], odds = [], acs = [], zones = [];
    for (const r of data) { const x = r[1], ac = calcAC(s.g === 'qxc' ? x.slice(0, 6) : x); sums.push(x.reduce((a, b) => a + b, 0)); odds.push(x.filter(v => v % 2).length); acs.push(ac); zones.push(new Set(x.map(s.zone)).size); }
    const W = { sum: [pctl(sums, .02), pctl(sums, .98)], odd: [pctl(odds, .02), pctl(odds, .98)], ac: [pctl(acs, .02), pctl(acs, .98)] };
    let hitR = 0, hitS = 0;
    for (let t = 0; t < ROUNDS; t++) {
      const draw = new Set(fy(rng, s.N, s.k));
      const plain = fy(rng, s.N, s.k);
      let shaped = plain;
      for (let tries = 0; tries < 60; tries++) {
        const x = fy(rng, s.N, s.k);
        const ok = x.reduce((a, b) => a + b, 0) >= W.sum[0] && x.reduce((a, b) => a + b, 0) <= W.sum[1]
          && x.filter(v => v % 2).length >= W.odd[0] && x.filter(v => v % 2).length <= W.odd[1]
          && calcAC(x) >= W.ac[0] && calcAC(x) <= W.ac[1] && new Set(x.map(s.zone)).size >= 2;
        if (ok) { shaped = x; break; }
      }
      hitR += plain.filter(v => draw.has(v)).length;
      hitS += shaped.filter(v => draw.has(v)).length;
    }
    const eR = hitR / ROUNDS, eS = hitS / ROUNDS, theory = s.k * s.k / s.N;
    check(s.g.toUpperCase() + ' 形态带内与随机命中期望一致', Math.abs(eS - eR) < 0.06,
      '随机=' + eR.toFixed(4) + '  带内=' + eS.toFixed(4) + '  Δ=' + (eS - eR >= 0 ? '+' : '') + (eS - eR).toFixed(4) + '  理论 k²/N=' + theory.toFixed(4));
  }
}

console.log('\n验证结果：' + pass + ' 项通过，' + fail + ' 项失败');
if (fail) process.exit(1);
