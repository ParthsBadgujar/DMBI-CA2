(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FraudEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CATEGORY_RISK = {
    grocery: { label: 'Grocery / Everyday Retail', points: 0, note: null },
    dining: { label: 'Dining & Restaurants', points: 2, note: null },
    travel: { label: 'Travel & Airlines', points: 10, note: 'Travel purchases carry moderate chargeback risk (+10)' },
    electronics: { label: 'Electronics', points: 14, note: 'High-resale electronics category (+14)' },
    digital: { label: 'Online / Digital Goods', points: 16, note: 'Digital goods are frequently targeted (+16)' },
    transfer: { label: 'Crypto / Money Transfer', points: 26, note: 'High-risk cash-equivalent / transfer merchant (+26)' },
  };

  /**
   * Validate a full card number using the Luhn checksum algorithm.
   * Returns null if only last 4 digits were provided, or boolean for full numbers.
   */
  function checkLuhn(rawInput) {
    const digits = String(rawInput || '').replace(/\D/g, '');
    if (digits.length <= 4) {
      return null;
    }
    if (digits.length < 13 || digits.length > 19) {
      return false;
    }

    let sum = 0;
    let shouldDouble = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let d = Number(digits[i]);
      if (shouldDouble) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
      shouldDouble = !shouldDouble;
    }
    return sum % 10 === 0;
  }

  /**
   * Evaluate a transaction and return a risk score (0-100), verdict, and triggered signals.
   */
  function evaluateTransaction(tx) {
    const signals = [];
    let score = 4; // low baseline noise

    const amount = Math.max(0, Number(tx.amount) || 0);
    const channel = tx.channel === 'online' ? 'online' : 'in_person';
    const location = tx.location === 'foreign' ? 'foreign' : 'home';
    const timeOfDay = tx.timeOfDay === 'night' ? 'night' : 'day';
    const velocity = ['normal', 'elevated', 'spike'].includes(tx.velocity) ? tx.velocity : 'normal';
    const category = CATEGORY_RISK[tx.category] ? tx.category : 'grocery';

    // 1. Card number Luhn check (if full card number entered)
    const luhnResult = checkLuhn(tx.cardNumber);
    if (luhnResult === false) {
      score += 35;
      signals.push({ level: 'high', text: 'Card number fails Luhn checksum validation (+35)' });
    }

    // 2. Transaction amount (INR, sensitive above ₹50,000)
    const formattedAmt = `₹${amount.toLocaleString('en-IN')}`;
    if (amount >= 100000) {
      score += 42;
      signals.push({ level: 'high', text: `Extreme transaction amount (${formattedAmt}, >= ₹1,00,000) (+42)` });
    } else if (amount > 50000) {
      score += 34;
      signals.push({ level: 'high', text: `High-value transaction exceeding ₹50,000 (${formattedAmt}) (+34)` });
    } else if (amount >= 20000) {
      score += 16;
      signals.push({ level: 'medium', text: `Elevated transaction amount (${formattedAmt}) (+16)` });
    } else if (amount >= 8000) {
      score += 7;
      signals.push({ level: 'low', text: `Above-average purchase size (${formattedAmt}) (+7)` });
    }

    // 3. Merchant category
    const catInfo = CATEGORY_RISK[category];
    if (catInfo.points > 0) {
      score += catInfo.points;
      if (catInfo.note) {
        signals.push({
          level: catInfo.points >= 20 ? 'high' : 'medium',
          text: catInfo.note,
        });
      }
    }

    // 4. Channel (card-not-present vs chip/tap)
    if (channel === 'online') {
      score += 12;
      signals.push({ level: 'low', text: 'Card-not-present (online) transaction (+12)' });
    }

    // 5. Location mismatch
    if (location === 'foreign') {
      score += 22;
      signals.push({ level: 'high', text: 'Merchant country differs from cardholder home country (+22)' });
    }

    // 6. Time of day
    if (timeOfDay === 'night') {
      score += 10;
      signals.push({ level: 'medium', text: 'Late-night activity between 10 PM and 6 AM (+10)' });
    }

    // 7. Velocity (transactions in past hour)
    if (velocity === 'spike') {
      score += 28;
      signals.push({ level: 'high', text: 'Rapid velocity spike: 4+ transactions in the last hour (+28)' });
    } else if (velocity === 'elevated') {
      score += 12;
      signals.push({ level: 'medium', text: 'Elevated frequency: 2–3 transactions in the last hour (+12)' });
    }

    // 8. Compound pattern bonus (foreign + online + high amount)
    if (channel === 'online' && location === 'foreign' && amount >= 25000) {
      score += 12;
      signals.push({ level: 'high', text: 'Combined pattern: high-value foreign online purchase (+12)' });
    }

    score = Math.min(100, Math.max(0, Math.round(score)));

    let status = 'legitimate';
    let label = 'Legitimate (Low Risk)';
    let recommendation = 'Approve transaction normally.';

    if (score >= 65) {
      status = 'fraud';
      label = 'Likely Fraud (High Risk)';
      recommendation = 'Block transaction and send cardholder verification alert.';
    } else if (score >= 35) {
      status = 'review';
      label = 'Suspicious (Needs Review)';
      recommendation = 'Trigger step-up verification (OTP / 3D Secure) before approval.';
    }

    if (signals.length === 0) {
      signals.push({ level: 'ok', text: 'No unusual risk indicators detected.' });
    }

    return {
      score,
      status,
      label,
      recommendation,
      signals,
      luhnValid: luhnResult,
    };
  }

  return {
    CATEGORY_RISK,
    checkLuhn,
    evaluateTransaction,
  };
});
