const {
  collectTxFees,
  buildFeeItems,
  sellerReceptor,
  isLastDayOfMonthMx,
  runMonthlyFeeInvoicing,
  flagFeeCreditNoteOnCancel,
  buildSubscriptionItems,
  issueSubscriptionCfdi,
} = require('./xololoIssuer');
const feeJob = require('../jobs/xololo-fee-invoices');

const money = amount => ({ amount, currency: 'MXN' });
const li = (code, lineTotal, includeFor) => ({
  code,
  unitPrice: money(Math.abs(lineTotal)),
  quantity: 1,
  lineTotal: money(lineTotal),
  includeFor,
  reversal: false,
});

const NOW = new Date('2026-12-31T21:30:00-06:00');

const txFixture = ({
  id,
  sellerId = 'seller-1',
  mode = 'carrier',
  paidAt = '2026-12-10T18:00:00Z',
  lastTransition = 'transition/mark-delivered',
  metadata = {},
}) => ({
  id: { uuid: id },
  attributes: {
    createdAt: paidAt,
    lastTransition,
    transitions: [{ transition: 'transition/confirm-payment', createdAt: paidAt }],
    protectedData: { xololoShipping: { mode } },
    metadata,
    lineItems: [
      li('line-item/item', 50000, ['customer', 'provider']),
      li('line-item/shipping-fee', 15000, ['customer', 'provider']),
      li('line-item/shipping-insurance', 2500, ['customer']),
      li('line-item/provider-commission', -2088, ['provider']),
      li('line-item/xololo-service-fee', -1624, ['provider']),
    ],
  },
  relationships: { provider: { data: { id: { uuid: sellerId }, type: 'user' } } },
});

const sellerFixture = (id, billing = {}, email = `${id}@example.com`) => ({
  id: { uuid: id },
  type: 'user',
  attributes: {
    email,
    profile: { displayName: `Negocio ${id}`, metadata: { xololoBilling: billing } },
  },
});

describe('collectTxFees / buildFeeItems', () => {
  test('cargos de Xololo + guía Skydropx + seguro; el producto no entra', () => {
    const totals = collectTxFees(txFixture({ id: 't1' }));
    expect(totals).toEqual({
      'line-item/provider-commission': 2088,
      'line-item/xololo-service-fee': 1624,
      'line-item/shipping-fee': 15000,
      'line-item/shipping-insurance': 2500,
    });
    expect(buildFeeItems(totals)).toEqual([
      expect.objectContaining({
        description: 'Procesamiento de pago',
        unitPrice: 20.88,
        productKey: '84121600',
      }),
      expect.objectContaining({
        description: 'Cargo administrativo por venta',
        unitPrice: 16.24,
        productKey: '81112106',
      }),
      expect.objectContaining({
        description: 'Guía de paquetería',
        unitPrice: 150,
        productKey: '78102203',
      }),
      expect.objectContaining({
        description: 'Seguro de envío',
        unitPrice: 25,
        productKey: '84131504',
        taxes: [{ type: 'IVA', rate: 0.16, inclusive: true }],
      }),
    ]);
  });

  test('envío por entrega local no es guía de Xololo', () => {
    expect(
      collectTxFees(txFixture({ id: 't1', mode: 'localDelivery' }))['line-item/shipping-fee']
    ).toBeUndefined();
  });

  test('comisión de vendedor particular', () => {
    const tx = txFixture({ id: 't1' });
    tx.attributes.lineItems.push(li('line-item/xololo-casual-commission', -3480, ['provider']));
    expect(buildFeeItems(collectTxFees(tx))).toContainEqual(
      expect.objectContaining({
        description: 'Comisión por venta',
        unitPrice: 34.8,
        productKey: '80141600',
      })
    );
  });
});

describe('sellerReceptor', () => {
  test('Constancia válida → factura directa; uso según régimen', () => {
    expect(
      sellerReceptor(sellerFixture('s', { clientId: 'c1', csf: { regimenFiscal: '626' } }))
    ).toEqual({
      kind: 'invoice',
      clientId: 'c1',
      use: 'G03',
    });
    expect(
      sellerReceptor(sellerFixture('s', { clientId: 'c1', csf: { regimenFiscal: '616' } })).use
    ).toBe('S01');
  });

  test('sin Constancia, EFOS o datos no válidos → recibo', () => {
    expect(sellerReceptor(sellerFixture('s')).kind).toBe('receipt');
    expect(sellerReceptor(sellerFixture('s', { clientId: 'c1', efosBlocked: true })).kind).toBe(
      'receipt'
    );
    expect(
      sellerReceptor(
        sellerFixture('s', { clientId: 'c1', validation: { fiscalStatus: 'not_valid' } })
      ).kind
    ).toBe('receipt');
  });
});

