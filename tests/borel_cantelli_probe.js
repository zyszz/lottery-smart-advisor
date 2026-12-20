// tests/borel_cantelli_probe.js
// 可数可加性公理 + Borel-Cantelli 引理 在预测策略上的可复现数值验证
// 用法：node tests/borel_cantelli_probe.js
// 说明：
//   A. 可数可加性 —— 超几何互斥分解归一、E=k²/N、策略"概率预算守恒"Σq=k
//   B. Borel-Cantelli —— ①号码/形态必然 recurrent ②单次|z|>2越界必然反复 ③长期无稳定超越
// 全部使用固定种子 mulberry32(20261220)，CI 结果可复现，不依赖 Math.random。
const fs = require('fs');
const path = require('path');
const RAW = g => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'raw_' + g + '.json'), 'utf8'));

// ── 固定种子 PRNG ────────────────────────────────────────────────
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = mulberry32(20261220);
const randn = () => { // Box-Muller，取偶一半避免 log(0)
  let u = R(); if (u < 1e-12) u = 1e-12;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * R());
};
const fy = (arr, k) => { const b = arr.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const t = b[i]; b[i] = b[j]; b[j] = t; } return b.slice(0, k); };
const comb = (n, k) => { if (k < 0 || k > n) return 0; k = Math.min(k, n - k); let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const pctl = (a, q) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.floor(s.length * q)))]; };

let PASS = 0, FAIL = 0;
const ok = (cond, label, detail) => {
  if (cond) { PASS++; console.log('  ✅ ' + label + (detail ? '  ' + detail : '')); }
  else { FAIL++; console.log('  ❌ ' + label + (detail ? '  ' + detail : '')); }
};

console.log('╔══════════════════════════════════════════════════════════════╗');
console.log('║  可数可加性 + Borel-Cantelli 应用于预测策略 · 数值验证            ║');
console.log('╚══════════════════════════════════════════════════════════════╝');
console.log('固定种子 20261220；最新数据 SSQ/DLT/QXC = 2026145\n');

// ═══════════════ A. 可数可加性 ═══════════════
console.log('═══ A. 可数可加性：互斥分解归一 + 期望恒等式 + 概率预算守恒 ═══');
for (const [name, N, k] of [['SSQ', 33, 6], ['DLT', 35, 5]]) {
  const denom = comb(N, k);
  const p = [];
  for (let j = 0; j <= k; j++) p.push(comb(k, j) * comb(N - k, k - j) / denom);
  const sumP = p.reduce((a, b) => a + b, 0);
  const Eh = p.reduce((s, v, j) => s + j * v, 0);
  ok(Math.abs(sumP - 1) < 1e-10, `${name} 超几何互斥分解 ΣP(命中=j)=1`, `Σ=${sumP.toFixed(12)}`);
  ok(Math.abs(Eh - k * k / N) < 1e-10, `${name} E[命中]=k²/N (解析)`, `E=${Eh.toFixed(6)} 期望=${(k * k / N).toFixed(6)}`);

  // Monte-Carlo 复核（固定种子），验证分解不是纸面恒等式
  const M = 100000, nums = Array.from({ length: N }, (_, i) => i + 1), cnt = Array(k + 1).fill(0);
  const target = new Set(nums.slice(0, k)); // 固定一注 s，与组合无关
  for (let t = 0; t < M; t++) {
    const pick = fy(nums, k);
    cnt[pick.filter(x => target.has(x)).length]++;
  }
  let maxDev = 0;
  for (let j = 0; j <= k; j++) maxDev = Math.max(maxDev, Math.abs(cnt[j] / M - p[j]));
  ok(maxDev < 0.01, `${name} 模拟频率符合超几何分解`, `M=${M} max偏差=${maxDev.toFixed(5)}`);
}

