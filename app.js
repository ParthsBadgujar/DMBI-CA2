(function () {
  'use strict';

  const PRESETS = {
    normal: {
      cardNumber: '4242',
      amount: 3500,
      category: 'grocery',
      channel: 'in_person',
      location: 'home',
      timeOfDay: 'day',
      velocity: 'normal',
    },
    suspicious: {
      cardNumber: '4242',
      amount: 55000,
      category: 'electronics',
      channel: 'online',
      location: 'home',
      timeOfDay: 'day',
      velocity: 'normal',
    },
    fraud: {
      cardNumber: '4242',
      amount: 185000,
      category: 'transfer',
      channel: 'online',
      location: 'foreign',
      timeOfDay: 'night',
      velocity: 'spike',
    },
  };

  const form = document.getElementById('tx-form');
  const cardInput = document.getElementById('card-number');
  const cardBrandPill = document.getElementById('card-brand-pill');
  const amountInput = document.getElementById('amount');
  const amountFlag = document.getElementById('amount-flag');
  const luhnHint = document.getElementById('luhn-hint');
  const resetFormBtn = document.getElementById('reset-form');
  const statusBadge = document.getElementById('status-badge');
  const scoreValue = document.getElementById('score-value');
  const gaugeArc = document.getElementById('gauge-arc');
  const recommendationBox = document.getElementById('recommendation-box');
  const recommendation = document.getElementById('recommendation');
  const signalsList = document.getElementById('signals-list');

  const historyEmpty = document.getElementById('history-empty');
  const historyTable = document.getElementById('history-table');
  const historyBody = document.getElementById('history-body');
  const historyCount = document.getElementById('history-count');
  const clearBtn = document.getElementById('clear-history');

  const sidebar = document.getElementById('sidebar');
  const sidebarBackdrop = document.getElementById('sidebar-backdrop');
  const menuToggle = document.getElementById('menu-toggle');
  const pageTitle = document.getElementById('page-title');
  const pageSubtitle = document.getElementById('page-subtitle');
  const dashboardControls = document.getElementById('dashboard-controls');
  const checkerControls = document.getElementById('checker-controls');
  const dmbiControls = document.getElementById('dmbi-controls');
  const navItems = document.querySelectorAll('[data-view]');
  const views = {
    dashboard: document.getElementById('view-dashboard'),
    checker: document.getElementById('view-checker'),
    dmbi: document.getElementById('view-dmbi'),
    history: document.getElementById('view-history'),
  };

  const VIEW_META = {
    dashboard: {
      title: 'Dashboard',
      subtitle: 'Fraud detection overview & basic visuals',
    },
    checker: {
      title: 'Fraud Checker',
      subtitle: 'Evaluate credit card transactions in real time',
    },
    dmbi: {
      title: 'DMBI Visualizations',
      subtitle: 'Bar chart, histogram, scatter plot & confusion matrix (120-tx benchmark)',
    },
    history: {
      title: 'Recent Checks',
      subtitle: 'Transactions evaluated during this session',
    },
  };

  let activeView = 'dashboard';

  const kpiTotal = document.getElementById('kpi-total');
  const kpiTotalSub = document.getElementById('kpi-total-sub');
  const kpiFraud = document.getElementById('kpi-fraud');
  const kpiFraudSub = document.getElementById('kpi-fraud-sub');
  const kpiAccuracy = document.getElementById('kpi-accuracy');
  const kpiAvg = document.getElementById('kpi-avg');
  const dashDonut = document.getElementById('dash-donut');
  const dashDonutLegend = document.getElementById('dash-donut-legend');
  const dashBars = document.getElementById('dash-bars');
  const dashRecentBody = document.getElementById('dash-recent-body');

  const barCanvas = document.getElementById('bar-chart');
  const histogramCanvas = document.getElementById('histogram-chart');
  const scatterCanvas = document.getElementById('scatter-chart');
  const cmCutoffLabel = document.getElementById('cm-cutoff-label');
  const cmTn = document.getElementById('cm-tn');
  const cmFp = document.getElementById('cm-fp');
  const cmFn = document.getElementById('cm-fn');
  const cmTp = document.getElementById('cm-tp');
  const metricAcc = document.getElementById('metric-accuracy');
  const metricPrec = document.getElementById('metric-precision');
  const metricRec = document.getElementById('metric-recall');
  const metricF1 = document.getElementById('metric-f1');

  const history = [];
  const benchmarkData = window.DMBICharts.createBenchmarkDataset(120);
  const categoryCounts = window.DMBICharts.computeCategoryCounts(benchmarkData);
  const amountHistogram = window.DMBICharts.computeAmountHistogram(benchmarkData);
  let activeThreshold = 65;

  function readForm() {
    const data = new FormData(form);
    return {
      cardNumber: String(data.get('cardNumber') || '').trim(),
      amount: Number(data.get('amount') || 0),
      category: String(data.get('category') || 'grocery'),
      channel: String(data.get('channel') || 'in_person'),
      location: String(data.get('location') || 'home'),
      timeOfDay: String(data.get('timeOfDay') || 'day'),
      velocity: String(data.get('velocity') || 'normal'),
    };
  }

  function syncSegmentedControls() {
    document.querySelectorAll('.seg-group').forEach((group) => {
      const fieldName = group.dataset.seg;
      const hiddenInput = form.elements.namedItem(fieldName);
      if (!hiddenInput) return;
      group.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.value === hiddenInput.value);
      });
    });
  }

  function detectCardBrand(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    if (digits.startsWith('4')) return 'Visa';
    if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
    if (/^(34|37)/.test(digits)) return 'Amex';
    if (/^(60|65|81|82)/.test(digits)) return 'RuPay';
    return 'Card';
  }

  function updateCheckerHints() {
    cardBrandPill.textContent = detectCardBrand(cardInput.value);
    const amt = Number(amountInput.value) || 0;
    amountFlag.classList.toggle('hidden', amt <= 50000);
    updateLuhnHint();
  }

  function previewCurrentTransaction() {
    updateCheckerHints();
    renderResult(window.FraudEngine.evaluateTransaction(readForm()));
  }

  function applyPreset(presetKey) {
    const preset = PRESETS[presetKey];
    if (!preset) return;

    Object.entries(preset).forEach(([key, val]) => {
      const el = form.elements.namedItem(key);
      if (el) el.value = String(val);
    });

    syncSegmentedControls();
    previewCurrentTransaction();
  }

  function updateLuhnHint() {
    const check = window.FraudEngine.checkLuhn(cardInput.value);
    luhnHint.className = 'hint';

    if (check === null) {
      luhnHint.textContent = 'Accepts last 4 digits or a full card number (checked with Luhn).';
    } else if (check === true) {
      luhnHint.textContent = 'Full card number passes Luhn checksum.';
      luhnHint.classList.add('hint-ok');
    } else {
      luhnHint.textContent = 'Card number fails Luhn checksum (+35 risk).';
      luhnHint.classList.add('hint-error');
    }
  }

  function renderResult(result) {
    statusBadge.textContent = result.label;
    statusBadge.className = `badge badge-${result.status}`;

    scoreValue.textContent = String(result.score);
    const arcTotal = 220;
    gaugeArc.style.strokeDashoffset = String(arcTotal * (1 - result.score / 100));
    gaugeArc.setAttribute('class', `gauge-arc stroke-${result.status}`);

    recommendationBox.className = `recommendation rec-${result.status}`;
    recommendation.textContent = result.recommendation;

    signalsList.innerHTML = '';
    result.signals.forEach((sig) => {
      const li = document.createElement('li');
      li.className = `sig-${sig.level}`;

      const match = sig.text.match(/\s*\((\+\d+)\)$/);
      const mainText = match ? sig.text.slice(0, match.index) : sig.text;

      const textSpan = document.createElement('span');
      textSpan.textContent = mainText;
      li.appendChild(textSpan);

      if (match) {
        const ptsSpan = document.createElement('span');
        ptsSpan.className = 'signal-pts';
        ptsSpan.textContent = match[1];
        li.appendChild(ptsSpan);
      }

      signalsList.appendChild(li);
    });
  }

  function maskCard(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    if (!digits) return '••••';
    return `•••• ${digits.slice(-4)}`;
  }

  function renderHistory() {
    historyCount.textContent = String(history.length);

    if (history.length === 0) {
      historyEmpty.classList.remove('hidden');
      historyTable.classList.add('hidden');
      historyBody.innerHTML = '';
      return;
    }

    historyEmpty.classList.add('hidden');
    historyTable.classList.remove('hidden');
    historyBody.innerHTML = '';

    history.forEach((entry) => {
      const tr = document.createElement('tr');
      const catLabel = window.FraudEngine.CATEGORY_RISK[entry.tx.category]?.label || entry.tx.category;

      const cardTd = document.createElement('td');
      cardTd.textContent = maskCard(entry.tx.cardNumber);

      const amountTd = document.createElement('td');
      amountTd.textContent = formatInr(entry.tx.amount);

      const catTd = document.createElement('td');
      catTd.textContent = catLabel;

      const scoreTd = document.createElement('td');
      scoreTd.textContent = `${entry.result.score}/100`;

      const verdictTd = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `badge badge-${entry.result.status}`;
      badge.textContent = entry.result.label;
      verdictTd.appendChild(badge);

      tr.append(cardTd, amountTd, catTd, scoreTd, verdictTd);
      historyBody.appendChild(tr);
    });
  }

  function formatPct(val) {
    return `${(val * 100).toFixed(1)}%`;
  }

  function formatInr(val) {
    return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  }

  function renderConfusionMatrix() {
    const m = window.DMBICharts.computeMetrics(benchmarkData, activeThreshold);
    cmCutoffLabel.textContent = `Cutoff: Score ≥ ${activeThreshold}`;
    cmTn.textContent = String(m.tn);
    cmFp.textContent = String(m.fp);
    cmFn.textContent = String(m.fn);
    cmTp.textContent = String(m.tp);

    metricAcc.textContent = formatPct(m.accuracy);
    metricPrec.textContent = formatPct(m.precision);
    metricRec.textContent = formatPct(m.recall);
    metricF1.textContent = formatPct(m.f1);
  }

  function renderDashboard() {
    if (activeView !== 'dashboard') return;

    const summary = window.DMBICharts.computeDashboardSummary(benchmarkData, history, activeThreshold);
    kpiTotal.textContent = String(summary.totalCount);
    kpiTotalSub.textContent = `${benchmarkData.length} benchmark + ${history.length} your checks`;
    kpiFraud.textContent = String(summary.fraudCount);
    kpiFraudSub.textContent = `${(summary.fraudRate * 100).toFixed(1)}% of transactions`;
    kpiAccuracy.textContent = formatPct(summary.accuracy);
    kpiAvg.textContent = formatInr(Math.round(summary.avgAmount));

    window.DMBICharts.drawDonutChart(dashDonut, summary.statusSlices, summary.totalCount);
    window.DMBICharts.drawSingleBars(dashBars, summary.riskBands);

    dashDonutLegend.innerHTML = '';
    summary.statusSlices.forEach((slice) => {
      const pct = summary.totalCount ? ((slice.count / summary.totalCount) * 100).toFixed(1) : '0.0';
      const li = document.createElement('li');

      const left = document.createElement('span');
      left.className = 'donut-legend-left';
      const swatch = document.createElement('i');
      swatch.className = 'donut-swatch';
      swatch.style.background = slice.color;
      left.append(swatch, document.createTextNode(slice.label));

      const right = document.createElement('span');
      right.className = 'donut-legend-val';
      right.textContent = `${slice.count} (${pct}%)`;

      li.append(left, right);
      dashDonutLegend.appendChild(li);
    });

    // Latest 5 transactions (user checks first, then benchmark samples)
    const recentRows = [
      ...history.map((h) => ({
        source: `You (${maskCard(h.tx.cardNumber)})`,
        amount: h.tx.amount,
        category: h.tx.category,
        score: h.result.score,
        status: h.result.status,
        label: h.result.label,
      })),
      ...benchmarkData.slice(0, 5).map((b, idx) => ({
        source: `Sample #${idx + 1}`,
        amount: b.tx.amount,
        category: b.tx.category,
        score: b.score,
        status: b.status,
        label:
          b.status === 'fraud'
            ? 'Likely Fraud (High Risk)'
            : b.status === 'review'
              ? 'Suspicious (Needs Review)'
              : 'Legitimate (Low Risk)',
      })),
    ].slice(0, 5);

    dashRecentBody.innerHTML = '';
    recentRows.forEach((row) => {
      const tr = document.createElement('tr');
      const catLabel = window.FraudEngine.CATEGORY_RISK[row.category]?.label || row.category;

      const srcTd = document.createElement('td');
      srcTd.textContent = row.source;

      const amtTd = document.createElement('td');
      amtTd.textContent = formatInr(row.amount);

      const catTd = document.createElement('td');
      catTd.textContent = catLabel;

      const scoreTd = document.createElement('td');
      scoreTd.textContent = `${row.score}/100`;

      const verdictTd = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `badge badge-${row.status}`;
      badge.textContent = row.label;
      verdictTd.appendChild(badge);

      tr.append(srcTd, amtTd, catTd, scoreTd, verdictTd);
      dashRecentBody.appendChild(tr);
    });
  }

  function renderVisualizations() {
    if (activeView !== 'dmbi') return;
    window.DMBICharts.drawGroupedBars(barCanvas, categoryCounts);
    window.DMBICharts.drawGroupedBars(histogramCanvas, amountHistogram);
    window.DMBICharts.drawScatterPlot(scatterCanvas, benchmarkData, history, activeThreshold);
    renderConfusionMatrix();
  }

  function renderActiveCharts() {
    if (activeView === 'dashboard') renderDashboard();
    if (activeView === 'dmbi') renderVisualizations();
  }

  function closeSidebar() {
    sidebar.classList.remove('open');
    sidebarBackdrop.classList.add('hidden');
  }

  function switchView(viewKey) {
    if (!views[viewKey]) return;
    activeView = viewKey;

    Object.entries(views).forEach(([key, el]) => {
      el.classList.toggle('hidden', key !== viewKey);
    });

    navItems.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewKey);
    });

    pageTitle.textContent = VIEW_META[viewKey].title;
    pageSubtitle.textContent = VIEW_META[viewKey].subtitle;
    dashboardControls.classList.toggle('hidden', viewKey !== 'dashboard');
    checkerControls.classList.toggle('hidden', viewKey !== 'checker');
    dmbiControls.classList.toggle('hidden', viewKey !== 'dmbi');

    closeSidebar();

    if (viewKey === 'dashboard' || viewKey === 'dmbi') {
      requestAnimationFrame(renderActiveCharts);
    }
  }

  navItems.forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.jump));
  });

  menuToggle.addEventListener('click', () => {
    const isOpen = sidebar.classList.toggle('open');
    sidebarBackdrop.classList.toggle('hidden', !isOpen);
  });

  sidebarBackdrop.addEventListener('click', closeSidebar);

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });

  document.querySelectorAll('[data-threshold]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeThreshold = Number(btn.dataset.threshold) || 65;
      document.querySelectorAll('[data-threshold]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderVisualizations();
    });
  });

  document.querySelectorAll('.seg-group').forEach((group) => {
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      const hiddenInput = form.elements.namedItem(group.dataset.seg);
      if (!hiddenInput) return;
      hiddenInput.value = btn.dataset.value;
      syncSegmentedControls();
      previewCurrentTransaction();
    });
  });

  document.querySelectorAll('.quick-amt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      amountInput.value = btn.dataset.amt;
      previewCurrentTransaction();
    });
  });

  resetFormBtn.addEventListener('click', () => applyPreset('normal'));

  cardInput.addEventListener('input', previewCurrentTransaction);
  amountInput.addEventListener('input', previewCurrentTransaction);
  form.elements.namedItem('category').addEventListener('change', previewCurrentTransaction);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const tx = readForm();
    const result = window.FraudEngine.evaluateTransaction(tx);
    renderResult(result);

    history.unshift({ tx, result });
    if (history.length > 8) history.pop();
    renderHistory();
    renderActiveCharts();
  });

  clearBtn.addEventListener('click', () => {
    history.length = 0;
    renderHistory();
    renderActiveCharts();
  });

  window.addEventListener('resize', renderActiveCharts);

  // Initial render
  syncSegmentedControls();
  previewCurrentTransaction();
  renderHistory();
  switchView('dashboard');
})();
