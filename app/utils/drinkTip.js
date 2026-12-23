/**
 * Drink tagging and tip allocation helpers.
 *
 * Items may carry a boolean is_drink. Items saved before drink tagging
 * existed don't have the field, and are treated as food (false).
 */

/** True only when the item is explicitly flagged as a drink. */
export function isDrinkItem(item) {
  if (!item) return false;
  const v = item.is_drink;
  if (v === true || v === 1) return true;
  if (typeof v === 'string') {
    return ['true', 'yes', '1'].includes(v.trim().toLowerCase());
  }
  return false;
}

/** Normalize an item so is_drink is always a boolean. */
export function normalizeDrinkFlag(item) {
  return { ...item, is_drink: isDrinkItem(item) };
}

/** True if any item on the bill is flagged as a drink. */
export function billHasDrinks(items) {
  return Array.isArray(items) && items.some(isDrinkItem);
}

const toNumber = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

const sumPrices = (items, predicate = () => true) =>
  (items || []).reduce((sum, item) => (predicate(item) ? sum + toNumber(item.price) : sum), 0);

/** Round to cents (half up, tolerant of float noise). */
export function roundCents(amount) {
  return Math.round((toNumber(amount) + Number.EPSILON) * 100) / 100;
}

/**
 * Split a target amount (in currency units) across raw shares so the rounded
 * cents add up exactly to the target rounded to cents (largest remainder method).
 */
export function allocateCents(rawShares, target) {
  const n = rawShares.length;
  if (n === 0) return [];
  const targetCents = Math.round(toNumber(target) * 100 + 1e-7);
  const rawCents = rawShares.map((s) => toNumber(s) * 100);
  const floors = rawCents.map((c) => Math.floor(c + 1e-7));
  let leftover = targetCents - floors.reduce((a, b) => a + b, 0);
  const result = floors.slice();
  const byRemainder = rawCents
    .map((c, i) => ({ i, frac: c - Math.floor(c + 1e-7) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);

  if (leftover > 0) {
    for (let k = 0; k < leftover; k++) {
      result[byRemainder[k % n].i] += 1;
    }
  } else if (leftover < 0) {
    // Raw shares sum to more than the target (shouldn't normally happen):
    // take cents back from the smallest remainders first.
    const reversed = byRemainder.slice().reverse();
    let k = 0;
    let guard = 0;
    while (leftover < 0 && guard < n * 100000) {
      const idx = reversed[k % n].i;
      if (result[idx] > 0 || targetCents < 0) {
        result[idx] -= 1;
        leftover += 1;
      }
      k += 1;
      guard += 1;
    }
  }
  return result.map((c) => c / 100);
}

/**
 * Compute each guest's subtotal, tax, tip and total.
 *
 * guests: [{ items: [...] , ... }]
 * bill:   { subtotal, tax, tip }
 * options:
 *   noTipOnDrinks: when true (and the bill has drinks), tip is split in
 *     proportion to each guest's non-drink items. Tax always stays
 *     proportional to the guest's full subtotal.
 *   allAssigned: when true, tip shares are rounded to cents so they add up
 *     exactly to the bill's tip. Tax keeps the existing proportional behavior.
 *
 * If every item on the bill is a drink, there is no non-drink base, so the
 * tip falls back to the normal subtotal proportion.
 */
export function computeGuestShares(guests, bill, options = {}) {
  const { noTipOnDrinks = true, allAssigned = false } = options;
  const list = guests || [];
  const billSubtotal = toNumber(bill?.subtotal);
  const billTax = toNumber(bill?.tax);
  const billTip = toNumber(bill?.tip);

  const allItems = list.flatMap((g) => g.items || []);
  const excludeDrinks = !!noTipOnDrinks && billHasDrinks(allItems);
  const nonDrinkBase = sumPrices(allItems, (i) => !isDrinkItem(i));
  const useNonDrinkBase = excludeDrinks && nonDrinkBase > 0;

  const raw = list.map((g) => {
    const items = g.items || [];
    const subtotal = sumPrices(items);
    const proportion = billSubtotal > 0 ? subtotal / billSubtotal : 0;
    const tax = billTax * proportion;

    let tip;
    if (useNonDrinkBase) {
      const guestNonDrink = sumPrices(items, (i) => !isDrinkItem(i));
      tip = billTip * (guestNonDrink / nonDrinkBase);
    } else {
      tip = billTip * proportion;
    }
    return { subtotal, tax, tip };
  });

  // Tax keeps the existing (unrounded) proportional behavior.
  const taxes = raw.map((r) => r.tax);
  let tips = raw.map((r) => r.tip);
  if (allAssigned && list.length > 0) {
    tips = allocateCents(tips, billTip);
  }

  return list.map((g, i) => {
    const subtotal = raw[i].subtotal;
    const tax = taxes[i];
    const tip = tips[i];
    return { ...g, subtotal, tax, tip, total: subtotal + tax + tip };
  });
}