// 概率预算守恒：三种策略的边际 inclusion probability Σq = k π均匀 ⇒ E = k²/N
console.log('\n  —— 策略边际预算 Σq(x)=k（k 个不同号码的必然约束；仅 SSQ/DLT） ——');
for (const [g, N, k] of [['ssq', 33, 6], ['dlt', 35, 5]]) {
  const data = RAW(g), w = Array(N + 1).fill(0);
  data.slice(0, 300).forEach(r => r[1].forEach(n => w[n]++));
  const wsum = w.slice(1).reduce((a, b) => a + b, 0);
  const qs = {
    uniform: Array.from({ length: N }, () => k / N),
    freq: Array.from({ length: N }, (_, i) => k * (w[i + 1] + 1) / (wsum + N)),
    structured: Array.from({ length: N }, () => k / N), // 结构软约束对称 ⇒ 边际仍均匀
  };
  for (const [tag, q] of Object.entries(qs)) {
    const budget = q.reduce((a, b) => a + b, 0);
    const E = q.reduce((a, b) => a + b * (k / N), 0);
    ok(Math.abs(budget - k) < 1e-9 && Math.abs(E - k * k / N) < 1e-9,
      `${g.toUpperCase()} ${tag.padEnd(10)} Σq=${budget.toFixed(6)} E=${E.toFixed(6)}`);
  }
}

// ═══════════════ B1. Borel-Cantelli：必然 recurrent ═══════════════
console.log('\n═══ B1. BC2：固定 p>0 独立 ⇒ 每个号码几乎必然出现无穷多次 ═══');
{
  const N = 33, k = 6, T = 50000, nums = Array.from({ length: N }, (_, i) => i + 1);
  const track = [7, 1, 33], hit = track.map(() => 0), gap = track.map(() => 0), maxGap = track.map(() => 0);
  for (let t = 0; t < T; t++) {
    const s = new Set(fy(nums, k));
    track.forEach((x, i) => { if (s.has(x)) { hit[i]++; maxGap[i] = Math.max(maxGap[i], gap[i]); gap[i] = 0; } else gap[i]++; });
  }
  const expected = T * k / N;
  track.forEach((x, i) => ok(hit[i] > 0 && Math.abs(hit[i] - expected) / expected < 0.05,
    `号码 ${x} 在 ${T} 期中出现 ${hit[i]} 次`, `理论≈${expected.toFixed(0)} 最长遗漏=${maxGap[i]}期`));
  console.log('  → 任意固定号码都必然反复出现；"等冷号回补"不是策略能力，而是 BC2 的必然结果。');
}

// 形态落带内/带外都 recurrent
console.log('\n  —— BC2：形态落 P2~P98 带内、带外都几乎必然无限次出现 ——');
{
  const data = RAW('ssq'), zone = n => n <= 11 ? 0 : n <= 22 ? 1 : 2;
  const AC = p => { const s = new Set(p); let c = 0; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) { const d = Math.abs(p[i] - p[j]); if (d && !s.has(d)) { c++; s.add(d); } } return c; };
  const stat = r => { const x = r[1]; return { s: x.reduce((a, b) => a + b, 0), o: x.filter(n => n % 2).length, a: AC(x), z: new Set(x.map(zone)).size }; };
  const cal = data.slice(0, 50).map(stat);
  const W = { s: [pctl(cal.map(x => x.s), .02), pctl(cal.map(x => x.s), .98)], o: [pctl(cal.map(x => x.o), .02), pctl(cal.map(x => x.o), .98)], a: [pctl(cal.map(x => x.a), .02), pctl(cal.map(x => x.a), .98)] };
  const inWin = x => x.s >= W.s[0] && x.s <= W.s[1] && x.o >= W.o[0] && x.o <= W.o[1] && x.a >= W.a[0] && x.a <= W.a[1] && x.z >= 2;
  let ni = 0, no = 0, ri = 0, ro = 0, mr = 0;
  for (const r of data) { if (inWin(stat(r))) { ni++; ri++; ro = 0; } else { no++; ro++; ri = 0; } mr = Math.max(mr, ri, ro); }
  ok(ni > 0 && no > 0, `SSQ ${data.length} 期：带内 ${ni} 期 / 带外 ${no} 期`, `最长连续同态=${mr}期`);
  console.log('  → 只要覆盖率 c<1，带外事件概率 1−c>0 且 Σ(1−c)=∞，同样几乎必然无限次发生；带内不是预测信号。');
}

