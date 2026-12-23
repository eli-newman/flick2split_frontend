const {
  isDrinkItem,
  normalizeDrinkFlag,
  billHasDrinks,
  allocateCents,
  computeGuestShares,
} = require('../drinkTip');

const cents = (n) => Math.round(n * 100);
const sum = (arr, key) => arr.reduce((s, g) => s + g[key], 0);

describe('isDrinkItem', () => {
  test('missing field (old scans) is treated as food', () => {
    expect(isDrinkItem({ name: 'Burger', price: 10 })).toBe(false);
    expect(normalizeDrinkFlag({ name: 'Burger' }).is_drink).toBe(false);
  });
  test('true values', () => {
    expect(isDrinkItem({ is_drink: true })).toBe(true);
    expect(isDrinkItem({ is_drink: 'true' })).toBe(true);
  });
  test('false values', () => {
    expect(isDrinkItem({ is_drink: false })).toBe(false);
    expect(isDrinkItem({ is_drink: 'false' })).toBe(false);
    expect(isDrinkItem(null)).toBe(false);
  });
  test('billHasDrinks', () => {
    expect(billHasDrinks([{ price: 1 }, { price: 2, is_drink: true }])).toBe(true);
    expect(billHasDrinks([{ price: 1 }])).toBe(false);
  });
});

