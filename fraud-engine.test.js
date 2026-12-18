const test = require('node:test');
const assert = require('node:assert/strict');
const { checkLuhn, evaluateTransaction } = require('./fraud-engine.js');
const {
  createBenchmarkDataset,
  computeMetrics,
  computeCategoryCounts,
  computeAmountHistogram,
  computeDashboardSummary,
} = require('./dmbi-charts.js');

test('checkLuhn handles last 4 digits and full card numbers', () => {
  assert.equal(checkLuhn('4242'), null);
  assert.equal(checkLuhn('4111111111111111'), true);
  assert.equal(checkLuhn('4111 1111 1111 1112'), false);
  assert.equal(checkLuhn('123456'), false);
});

test('low-risk everyday transaction scores as legitimate', () => {
  const res = evaluateTransaction({
    cardNumber: '4242',
    amount: 3500,
    category: 'grocery',
    channel: 'in_person',
    location: 'home',
    timeOfDay: 'day',
    velocity: 'normal',
  });
  assert.equal(res.status, 'legitimate');
  assert.ok(res.score < 35);
});

test('amounts exceeding ₹50,000 trigger sensitive risk elevation', () => {
  const at50k = evaluateTransaction({
    cardNumber: '4242',
    amount: 50000,
    category: 'grocery',
    channel: 'in_person',
    location: 'home',
    timeOfDay: 'day',
    velocity: 'normal',
  });
  const over50k = evaluateTransaction({
    cardNumber: '4242',
    amount: 50001,
    category: 'grocery',
    channel: 'in_person',
    location: 'home',
    timeOfDay: 'day',
    velocity: 'normal',
  });
  assert.equal(at50k.status, 'legitimate');
  assert.equal(over50k.status, 'review');
  assert.ok(over50k.score - at50k.score >= 15);
});

test('moderate-risk transaction scores as review', () => {
  const res = evaluateTransaction({
    cardNumber: '4242',
    amount: 55000,
    category: 'electronics',
    channel: 'online',
    location: 'home',
    timeOfDay: 'day',
    velocity: 'normal',
  });
  assert.equal(res.status, 'review');
  assert.ok(res.score >= 35 && res.score < 65);
});

test('high-risk transaction scores as fraud', () => {
  const res = evaluateTransaction({
    cardNumber: '4242',
    amount: 185000,
    category: 'transfer',
    channel: 'online',
    location: 'foreign',
    timeOfDay: 'night',
    velocity: 'spike',
  });
  assert.equal(res.status, 'fraud');
  assert.ok(res.score >= 65);
});

test('DMBI benchmark dataset produces valid metrics, categories, and histogram bins', () => {
  const data = createBenchmarkDataset(120);
  assert.equal(data.length, 120);

  const metrics = computeMetrics(data, 65);
  assert.equal(metrics.tp + metrics.fp + metrics.fn + metrics.tn, 120);
  assert.ok(metrics.accuracy > 0.7 && metrics.accuracy <= 1);
  assert.ok(metrics.f1 > 0.5 && metrics.f1 <= 1);

  const cats = computeCategoryCounts(data);
  assert.equal(cats.length, 6);
  const catTotal = cats.reduce((s, c) => s + c.legit + c.fraud, 0);
  assert.equal(catTotal, 120);

  const hist = computeAmountHistogram(data);
  assert.equal(hist.length, 5);
  const histTotal = hist.reduce((s, b) => s + b.legit + b.fraud, 0);
  assert.equal(histTotal, 120);

  const summary = computeDashboardSummary(data, [], 65);
  assert.equal(summary.totalCount, 120);
  assert.equal(summary.legitCount + summary.reviewCount + summary.fraudCount, 120);
  assert.ok(summary.avgAmount > 0);
});