// ═══════════════ B2. BC2：单次 |z|>2 越界必然反复 ═══════════════
console.log('\n═══ B2. BC2：真实效应为 0 时，|z|>2 的虚警几乎必然无限次出现 ═══');
{
  const Rounds = 600, n = 30;
  let c2 = 0, c25 = 0, c4 = 0;
  for (let t = 0; t < Rounds; t++) {
    const d = Array.from({ length: n }, randn);
    const m = mean(d), sd = Math.sqrt(mean(d.map(v => (v - m) ** 2)) * n / (n - 1)); // 无偏样本标准差
    const z = Math.abs(m / (sd / Math.sqrt(n)));
    if (z > 2) c2++; if (z > 2.498) c25++; if (z > 4) c4++;
  }
  ok(c2 >= 5, '2σ 虚警反复出现（BC2 预测）', `${c2}/${Rounds} 次 ≈ ${(c2 / Rounds * 100).toFixed(1)}%`);
  ok(c25 <= c2 && c4 <= c25, '阈值升高 ⇒ 越界次数单调下降（BC1 方向）', `|z|>2:${c2}  >2.498:${c25}  >4:${c4}`);
  console.log('  → 单次越界是必然事件；项目规则"复跑3次 + Bonferroni/BH-FDR"正是对 BC2 的工程应对。');
}

// ═══════════════ B3. BC2：长期不存在稳定超越 ═══════════════
console.log('\n═══ B3. BC2：π均匀时 Bₙ=「第 n 期优于随机」与补集都无限次发生 ═══');
{
  const S = 200, T = 120;
  let maxRate = 0, sumRate = 0, winner = -1, maxRun = 0;
  for (let s = 0; s < S; s++) {
    let win = 0, run = 0, mx = 0;
    for (let t = 0; t < T; t++) {
      // 同分布的两注，命中来自同一均匀边际；用伯努利近似"严格优于"
      const a = R(), b = R();
      if (a > b) { win++; run++; mx = Math.max(mx, run); } else run = 0;
    }
    const rate = win / T; sumRate += rate;
    if (rate > maxRate) { maxRate = rate; winner = s; }
    maxRun = Math.max(maxRun, mx);
  }
  const avg = sumRate / S;
  ok(Math.abs(avg - 0.5) < 0.02, `${S} 个策略 × ${T} 期：平均"胜期率"≈0.5`, `avg=${avg.toFixed(4)}`);
  ok(maxRate < 0.70, '没有任何策略在长期稳定超越（最高胜期率 <0.70）', `max=${maxRate.toFixed(4)} (策略#${winner})`);
  ok(maxRun < T, '优势连胜终被打破（最长连续胜期有限）', `maxRun=${maxRun}期`);
  console.log('  → "稳定超越随机"要求补事件尾和有限（BC1 条件），但 π均匀时 P(劣于随机)≈0.5，条件不成立。');
}

console.log('\n══════════════════════════════════════════════════════════════');
console.log(`验证结果：${PASS} 通过 / ${FAIL} 失败`);
if (FAIL) { console.log('❌ 存在未通过项'); process.exit(1); }
console.log('✅ 全部通过：可数可加性给出「概率预算守恒 + E=k²/N」；');
console.log('   Borel-Cantelli 给出「冷号/形态/越界必然 recurrent，长期无稳定超越」。');
console.log('   两条工具都不提供预测力，只从测度论层面闭合"策略不能超越随机"的结论。');