test('isLastDayOfMonthMx usa la fecha de CDMX', () => {
  expect(isLastDayOfMonthMx(new Date('2026-12-31T21:00:00-06:00'))).toBe(true);
  expect(isLastDayOfMonthMx(new Date('2026-12-30T21:00:00-06:00'))).toBe(false);
  // 31-dic 23:30 CDMX ya es 1-ene en UTC, sigue siendo último día en CDMX.
  expect(isLastDayOfMonthMx(new Date('2027-01-01T05:30:00Z'))).toBe(true);
});

const makeIsdk = ({ txs, sellers }) => {
  const meta = {};
  return {
    meta,
    transactions: {
      query: jest.fn(async () => ({
        data: { data: txs, included: sellers, meta: { totalPages: 1 } },
      })),
      updateMetadata: jest.fn(async ({ id, metadata }) => {
        meta[id] = { ...(meta[id] || {}), ...metadata };
        return {};
      }),
      show: jest.fn(async ({ id }) => ({
        data: { data: txs.find(t => t.id.uuid === id) },
      })),
    },
    users: {
      show: jest.fn(async ({ id }) => ({ data: { data: sellers.find(s => s.id.uuid === id) } })),
    },
  };
};

const makePac = () => ({
  createIncomeInvoice: jest.fn(async () => ({ uuid: 'XOL-1', status: 'valid' })),
  upsertClient: jest.fn(async () => ({ id: 'client_seller2' })),
  createReceipt: jest.fn(async () => ({ id: 'rec_x', shortUrl: 'https://gig.st/x' })),
});

describe('runMonthlyFeeInvoicing', () => {
  test('un CFDI por Negocio con sus pedidos; recibo si no tiene Constancia; marca cada pedido', async () => {
    const txs = [
      txFixture({ id: 'a1', sellerId: 'seller-1' }),
      txFixture({ id: 'a2', sellerId: 'seller-1', mode: 'pickup' }),
      txFixture({ id: 'b1', sellerId: 'seller-2' }),
      txFixture({ id: 'c1', sellerId: 'seller-1', lastTransition: 'transition/cancel' }),
      txFixture({ id: 'd1', sellerId: 'seller-1', metadata: { xololoFeeCfdi: { uuid: 'OLD' } } }),
    ];
    const sellers = [
      sellerFixture('seller-1', { clientId: 'client_s1', csf: { regimenFiscal: '612' } }),
      sellerFixture('seller-2'),
    ];
    const isdk = makeIsdk({ txs, sellers });
    const pac = makePac();
    const summary = await runMonthlyFeeInvoicing({ isdk, pac, now: NOW });

    expect(summary).toEqual({
      monthKey: '2026-12',
      sellers: 2,
      invoices: 1,
      receipts: 1,
      failed: 0,
    });
    const inv = pac.createIncomeInvoice.mock.calls[0][0];
    expect(inv).toMatchObject({
      clientId: 'client_s1',
      paymentForm: '17',
      paymentMethod: 'PUE',
      use: 'G03',
    });
    expect(inv.idempotencyKey).toMatch(/^xololo-fees-seller-1-2026-12-[0-9a-f]{16}$/);
    // a1 (carrier) + a2 (pickup): 2 procesamientos, 2 cargos, 1 guía, 2 seguros.
    expect(inv.items).toEqual([
      expect.objectContaining({ description: 'Procesamiento de pago', unitPrice: 41.76 }),
      expect.objectContaining({ description: 'Cargo administrativo por venta', unitPrice: 32.48 }),
      expect.objectContaining({ description: 'Guía de paquetería', unitPrice: 150 }),
      expect.objectContaining({ description: 'Seguro de envío', unitPrice: 50 }),
    ]);
    expect(pac.createReceipt.mock.calls[0][0]).toMatchObject({
      clientId: 'client_seller2',
      paymentForm: '17',
    });
    expect(Object.keys(isdk.meta).sort()).toEqual(['a1', 'a2', 'b1']);
    expect(isdk.meta.a1.xololoFeeCfdi).toMatchObject({
      kind: 'invoice',
      uuid: 'XOL-1',
      monthKey: '2026-12',
    });
    expect(isdk.meta.b1.xololoFeeCfdi).toMatchObject({ kind: 'receipt', receiptId: 'rec_x' });
  });

  test('si un Negocio falla, los demás siguen y sus pedidos no se marcan', async () => {
    const txs = [
      txFixture({ id: 'a1', sellerId: 'seller-1' }),
      txFixture({ id: 'b1', sellerId: 'seller-2' }),
    ];
    const sellers = [
      sellerFixture('seller-1', { clientId: 'c1' }),
      sellerFixture('seller-2', { clientId: 'c2' }),
    ];
    const isdk = makeIsdk({ txs, sellers });
    const pac = makePac();
    pac.createIncomeInvoice
      .mockRejectedValueOnce(new Error('PAC caído'))
      .mockResolvedValueOnce({ uuid: 'XOL-2' });
    const summary = await runMonthlyFeeInvoicing({ isdk, pac, now: NOW });
    expect(summary.failed).toBe(1);
    expect(Object.keys(isdk.meta)).toEqual(['b1']);
  });
});

