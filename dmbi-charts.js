(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./fraud-engine.js'));
  } else {
    root.DMBICharts = factory(root.FraudEngine);
  }
})(typeof self !== 'undefined' ? self : this, function (FraudEngine) {
  'use strict';

  const CATEGORIES = [
    { key: 'grocery', short: 'Grocery' },
    { key: 'dining', short: 'Dining' },
    { key: 'travel', short: 'Travel' },
    { key: 'electronics', short: 'Electronics' },
    { key: 'digital', short: 'Digital' },
    { key: 'transfer', short: 'Transfer' },
  ];

  const AMOUNT_BINS = [
    { label: '₹0–5k', min: 0, max: 5000 },
    { label: '₹5k–20k', min: 5000, max: 20000 },
    { label: '₹20k–50k', min: 20000, max: 50000 },
    { label: '₹50k–1L', min: 50000, max: 100000 },
    { label: '₹1L+', min: 100000, max: Infinity },
  ];

  // Deterministic PRNG (Mulberry32) so DMBI dataset is consistent on every load
  function createRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pickWeighted(rng, items) {
    const total = items.reduce((sum, it) => sum + it.weight, 0);
    let r = rng() * total;
    for (const item of items) {
      r -= item.weight;
      if (r <= 0) return item.value;
    }
    return items[items.length - 1].value;
  }

  function createBenchmarkDataset(count = 120) {
    const rng = createRng(20261218);
    const rows = [];

    for (let i = 0; i < count; i++) {
      const actualFraud = rng() < 0.25;
      let tx;

      if (!actualFraud) {
        const category = pickWeighted(rng, [
          { value: 'grocery', weight: 35 },
          { value: 'dining', weight: 25 },
          { value: 'travel', weight: 12 },
          { value: 'electronics', weight: 12 },
          { value: 'digital', weight: 11 },
          { value: 'transfer', weight: 5 },
        ]);
        const amount =
          rng() < 0.78
            ? Math.round(450 + rng() * 14500)
            : Math.round(15000 + rng() * 34000);

        tx = {
          cardNumber: '4242',
          amount,
          category,
          channel: rng() < 0.65 ? 'in_person' : 'online',
          location: rng() < 0.92 ? 'home' : 'foreign',
          timeOfDay: rng() < 0.85 ? 'day' : 'night',
          velocity: rng() < 0.88 ? 'normal' : 'elevated',
        };
      } else {
        const category = pickWeighted(rng, [
          { value: 'transfer', weight: 32 },
          { value: 'digital', weight: 26 },
          { value: 'electronics', weight: 22 },
          { value: 'travel', weight: 12 },
          { value: 'dining', weight: 4 },
          { value: 'grocery', weight: 4 },
        ]);
        const amount =
          rng() < 0.74
            ? Math.round(52000 + rng() * 180000)
            : Math.round(12000 + rng() * 36000);

        tx = {
          cardNumber: rng() < 0.15 ? '4111111111111112' : '4242',
          amount,
          category,
          channel: rng() < 0.86 ? 'online' : 'in_person',
          location: rng() < 0.76 ? 'foreign' : 'home',
          timeOfDay: rng() < 0.7 ? 'night' : 'day',
          velocity: pickWeighted(rng, [
            { value: 'spike', weight: 55 },
            { value: 'elevated', weight: 30 },
            { value: 'normal', weight: 15 },
          ]),
        };
      }

      const evaluation = FraudEngine.evaluateTransaction(tx);
      rows.push({
        tx,
        actualFraud,
        score: evaluation.score,
        status: evaluation.status,
      });
    }

    return rows;
  }

  function computeMetrics(dataset, threshold = 65) {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let tn = 0;

    dataset.forEach((row) => {
      const predFraud = row.score >= threshold;
      if (row.actualFraud && predFraud) tp++;
      else if (!row.actualFraud && predFraud) fp++;
      else if (row.actualFraud && !predFraud) fn++;
      else tn++;
    });

    const total = tp + fp + fn + tn || 1;
    const accuracy = (tp + tn) / total;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

    return { tp, fp, fn, tn, accuracy, precision, recall, f1, threshold };
  }

  function computeCategoryCounts(dataset) {
    const map = {};
    CATEGORIES.forEach((c) => {
      map[c.key] = { label: c.short, legit: 0, fraud: 0 };
    });

    dataset.forEach((row) => {
      const bucket = map[row.tx.category];
      if (!bucket) return;
      if (row.actualFraud) bucket.fraud++;
      else bucket.legit++;
    });

    return CATEGORIES.map((c) => map[c.key]);
  }

  function computeAmountHistogram(dataset) {
    const bins = AMOUNT_BINS.map((b) => ({ label: b.label, legit: 0, fraud: 0 }));

    dataset.forEach((row) => {
      const amt = row.tx.amount;
      const idx = AMOUNT_BINS.findIndex((b) => amt >= b.min && amt < b.max);
      if (idx === -1) return;
      if (row.actualFraud) bins[idx].fraud++;
      else bins[idx].legit++;
    });

    return bins;
  }

  function computeDashboardSummary(dataset, userHistory = [], threshold = 65) {
    const combined = [
      ...dataset.map((d) => ({ amount: d.tx.amount, score: d.score, status: d.status })),
      ...userHistory.map((h) => ({ amount: h.tx.amount, score: h.result.score, status: h.result.status })),
    ];

    const total = combined.length || 1;
    let legitCount = 0;
    let reviewCount = 0;
    let fraudCount = 0;
    let amountSum = 0;

    combined.forEach((item) => {
      amountSum += item.amount;
      if (item.status === 'fraud') fraudCount++;
      else if (item.status === 'review') reviewCount++;
      else legitCount++;
    });

    const metrics = computeMetrics(dataset, threshold);

    return {
      totalCount: combined.length,
      legitCount,
      reviewCount,
      fraudCount,
      fraudRate: fraudCount / total,
      avgAmount: amountSum / total,
      accuracy: metrics.accuracy,
      statusSlices: [
        { label: 'Legitimate', count: legitCount, color: '#16a34a' },
        { label: 'Suspicious', count: reviewCount, color: '#d97706' },
        { label: 'Likely Fraud', count: fraudCount, color: '#dc2626' },
      ],
      riskBands: [
        { label: 'Low (0–34)', count: legitCount, color: '#16a34a' },
        { label: 'Medium (35–64)', count: reviewCount, color: '#d97706' },
        { label: 'High (65–100)', count: fraudCount, color: '#dc2626' },
      ],
    };
  }

  // --- Canvas Drawing Helpers (HiDPI aware, zero dependencies) ---

  function prepareCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 400;
    const height = canvas.clientHeight || 230;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width, height };
  }

  function drawAxesAndGrid(ctx, pad, plotW, plotH, maxY, yTicks, yFormatter) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= yTicks; i++) {
      const ratio = i / yTicks;
      const y = pad.top + plotH - ratio * plotH;
      const val = Math.round(ratio * maxY);

      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();

      ctx.fillText(yFormatter ? yFormatter(val) : String(val), pad.left - 6, y);
    }

    ctx.strokeStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(pad.left, pad.top + plotH);
    ctx.lineTo(pad.left + plotW, pad.top + plotH);
    ctx.stroke();
  }

  function drawGroupedBars(canvas, groups) {
    const { ctx, width, height } = prepareCanvas(canvas);
    const pad = { top: 14, right: 12, bottom: 32, left: 36 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const maxVal = Math.max(
      5,
      ...groups.map((g) => Math.max(g.legit, g.fraud))
    );
    const niceMax = Math.ceil(maxVal / 5) * 5;

    drawAxesAndGrid(ctx, pad, plotW, plotH, niceMax, 4);

    const groupW = plotW / groups.length;
    const barW = Math.min(18, Math.max(7, (groupW - 14) / 2));

    groups.forEach((g, idx) => {
      const center = pad.left + idx * groupW + groupW / 2;

      // Legit bar
      const legitH = (g.legit / niceMax) * plotH;
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(center - barW - 1.5, pad.top + plotH - legitH, barW, legitH);

      // Fraud bar
      const fraudH = (g.fraud / niceMax) * plotH;
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(center + 1.5, pad.top + plotH - fraudH, barW, fraudH);

      // X-axis label
      ctx.fillStyle = '#475569';
      ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(g.label, center, pad.top + plotH + 8);
    });
  }

  function drawScatterPlot(canvas, dataset, userHistory, threshold) {
    const { ctx, width, height } = prepareCanvas(canvas);
    const pad = { top: 14, right: 14, bottom: 34, left: 40 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const maxAmount = Math.max(
      240000,
      ...dataset.map((d) => d.tx.amount),
      ...userHistory.map((h) => h.tx.amount)
    );
    const niceMaxAmt = Math.ceil(maxAmount / 40000) * 40000;

    drawAxesAndGrid(ctx, pad, plotW, plotH, 100, 4);

    // X-axis ticks (Amount in INR)
    ctx.fillStyle = '#64748b';
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i <= 4; i++) {
      const val = Math.round((i / 4) * niceMaxAmt);
      const x = pad.left + (i / 4) * plotW;
      let label = `₹${val}`;
      if (val >= 100000) {
        label = `₹${(val / 100000).toFixed(1).replace(/\.0$/, '')}L`;
      } else if (val >= 1000) {
        label = `₹${Math.round(val / 1000)}k`;
      }
      ctx.fillText(label, x, pad.top + plotH + 8);
    }

    // Threshold dashed line
    const threshY = pad.top + plotH - (threshold / 100) * plotH;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad.left, threshY);
    ctx.lineTo(pad.left + plotW, threshY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#b45309';
    ctx.font = '10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`Cutoff (${threshold})`, pad.left + plotW - 2, threshY - 3);

    // Benchmark points
    dataset.forEach((row) => {
      const x = pad.left + Math.min(1, row.tx.amount / niceMaxAmt) * plotW;
      const y = pad.top + plotH - (row.score / 100) * plotH;
      ctx.beginPath();
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = row.actualFraud ? 'rgba(220, 38, 38, 0.72)' : 'rgba(22, 163, 74, 0.65)';
      ctx.fill();
    });

    // User-submitted points (blue diamonds)
    userHistory.forEach((entry) => {
      const x = pad.left + Math.min(1, entry.tx.amount / niceMaxAmt) * plotW;
      const y = pad.top + plotH - (entry.result.score / 100) * plotH;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#2563eb';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-4.5, -4.5, 9, 9);
      ctx.strokeRect(-4.5, -4.5, 9, 9);
      ctx.restore();
    });
  }

  function drawDonutChart(canvas, slices, centerText) {
    const { ctx, width, height } = prepareCanvas(canvas);
    const total = slices.reduce((s, item) => s + item.count, 0) || 1;
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * 0.37;
    const innerRadius = radius * 0.58;

    let startAngle = -Math.PI / 2;
    slices.forEach((slice) => {
      const angle = (slice.count / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, startAngle, startAngle + angle);
      ctx.arc(cx, cy, innerRadius, startAngle + angle, startAngle, true);
      ctx.closePath();
      ctx.fillStyle = slice.color;
      ctx.fill();
      startAngle += angle;
    });

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(centerText), cx, cy - 6);

    ctx.fillStyle = '#64748b';
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText('Transactions', cx, cy + 12);
  }

  function drawSingleBars(canvas, bars) {
    const { ctx, width, height } = prepareCanvas(canvas);
    const pad = { top: 14, right: 14, bottom: 32, left: 36 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const maxVal = Math.max(10, ...bars.map((b) => b.count));
    const niceMax = Math.ceil(maxVal / 10) * 10;

    drawAxesAndGrid(ctx, pad, plotW, plotH, niceMax, 4);

    const slotW = plotW / bars.length;
    const barW = Math.min(44, Math.max(20, slotW * 0.48));

    bars.forEach((b, idx) => {
      const cx = pad.left + idx * slotW + slotW / 2;
      const barH = (b.count / niceMax) * plotH;
      const y = pad.top + plotH - barH;

      ctx.fillStyle = b.color;
      ctx.fillRect(cx - barW / 2, y, barW, barH);

      ctx.fillStyle = '#0f172a';
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(String(b.count), cx, y - 4);

      ctx.fillStyle = '#475569';
      ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillText(b.label, cx, pad.top + plotH + 8);
    });
  }

  return {
    createBenchmarkDataset,
    computeMetrics,
    computeCategoryCounts,
    computeAmountHistogram,
    computeDashboardSummary,
    drawGroupedBars,
    drawScatterPlot,
    drawDonutChart,
    drawSingleBars,
  };
});
