const fs = require('fs');
const path = require('path');

const {
  IVA_BY_CLASSIFICATION,
  resolveListingIvaMode,
  buildReceiptItems,
  ensureReceiptForTransaction,
  handleTransactionCanceled,
  issueCreditNoteForTransaction,
  markReceiptStamped,
} = require('./orderReceipts');
const { GigstackError } = require('./billing');
const cfdiJob = require('../jobs/cfdi-receipts');

const money = amount => ({ amount, currency: 'MXN' });
const li = (code, unit, quantity = 1, extra = {}) => ({
  code,
  unitPrice: money(unit),
  quantity,
  lineTotal: money(unit * quantity),
  includeFor: ['customer', 'provider'],
  reversal: false,
  ...extra,
});

const listing = (title, publicData = {}) => ({ attributes: { title, publicData } });

describe('resolveListingIvaMode', () => {
  test('16% por default y si la clasificación no está aprobada', () => {
    expect(resolveListingIvaMode({})).toBe('16%');
    expect(
      resolveListingIvaMode({
        taxClassification: { code: 'tasa_cero_2a_i_a', reviewStatus: 'pending' },
      })
    ).toBe('16%');
  });

  test('clasificación aprobada', () => {
    expect(
      resolveListingIvaMode({
        taxClassification: { code: 'tasa_cero_2a_i_a', reviewStatus: 'approved' },
      })
    ).toBe('0%');
  });

  test('Art. 9-IV aprobado se invalida con régimen empresarial (ADR-010)', () => {
    const pd = { taxClassification: { code: 'exento_9_iv', reviewStatus: 'approved' } };
    expect(resolveListingIvaMode(pd, '616')).toBe('exento');
    expect(resolveListingIvaMode(pd, '626')).toBe('16%');
  });

  test('paridad con el catálogo del cliente (src/util/xololoTaxClassification.js)', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '../../src/util/xololoTaxClassification.js'),
      'utf8'
    );
    const constToCode = {};
    for (const m of src.matchAll(/^\s+([A-Z0-9_]+): '([a-z0-9_]+)',$/gm)) constToCode[m[1]] = m[2];
    const modeByConst = { EXENTO: 'exento', TASA_CERO: '0%', GRAVADO: '16%', FRONTERA: '8%' };
    const clientMap = {};
    for (const m of src.matchAll(
      /\[TAX_CLASSIFICATIONS\.([A-Z0-9_]+)\]:\s*\{[\s\S]*?ivaMode: IVA_MODES\.([A-Z_]+)/g
    )) {
      clientMap[constToCode[m[1]]] = modeByConst[m[2]];
    }
    expect(Object.keys(clientMap).length).toBeGreaterThan(5);
    expect(IVA_BY_CLASSIFICATION).toEqual(clientMap);
  });
});

