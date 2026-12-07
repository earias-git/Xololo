// XOLOLO 2026-12-07 — PR 1 backbone de quotes: tests de schema + gate.
// Storage R2 no se testea aquí (necesita credenciales reales); se
// cubre con e2e cuando el PR 1 se valida en dev.

const {
  validateCreateQuoteInput,
  buildQuoteShape,
  maybeExpire,
  randToken,
  randId,
} = require('./quotesSchema');
const { canSendQuote } = require('./quotesGate');

// -------- validateCreateQuoteInput --------

const baseValidInput = () => ({
  items: [
    { listingId: 'L1', quantity: 2 },
    { listingId: 'L2', quantity: 10, itemDiscount: { kind: 'percentage', value: 10 } },
  ],
  generalDiscount: { kind: 'percentage', value: 5 },
  buyerMeta: { name: 'Alicia', email: 'alicia@example.com' },
  delivery: { method: 'pickup' },
  ttlDays: 7,
});

describe('validateCreateQuoteInput', () => {
  test('input válido pasa', () => {
    const r = validateCreateQuoteInput(baseValidInput());
    expect(r.valid).toBe(true);
    expect(r.errors).toEqual([]);
  });

  test('items vacíos → error', () => {
    const input = { ...baseValidInput(), items: [] };
    const r = validateCreateQuoteInput(input);
    expect(r.valid).toBe(false);
    expect(r.errors.find(e => e.field === 'items')).toBeTruthy();
  });

  test('item con qty 0 → error', () => {
    const input = baseValidInput();
    input.items[0].quantity = 0;
    const r = validateCreateQuoteInput(input);
    expect(r.valid).toBe(false);
    expect(r.errors.find(e => e.field === 'items[0].quantity')).toBeTruthy();
  });

  test('descuento por item fuera de rango → error', () => {
    const input = baseValidInput();
    input.items[1].itemDiscount = { kind: 'percentage', value: 150 };
    const r = validateCreateQuoteInput(input);
    expect(r.valid).toBe(false);
  });

  test('descuento fixed_mxn_subunits acepta integer', () => {
    const input = baseValidInput();
    input.generalDiscount = { kind: 'fixed_mxn_subunits', value: 10000 };
    const r = validateCreateQuoteInput(input);
    expect(r.valid).toBe(true);
  });

  test('buyerMeta sin nombre → error', () => {
    const input = baseValidInput();
    input.buyerMeta.name = '';
    const r = validateCreateQuoteInput(input);
    expect(r.valid).toBe(false);
    expect(r.errors.find(e => e.field === 'buyerMeta.name')).toBeTruthy();
  });

  test('buyerMeta sin email ni phone → error', () => {
    const input = baseValidInput();
    input.buyerMeta = { name: 'Juan' };
    const r = validateCreateQuoteInput(input);
    expect(r.valid).toBe(false);
    expect(r.errors.find(e => e.field === 'buyerMeta.contact')).toBeTruthy();
  });

  test('delivery skydropxCarrier requiere peso + dims', () => {
    const input = baseValidInput();
    input.delivery = { method: 'skydropxCarrier' };
    const r = validateCreateQuoteInput(input);
    expect(r.valid).toBe(false);
    expect(r.errors.find(e => e.field === 'delivery.weightKg')).toBeTruthy();
    expect(r.errors.find(e => e.field === 'delivery.lengthCm')).toBeTruthy();
  });

  test('delivery skydropxCarrier con peso + dims → ok', () => {
    const input = baseValidInput();
    input.delivery = {
      method: 'skydropxCarrier',
      weightKg: 5,
      lengthCm: 25,
      widthCm: 25,
      heightCm: 50,
    };
    const r = validateCreateQuoteInput(input);
    expect(r.valid).toBe(true);
  });

  test('delivery localDelivery requiere priceSubunits', () => {
    const input = baseValidInput();
    input.delivery = { method: 'localDelivery' };
    const r = validateCreateQuoteInput(input);
    expect(r.valid).toBe(false);
    expect(r.errors.find(e => e.field === 'delivery.priceSubunits')).toBeTruthy();
  });

  test('ttlDays fuera del set permitido → error', () => {
    const input = baseValidInput();
    input.ttlDays = 10;
    const r = validateCreateQuoteInput(input);
    expect(r.valid).toBe(false);
  });
});

