// XOLOLO 2026-12-21 — regression tests para el bug CRM "buyer con
// cuenta Sharetribe aparece como SELLER y gana explicit_portfolio".

const { isActualSeller, toSellerSnapshot } = require('./contactSellerLookup');

describe('isActualSeller — bug fix 2026-12-21', () => {
  test('buyer puro (sin sellerMode ni subscription) → NO es seller', () => {
    expect(
      isActualSeller({
        publicData: {},
        metadata: {},
      })
    ).toBe(false);
  });

  test('user con solo displayName y nada más → NO es seller', () => {
    expect(
      isActualSeller({
        publicData: { someOther: 'field' },
        metadata: { foo: 'bar' },
      })
    ).toBe(false);
  });

  test('sellerMode="store" → SÍ es seller', () => {
    expect(
      isActualSeller({
        publicData: { sellerMode: 'store' },
        metadata: {},
      })
    ).toBe(true);
  });

  test('sellerMode="casual_reseller" → SÍ es seller', () => {
    expect(
      isActualSeller({
        publicData: { sellerMode: 'casual_reseller' },
        metadata: {},
      })
    ).toBe(true);
  });

  test('sellerMode con valor no canónico ("random") → NO es seller', () => {
    expect(
      isActualSeller({
        publicData: { sellerMode: 'random' },
        metadata: {},
      })
    ).toBe(false);
  });

  test('xololoSubscription presente → SÍ es seller (aunque no tenga sellerMode)', () => {
    expect(
      isActualSeller({
        publicData: {},
        metadata: { xololoSubscription: { status: 'active', plan: 'annual' } },
      })
    ).toBe(true);
  });

  test('sellerSince presente → SÍ es seller', () => {
    expect(
      isActualSeller({
        publicData: {},
        metadata: { sellerSince: '2026-01-01' },
      })
    ).toBe(true);
  });

  test('verified badge boolean true → SÍ es seller', () => {
    expect(
      isActualSeller({
        publicData: { xololoVerified: true },
        metadata: {},
      })
    ).toBe(true);
  });

  test('verified badge objeto {active:true} → SÍ es seller', () => {
    expect(
      isActualSeller({
        publicData: { xololoVerified: { active: true } },
        metadata: {},
      })
    ).toBe(true);
  });
});

describe('toSellerSnapshot — devuelve null para buyers', () => {
  const makeUser = (publicData = {}, metadata = {}) => ({
    id: { uuid: 'abc-123' },
    attributes: { profile: { displayName: 'Salva Borrego', publicData, metadata } },
  });

  test('buyer puro → null (NO genera linkedSeller en el ticket)', () => {
    const r = toSellerSnapshot(makeUser());
    expect(r).toBeNull();
  });

  test('user con sellerMode=store → devuelve snapshot', () => {
    const r = toSellerSnapshot(makeUser({ sellerMode: 'store' }));
    expect(r).not.toBeNull();
    expect(r.userId).toBe('abc-123');
    expect(r.sellerMode).toBe('store');
  });

  test('user con subscription activa pero sin sellerMode → devuelve snapshot', () => {
    const r = toSellerSnapshot(
      makeUser({}, { xololoSubscription: { status: 'active', plan: 'annual' } })
    );
    expect(r).not.toBeNull();
    expect(r.subscription?.status).toBe('active');
  });
});