describe('buildReceiptItems', () => {
  test('100% del carrito: productos con su IVA + paquetería + seguro, sin comisiones', () => {
    const items = buildReceiptItems({
      lineItems: [
        li('line-item/item', 11600, 2),
        li('line-item/item', 5000, 1),
        li('line-item/shipping-fee', 15000),
        li('line-item/shipping-insurance', 2500),
        li('line-item/provider-commission', -500, 1, { includeFor: ['provider'] }),
      ],
      primaryListing: listing('Pan de masa madre'),
      cartItems: [{ listingId: 'l2', title: 'Libro de recetas' }],
      listingsById: {
        l2: listing('Libro', {
          taxClassification: { code: 'tasa_cero_2a_i_i', reviewStatus: 'approved' },
        }),
      },
    });
    expect(items).toHaveLength(4);
    expect(items.slice(2)).toEqual([
      expect.objectContaining({ description: 'Envío', unitPrice: 150, productKey: '78102203' }),
      expect.objectContaining({
        description: 'Seguro de envío',
        unitPrice: 25,
        productKey: '84131504',
        taxes: [{ type: 'IVA', rate: 0.16, inclusive: true }],
      }),
    ]);
    expect(items.slice(0, 2)).toEqual([
      {
        description: 'Pan de masa madre',
        quantity: 2,
        unitPrice: 116,
        productKey: '01010101',
        unitKey: 'H87',
        unitName: 'Pieza',
        taxes: [{ type: 'IVA', rate: 0.16, inclusive: true }],
      },
      expect.objectContaining({
        description: 'Libro de recetas',
        unitPrice: 50,
        taxes: [{ type: 'IVA', rate: 0, inclusive: true }],
      }),
    ]);
  });

  test('envío de entrega local también entra', () => {
    const items = buildReceiptItems({
      lineItems: [li('line-item/item', 10000), li('line-item/shipping-fee', 8000)],
      primaryListing: listing('Mesa'),
    });
    expect(items[1]).toMatchObject({
      description: 'Envío',
      unitPrice: 80,
      productKey: '78102203',
      unitKey: 'E48',
    });
  });

  test('descuento de presupuesto reduce el concepto principal', () => {
    const items = buildReceiptItems({
      lineItems: [li('line-item/item', 10000, 2), li('line-item/quote-discount', -3000, 1)],
      primaryListing: listing('Silla'),
    });
    expect(items[0]).toMatchObject({ quantity: 2, unitPrice: 85 });
  });

  test('servicio por día usa unidad de servicio y exento', () => {
    const items = buildReceiptItems({
      lineItems: [li('line-item/day', 50000, 3)],
      primaryListing: listing('Consulta', {
        taxClassification: { code: 'exento_15_xiv', reviewStatus: 'approved' },
      }),
    });
    expect(items[0]).toMatchObject({
      unitKey: 'E48',
      quantity: 3,
      taxes: [{ type: 'IVA', rate: 0, factor: 'Exento', inclusive: true }],
    });
  });
});

// --- Integration SDK en memoria -----------------------------------------
const TX_ID = '11111111-1111-4111-8111-111111111111';
const PAID_AT = '2026-12-10T18:00:00.000Z';
const NOW = new Date('2026-12-23T18:00:00.000Z');

const makeIsdk = ({
  cfdi = null,
  sellerMode = 'store',
  issuer = { id: 'team_neg1', satReady: true },
  lastTransition = 'transition/confirm-payment',
  paid = true,
  email = 'cliente@example.com',
} = {}) => {
  const state = { metadata: cfdi ? { xololoCfdi: cfdi } : {} };
  const tx = () => ({
    id: { uuid: TX_ID },
    attributes: {
      lastTransition,
      transitions: paid ? [{ transition: 'transition/confirm-payment', createdAt: PAID_AT }] : [],
      lineItems: [li('line-item/item', 23200)],
      protectedData: { xololoShipping: { mode: 'carrier' } },
      metadata: state.metadata,
    },
    relationships: {
      provider: { data: { id: { uuid: 'seller' }, type: 'user' } },
      customer: { data: { id: { uuid: 'buyer' }, type: 'user' } },
      listing: { data: { id: { uuid: 'l1' }, type: 'listing' } },
    },
  });
  return {
    state,
    transactions: {
      show: jest.fn(async () => ({
        data: {
          data: tx(),
          included: [
            {
              id: { uuid: 'seller' },
              type: 'user',
              attributes: {
                profile: {
                  publicData: { sellerMode },
                  metadata: { xololoBilling: { issuer, csf: { regimenFiscal: '626' } } },
                },
              },
            },
            {
              id: { uuid: 'buyer' },
              type: 'user',
              attributes: { email, profile: { displayName: 'Ana L' } },
            },
            {
              id: { uuid: 'l1' },
              type: 'listing',
              attributes: { title: 'Jarrón', publicData: {} },
            },
          ],
        },
      })),
      updateMetadata: jest.fn(async ({ metadata }) => {
        state.metadata = { ...state.metadata, ...metadata };
        return {};
      }),
    },
    listings: { show: jest.fn() },
  };
};