test('pedido cancelado con cargos ya facturados → needsCreditNote', async () => {
  const txs = [txFixture({ id: 'a1', metadata: { xololoFeeCfdi: { uuid: 'XOL-1' } } })];
  const isdk = makeIsdk({ txs, sellers: [] });
  expect(await flagFeeCreditNoteOnCancel({ isdk, txId: 'a1' })).toEqual({ flagged: true });
  expect(isdk.meta.a1.xololoFeeCfdi).toEqual({ uuid: 'XOL-1', needsCreditNote: true });
});

describe('suscripción', () => {
  const stripeInvoice = {
    id: 'in_123',
    total: 252700,
    lines: {
      data: [
        {
          amount: 202800,
          description: 'Plan Starter anual',
          price: { lookup_key: 'starter_annual' },
        },
        { amount: 49900, description: 'Onboarding', price: { lookup_key: 'xololo_onboarding' } },
      ],
    },
  };

  test('una línea por concepto de Stripe con IVA incluido', () => {
    expect(buildSubscriptionItems(stripeInvoice)).toEqual([
      expect.objectContaining({
        description: 'Suscripción Xololo · Plan Starter anual',
        unitPrice: 2028,
      }),
      expect.objectContaining({ description: 'Alta en Xololo (onboarding)', unitPrice: 499 }),
    ]);
  });

  test('con descuento a nivel factura → un solo concepto por el total', () => {
    expect(buildSubscriptionItems({ ...stripeInvoice, total: 200000 })).toEqual([
      expect.objectContaining({ description: 'Suscripción Xololo', unitPrice: 2000 }),
    ]);
  });

  test('CFDI con tarjeta (04) e idempotencia por factura de Stripe', async () => {
    const sellers = [
      sellerFixture('seller-1', { clientId: 'client_s1', csf: { regimenFiscal: '626' } }),
    ];
    const isdk = makeIsdk({ txs: [], sellers });
    const pac = makePac();
    const r = await issueSubscriptionCfdi({ isdk, pac, sellerId: 'seller-1', stripeInvoice });
    expect(r).toEqual({ kind: 'invoice', uuid: 'XOL-1' });
    expect(pac.createIncomeInvoice.mock.calls[0][0]).toMatchObject({
      paymentForm: '04',
      idempotencyKey: 'xololo-sub-in_123',
      clientId: 'client_s1',
    });
  });
});

describe('job xololo-fee-invoices', () => {
  beforeEach(() => feeJob._reset());
  test('solo el último día del mes desde las 21:00 CDMX y una vez por mes', () => {
    expect(feeJob.shouldRun(new Date('2026-12-31T20:59:00-06:00'))).toBe(false);
    expect(feeJob.shouldRun(new Date('2026-12-31T21:00:00-06:00'))).toBe(true);
    expect(feeJob.shouldRun(new Date('2026-12-30T22:00:00-06:00'))).toBe(false);
  });
});