// -------- buildQuoteShape --------

describe('buildQuoteShape', () => {
  test('construye shape con id, token, status draft y expiresAt futuro', () => {
    const q = buildQuoteShape({
      sellerId: 'seller-1',
      input: baseValidInput(),
      legalSnapshot: { displayName: 'Vivero X' },
    });
    expect(q.id).toMatch(/^[a-f0-9]{32}$/);
    expect(q.token).toHaveLength(12);
    expect(q.sellerId).toBe('seller-1');
    expect(q.status).toBe('draft');
    expect(q.viewedAt).toBeNull();
    expect(q.acceptedAt).toBeNull();
    expect(new Date(q.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(q.items).toHaveLength(2);
    expect(q.legalSnapshot?.displayName).toBe('Vivero X');
  });

  test('RFC en upperCase', () => {
    const input = baseValidInput();
    input.buyerMeta.rfc = 'xaxx010101000';
    const q = buildQuoteShape({ sellerId: 's1', input });
    expect(q.buyerMeta.rfc).toBe('XAXX010101000');
  });
});

// -------- maybeExpire --------

describe('maybeExpire', () => {
  test('quote fresca no expira', () => {
    const q = buildQuoteShape({ sellerId: 's1', input: baseValidInput() });
    expect(maybeExpire(q).status).toBe('draft');
  });

  test('quote con expiresAt pasado → expired', () => {
    const q = buildQuoteShape({ sellerId: 's1', input: baseValidInput() });
    q.expiresAt = new Date(Date.now() - 1000).toISOString();
    expect(maybeExpire(q).status).toBe('expired');
  });

  test('accepted no se sobrescribe', () => {
    const q = buildQuoteShape({ sellerId: 's1', input: baseValidInput() });
    q.expiresAt = new Date(Date.now() - 1000).toISOString();
    q.status = 'accepted';
    expect(maybeExpire(q).status).toBe('accepted');
  });
});

// -------- tokens / ids --------

describe('tokens', () => {
  test('tokens son únicos (prob)', () => {
    const t1 = randToken();
    const t2 = randToken();
    expect(t1).not.toBe(t2);
    expect(t1).toHaveLength(12);
  });
  test('ids son únicos (prob)', () => {
    const i1 = randId();
    const i2 = randId();
    expect(i1).not.toBe(i2);
  });
});

// -------- canSendQuote --------

describe('canSendQuote', () => {
  const mkUser = ({ mode = 'store', subStatus = 'active' } = {}) => ({
    attributes: {
      profile: {
        publicData: { sellerMode: mode },
        metadata: subStatus ? { xololoSubscription: { status: subStatus } } : {},
      },
    },
  });

  test('store con status active → allowed', () => {
    expect(canSendQuote(mkUser({ mode: 'store', subStatus: 'active' })).allowed).toBe(true);
  });

  test('store en past_due (ventana de gracia ADR-007) → allowed', () => {
    expect(canSendQuote(mkUser({ mode: 'store', subStatus: 'past_due' })).allowed).toBe(true);
  });

  test('casual_reseller → NO allowed', () => {
    const r = canSendQuote(mkUser({ mode: 'casual_reseller', subStatus: 'active' }));
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe('casual_reseller_not_allowed');
  });

  test('store sin suscripción → NO allowed', () => {
    const r = canSendQuote(mkUser({ mode: 'store', subStatus: null }));
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe('subscription_not_active');
  });

  test('store con status canceled → NO allowed', () => {
    const r = canSendQuote(mkUser({ mode: 'store', subStatus: 'canceled' }));
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe('subscription_not_active');
  });
});