describe('computeGuestShares', () => {
  // Burger 20 (Alice), Pasta 30 (Bob), 2 beers 16 (Bob), wine 14 (Alice shared? no)
  const bill = { subtotal: 80, tax: 8, tip: 16 };

  test('no drinks: same as proportional split', () => {
    const guests = [
      { name: 'A', items: [{ price: 20 }] },
      { name: 'B', items: [{ price: 60 }] },
    ];
    const on = computeGuestShares(guests, bill, { noTipOnDrinks: true });
    const off = computeGuestShares(guests, bill, { noTipOnDrinks: false });
    expect(on.map((g) => g.tip)).toEqual(off.map((g) => g.tip));
    expect(on[0].tip).toBeCloseTo(4);
    expect(on[1].tip).toBeCloseTo(12);
  });

  test('old scans without is_drink behave like no drinks', () => {
    const guests = [
      { name: 'A', items: [{ name: 'Beer', price: 20 }] },
      { name: 'B', items: [{ name: 'Pasta', price: 60 }] },
    ];
    const res = computeGuestShares(guests, bill, { noTipOnDrinks: true, allAssigned: true });
    expect(res[0].tip).toBeCloseTo(4);
    expect(res[1].tip).toBeCloseTo(12);
  });

  test('no tip on drinks: tip follows non-drink items only, tax unchanged', () => {
    // A: burger 20 + wine 14 = 34 ; B: pasta 30 + beers 16 = 46
    const guests = [
      { name: 'A', items: [{ price: 20 }, { price: 14, is_drink: true }] },
      { name: 'B', items: [{ price: 30 }, { price: 16, is_drink: true }] },
    ];
    const res = computeGuestShares(guests, bill, { noTipOnDrinks: true, allAssigned: true });
    // non-drink base = 50; tip 16 -> A 16*20/50 = 6.40, B 16*30/50 = 9.60
    expect(res[0].tip).toBeCloseTo(6.4);
    expect(res[1].tip).toBeCloseTo(9.6);
    // tax stays proportional to full subtotal: 8*34/80 = 3.40, 8*46/80 = 4.60
    expect(res[0].tax).toBeCloseTo(3.4);
    expect(res[1].tax).toBeCloseTo(4.6);
    expect(cents(sum(res, 'tip'))).toBe(cents(bill.tip));
    expect(cents(sum(res, 'total'))).toBe(cents(bill.subtotal + bill.tax + bill.tip));
  });

  test('toggle off: drinks are tipped like food', () => {
    const guests = [
      { name: 'A', items: [{ price: 20 }, { price: 14, is_drink: true }] },
      { name: 'B', items: [{ price: 30 }, { price: 16, is_drink: true }] },
    ];
    const res = computeGuestShares(guests, bill, { noTipOnDrinks: false, allAssigned: true });
    expect(res[0].tip).toBeCloseTo(6.8);
    expect(res[1].tip).toBeCloseTo(9.2);
  });

  test('guest with only drinks pays no tip', () => {
    const guests = [
      { name: 'DrinksOnly', items: [{ price: 30, is_drink: true }] },
      { name: 'Food', items: [{ price: 50 }] },
    ];
    const res = computeGuestShares(guests, bill, { noTipOnDrinks: true, allAssigned: true });
    expect(res[0].tip).toBe(0);
    expect(res[1].tip).toBeCloseTo(16);
    expect(res[0].tax).toBeCloseTo(3);
  });

  test('all drinks: falls back to subtotal proportion', () => {
    const guests = [
      { name: 'A', items: [{ price: 20, is_drink: true }] },
      { name: 'B', items: [{ price: 60, is_drink: true }] },
    ];
    const res = computeGuestShares(guests, bill, { noTipOnDrinks: true, allAssigned: true });
    expect(res[0].tip).toBeCloseTo(4);
    expect(res[1].tip).toBeCloseTo(12);
    expect(cents(sum(res, 'tip'))).toBe(1600);
  });

  test('shared drink: each part keeps the drink flag', () => {
    // A beer of 10 split 2 ways between A and B; A also has food 30, B food 10. subtotal 50
    const guests = [
      { name: 'A', items: [{ price: 30 }, { price: 5, is_drink: true, isSplit: true }] },
      { name: 'B', items: [{ price: 10 }, { price: 5, is_drink: true, isSplit: true }] },
    ];
    const b = { subtotal: 50, tax: 5, tip: 10 };
    const res = computeGuestShares(guests, b, { noTipOnDrinks: true, allAssigned: true });
    // non-drink base 40: A 10*30/40 = 7.50, B 10*10/40 = 2.50
    expect(res[0].tip).toBeCloseTo(7.5);
    expect(res[1].tip).toBeCloseTo(2.5);
  });

  test('rounding: tips add up to the bill tip to the cent', () => {
    const b = { subtotal: 30, tax: 2.66, tip: 10 };
    const guests = [
      { name: 'A', items: [{ price: 10 }] },
      { name: 'B', items: [{ price: 10 }] },
      { name: 'C', items: [{ price: 10, is_drink: false }, { price: 0.0 }] },
    ];
    const res = computeGuestShares(guests, b, { noTipOnDrinks: true, allAssigned: true });
    expect(res.map((g) => cents(g.tip)).reduce((a, c) => a + c, 0)).toBe(1000);
    // 3.333... each -> 3.34, 3.33, 3.33
    expect(res.map((g) => g.tip).sort()).toEqual([3.33, 3.33, 3.34]);
  });

  test('rounding with drinks and awkward prices', () => {
    const b = { subtotal: 57.37, tax: 5.13, tip: 9.99 };
    const guests = [
      { name: 'A', items: [{ price: 12.33 }, { price: 7.5, is_drink: true }] },
      { name: 'B', items: [{ price: 9.99 }, { price: 3.33, is_drink: true }] },
      { name: 'C', items: [{ price: 24.22, is_drink: true }] },
    ];
    const res = computeGuestShares(guests, b, { noTipOnDrinks: true, allAssigned: true });
    expect(res.map((g) => cents(g.tip)).reduce((a, c) => a + c, 0)).toBe(999);
    expect(res[2].tip).toBe(0);
  });

  test('partial assignment does not force rounding to full tip', () => {
    const guests = [{ name: 'A', items: [{ price: 20 }] }];
    const res = computeGuestShares(guests, bill, { noTipOnDrinks: true, allAssigned: false });
    expect(res[0].tip).toBeCloseTo(4);
  });

  test('zero subtotal does not produce NaN', () => {
    const guests = [{ name: 'A', items: [{ price: 0 }] }];
    const res = computeGuestShares(guests, { subtotal: 0, tax: 0, tip: 0 }, { allAssigned: true });
    expect(res[0].tip).toBe(0);
    expect(res[0].total).toBe(0);
  });
});

describe('allocateCents', () => {
  test('sums exactly', () => {
    const r = allocateCents([1 / 3, 1 / 3, 1 / 3], 1);
    expect(r.reduce((a, b) => a + Math.round(b * 100), 0)).toBe(100);
  });
  test('empty', () => {
    expect(allocateCents([], 5)).toEqual([]);
  });
});