const makePac = (overrides = {}) => ({
  upsertClient: jest.fn(async () => ({ id: 'client_buyer' })),
  createReceipt: jest.fn(async () => ({
    id: 'rec_1',
    url: 'https://invoicing.gigstack.pro/autofactura?id=rec_1',
    shortUrl: 'https://gig.st/r1',
    status: 'pending',
    validUntil: 1798700000000,
  })),
  cancelReceipt: jest.fn(async () => ({})),
  getReceipt: jest.fn(async () => ({ id: 'rec_1', status: 'pending', invoices: [] })),
  getInvoice: jest.fn(async () => ({
    uuid: 'UUID-1',
    status: 'valid',
    client: { id: 'client_fiscal' },
    payment_form: '31',
    global: null,
  })),
  createEgressInvoice: jest.fn(async () => ({ uuid: 'NC-1', status: 'valid' })),
  ...overrides,
});

describe('ensureReceiptForTransaction', () => {
  test('crea el recibo en el equipo del Negocio con forma de pago 31 y lo guarda en el pedido', async () => {
    const isdk = makeIsdk();
    const pac = makePac();
    const r = await ensureReceiptForTransaction({ isdk, pac, txId: TX_ID, now: NOW });
    expect(pac.upsertClient).toHaveBeenCalledWith({
      issuerId: 'team_neg1',
      client: { name: 'Ana L', email: 'cliente@example.com' },
      matchOn: 'email',
    });
    expect(pac.createReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        issuerId: 'team_neg1',
        clientId: 'client_buyer',
        paymentForm: '31',
        periodicity: 'month',
        idempotencyKey: `xololo-tx-${TX_ID}`,
        metadata: { xololoTxId: TX_ID },
        items: [expect.objectContaining({ description: 'Jarrón', unitPrice: 232 })],
      })
    );
    expect(r).toMatchObject({
      status: 'receipt_open',
      receiptId: 'rec_1',
      receiptUrl: 'https://gig.st/r1',
    });
    expect(isdk.state.metadata.xololoCfdi.receiptId).toBe('rec_1');
  });

  test('idempotente: si ya hay recibo no llama al PAC', async () => {
    const isdk = makeIsdk({ cfdi: { status: 'receipt_open', receiptId: 'rec_1' } });
    const pac = makePac();
    await ensureReceiptForTransaction({ isdk, pac, txId: TX_ID, now: NOW });
    expect(pac.createReceipt).not.toHaveBeenCalled();
  });

  test('Negocio sin sellos activos → seller_not_ready, sin recibo', async () => {
    const isdk = makeIsdk({ issuer: { id: 'team_neg1', satReady: false } });
    const pac = makePac();
    const r = await ensureReceiptForTransaction({ isdk, pac, txId: TX_ID, now: NOW });
    expect(r.status).toBe('seller_not_ready');
    expect(pac.createReceipt).not.toHaveBeenCalled();
  });

  test('vendedor particular → not_applicable', async () => {
    const r = await ensureReceiptForTransaction({
      isdk: makeIsdk({ sellerMode: 'casual_reseller' }),
      pac: makePac(),
      txId: TX_ID,
      now: NOW,
    });
    expect(r.status).toBe('not_applicable');
  });

  test('pedido pagado en un mes anterior → out_of_period', async () => {
    const pac = makePac();
    const r = await ensureReceiptForTransaction({
      isdk: makeIsdk(),
      pac,
      txId: TX_ID,
      now: new Date('2027-01-02T12:00:00.000Z'),
    });
    expect(r.status).toBe('out_of_period');
    expect(pac.createReceipt).not.toHaveBeenCalled();
  });

  test('sin pago o cancelado no escribe nada', async () => {
    const pac = makePac();
    const unpaid = makeIsdk({ paid: false });
    expect(
      (await ensureReceiptForTransaction({ isdk: unpaid, pac, txId: TX_ID, now: NOW })).status
    ).toBe('not_paid');
    const canceled = makeIsdk({ lastTransition: 'transition/cancel' });
    expect(
      (await ensureReceiptForTransaction({ isdk: canceled, pac, txId: TX_ID, now: NOW })).status
    ).toBe('canceled');
    expect(unpaid.transactions.updateMetadata).not.toHaveBeenCalled();
    expect(canceled.transactions.updateMetadata).not.toHaveBeenCalled();
  });

  test('conflicto de idempotencia con recibo ya guardado por otra ejecución', async () => {
    const isdk = makeIsdk();
    const pac = makePac({
      createReceipt: jest.fn(async () => {
        isdk.state.metadata = { xololoCfdi: { status: 'receipt_open', receiptId: 'rec_1' } };
        throw new GigstackError({ status: 400, code: 'resource_conflict' });
      }),
    });
    const r = await ensureReceiptForTransaction({ isdk, pac, txId: TX_ID, now: NOW });
    expect(r.receiptId).toBe('rec_1');
  });
});

describe('cancelaciones y timbrado', () => {
  test('pedido cancelado con recibo abierto → se cancela el recibo', async () => {
    const isdk = makeIsdk({
      cfdi: { status: 'receipt_open', receiptId: 'rec_1', issuerId: 'team_neg1' },
      lastTransition: 'transition/cancel',
    });
    const pac = makePac();
    const r = await handleTransactionCanceled({ isdk, pac, txId: TX_ID });
    expect(pac.cancelReceipt).toHaveBeenCalledWith({ issuerId: 'team_neg1', receiptId: 'rec_1' });
    expect(r.action).toBe('receipt_canceled');
    expect(isdk.state.metadata.xololoCfdi.status).toBe('canceled');
  });

  const stamped = {
    status: 'stamped',
    receiptId: 'rec_1',
    issuerId: 'team_neg1',
    clientId: 'client_buyer',
    invoices: ['UUID-1'],
  };

  test('pedido cancelado ya facturado → nota de crédito al mismo receptor, relación 01', async () => {
    const isdk = makeIsdk({ cfdi: stamped, lastTransition: 'transition/cancel' });
    const pac = makePac();
    const r = await handleTransactionCanceled({ isdk, pac, txId: TX_ID });
    expect(r).toEqual({ action: 'credit_note_issued', uuid: 'NC-1' });
    expect(pac.createEgressInvoice).toHaveBeenCalledWith(
      expect.objectContaining({
        issuerId: 'team_neg1',
        clientId: 'client_fiscal',
        relatedUuids: ['UUID-1'],
        relationship: '01',
        paymentForm: '31',
        use: 'G02',
        idempotencyKey: `xololo-tx-${TX_ID}-nc`,
        items: [expect.objectContaining({ description: 'Jarrón', unitPrice: 232 })],
      })
    );
    expect(isdk.state.metadata.xololoCfdi).toMatchObject({
      needsCreditNote: false,
      creditNote: { status: 'issued', uuid: 'NC-1', relatedUuid: 'UUID-1', attempts: 1 },
    });
  });

  test('factura global → nota de crédito con uso S01', async () => {
    const isdk = makeIsdk({ cfdi: stamped });
    const pac = makePac({
      getInvoice: jest.fn(async () => ({
        uuid: 'UUID-1',
        status: 'valid',
        client: { id: 'client_publico' },
        payment_form: '31',
        global: { periodicity: 'month' },
      })),
    });
    await handleTransactionCanceled({ isdk, pac, txId: TX_ID });
    expect(pac.createEgressInvoice.mock.calls[0][0]).toMatchObject({
      clientId: 'client_publico',
      use: 'S01',
    });
  });

  test('la factura original ya estaba cancelada → no se emite nota', async () => {
    const isdk = makeIsdk({ cfdi: stamped });
    const pac = makePac({ getInvoice: jest.fn(async () => ({ status: 'canceled' })) });
    const r = await handleTransactionCanceled({ isdk, pac, txId: TX_ID });
    expect(r.action).toBe('not_needed');
    expect(pac.createEgressInvoice).not.toHaveBeenCalled();
  });

  test('si el PAC falla queda pendiente para reintento de OPS', async () => {
    const isdk = makeIsdk({ cfdi: stamped });
    const pac = makePac({
      createEgressInvoice: jest.fn(async () => {
        throw new GigstackError({ status: 500, code: 'cfdi_service_error' });
      }),
    });
    const r = await handleTransactionCanceled({ isdk, pac, txId: TX_ID });
    expect(r).toEqual({ action: 'failed', error: 'cfdi_service_error' });
    expect(isdk.state.metadata.xololoCfdi).toMatchObject({
      needsCreditNote: true,
      creditNote: { status: 'failed', attempts: 1 },
    });
  });

  test('nota ya emitida → no vuelve a timbrar', async () => {
    const isdk = makeIsdk({ cfdi: { ...stamped, creditNote: { status: 'issued', uuid: 'NC-1' } } });
    const pac = makePac();
    const r = await issueCreditNoteForTransaction({ isdk, pac, txId: TX_ID });
    expect(r.action).toBe('already_issued');
    expect(pac.createEgressInvoice).not.toHaveBeenCalled();
  });

  test('recibo que el Cliente ya timbró sin que llegara el webhook → se trata como facturado', async () => {
    const isdk = makeIsdk({
      cfdi: { status: 'receipt_open', receiptId: 'rec_1', issuerId: 'team_neg1' },
    });
    const pac = makePac({
      getReceipt: jest.fn(async () => ({ id: 'rec_1', status: 'completed', invoices: ['UUID-1'] })),
    });
    const r = await handleTransactionCanceled({ isdk, pac, txId: TX_ID });
    expect(pac.cancelReceipt).not.toHaveBeenCalled();
    expect(r.action).toBe('credit_note_issued');
    expect(isdk.state.metadata.xololoCfdi).toMatchObject({
      status: 'stamped',
      invoices: ['UUID-1'],
    });
  });

  test('webhook receipt.completed guarda los UUID', async () => {
    const isdk = makeIsdk({ cfdi: { status: 'receipt_open', receiptId: 'rec_1' } });
    const r = await markReceiptStamped({
      isdk,
      event: { object: { id: 'rec_1', metadata: { xololoTxId: TX_ID }, invoices: ['UUID-1'] } },
    });
    expect(r.updated).toBe(true);
    expect(isdk.state.metadata.xololoCfdi).toMatchObject({
      status: 'stamped',
      invoices: ['UUID-1'],
    });
  });

  test('webhook de otro recibo no cambia el pedido', async () => {
    const isdk = makeIsdk({ cfdi: { status: 'receipt_open', receiptId: 'rec_1' } });
    const r = await markReceiptStamped({
      isdk,
      event: { object: { id: 'rec_otro', metadata: { xololoTxId: TX_ID } } },
    });
    expect(r).toEqual({ updated: false, reason: 'receipt_mismatch' });
  });
});

describe('job cfdi-receipts', () => {
  beforeEach(() => cfdiJob._resetCursorForTests());

  test('despacha pagos y cancelaciones y avanza el cursor', async () => {
    const ev = (seq, lastTransition) => ({
      attributes: {
        sequenceId: seq,
        resourceId: { uuid: TX_ID },
        resource: { attributes: { lastTransition } },
      },
    });
    const isdk = makeIsdk({ cfdi: { status: 'receipt_open', receiptId: 'rec_1', issuerId: 't' } });
    isdk.events = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          data: {
            data: [
              ev(1, 'transition/confirm-payment'),
              ev(2, 'transition/mark-delivered'),
              ev(3, 'transition/auto-cancel'),
            ],
          },
        })
        .mockResolvedValueOnce({ data: { data: [] } }),
    };
    const pac = makePac();
    const r = await cfdiJob.runTick({ isdk, pac, now: NOW.getTime() });
    expect(r).toEqual({ processed: 2, failed: 0 });
    expect(pac.cancelReceipt).toHaveBeenCalledTimes(1);
    expect(isdk.events.query.mock.calls[0][0]).toMatchObject({
      eventTypes: 'transaction/transitioned',
    });
    await cfdiJob.runTick({ isdk, pac, now: NOW.getTime() });
    expect(isdk.events.query.mock.calls[1][0]).toEqual({
      startAfterSequenceId: 3,
      eventTypes: 'transaction/transitioned',
    });
  });
});
