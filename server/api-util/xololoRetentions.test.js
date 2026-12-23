const {
  RETENTION_CFDI_KEY,
  buildRetentionPayload,
  runMonthlyRetentionCfdi,
  xololoFeesWithoutIva,
} = require('./xololoRetentions');
const { shouldRun, _reset } = require('../jobs/xololo-retention-cfdi');

const money = amount => ({ amount, currency: 'MXN' });

const tx = ({
  id,
  seller = 's1',
  payout = '2026-11-20T18:00:00Z',
  marked = false,
  snap = true,
}) => ({
  id: { uuid: id },
  relationships: { provider: { data: { id: { uuid: seller } } } },
  attributes: {
    createdAt: '2026-11-15T10:00:00Z',
    transitions: [
      { transition: 'transition/confirm-payment', createdAt: '2026-11-15T10:00:00Z' },
      { transition: 'transition/auto-mark-received', createdAt: payout },
    ],
    lineItems: [
      { code: 'line-item/provider-commission', lineTotal: money(-968), includeFor: ['provider'] },
      { code: 'line-item/xololo-service-fee', lineTotal: money(-1624), includeFor: ['provider'] },
      {
        code: 'line-item/xololo-isr-withholding',
        lineTotal: money(-500),
        includeFor: ['provider'],
      },
      {
        code: 'line-item/xololo-iva-withholding',
        lineTotal: money(-1600),
        includeFor: ['provider'],
      },
    ],
    metadata: {
      ...(marked ? { [RETENTION_CFDI_KEY]: { uuid: 'x' } } : {}),
      ...(snap
        ? {
            xololoWithholding: {
              serviceType: '04',
              buckets: [
                {
                  ivaMode: '16%',
                  baseSubunits: 20000,
                  ivaChargedSubunits: 3200,
                  isrSubunits: 500,
                  ivaRetainedSubunits: 1600,
                },
              ],
            },
          }
        : {}),
    },
  },
});

const seller = (clientId = 'client_1') => ({
  id: { uuid: 's1' },
  type: 'user',
  attributes: { profile: { metadata: { xololoBilling: clientId ? { clientId } : {} } } },
});

const isdkWith = (txs, sellerEntity = seller()) => ({
  transactions: {
    query: jest.fn(async () => ({
      data: { data: txs, included: [sellerEntity], meta: { totalPages: 1 } },
    })),
    updateMetadata: jest.fn(async () => ({})),
  },
  users: { show: jest.fn() },
});

describe('xololoRetentions', () => {
  it('cargos de Xololo sin IVA para el complemento', () => {
    expect(xololoFeesWithoutIva(tx({ id: 't' }))).toBe(Math.round(2592 / 1.16));
  });

  it('cuerpo clave 26: montos de las partidas, bases de la foto', () => {
    const p = buildRetentionPayload({
      clientId: 'client_1',
      entry: {
        sellerId: 's1',
        monthKey: '2026-11',
        txs: [
          {
            txId: 't1',
            serviceDate: '2026-11-20',
            serviceType: '04',
            feesSubunits: 2234,
            withheld: { isrSubunits: 500, ivaSubunits: 1600 },
            buckets: [{ ivaMode: '16%', baseSubunits: 20000, ivaRetainedSubunits: 1600 }],
          },
        ],
      },
    });
    expect(p).toMatchObject({
      retention_key: '26',
      period_start: 11,
      period_end: 11,
      period_year: 2026,
      client: { id: 'client_1' },
      total_operation: 200,
      total_exempt: 0,
      taxes: [
        { tax: 'ISR', base: 200, amount: 5 },
        { tax: 'IVA', base: 200, amount: 16 },
      ],
      platform_services: {
        periodicity: '04',
        services: [
          {
            service_date: '2026-11-20',
            payment_form: '04',
            service_type: '04',
            price_without_tax: 200,
            tax_rate: 0.16,
            commission: 22.34,
          },
        ],
      },
    });
    expect(p.idempotency_key).toMatch(/^xololo-ret-s1-2026-11-[0-9a-f]{16}$/);
  });

  it('emite por Negocio y mes cerrado y marca cada pedido', async () => {
    const isdk = isdkWith([
      tx({ id: 't1' }),
      tx({ id: 't2' }),
      tx({ id: 'ya', marked: true }),
      tx({ id: 'mes-abierto', payout: '2026-12-10T18:00:00Z' }),
    ]);
    const pac = {
      createRetention: jest.fn(async () => ({ id: 'ret_1', uuid: 'U1', status: 'valid' })),
    };
    const s = await runMonthlyRetentionCfdi({ isdk, pac, now: new Date('2026-12-02T15:00:00Z') });
    expect(s).toMatchObject({ groups: 1, issued: 1, failed: 0 });
    expect(pac.createRetention).toHaveBeenCalledTimes(1);
    const { payload, issuerId } = pac.createRetention.mock.calls[0][0];
    expect(issuerId).toBeNull();
    expect(payload.taxes[0]).toEqual({ tax: 'ISR', base: 400, amount: 10 });
    expect(payload.platform_services.services).toHaveLength(2);
    expect(isdk.transactions.updateMetadata.mock.calls.map(c => c[0].id)).toEqual(['t1', 't2']);
  });

  it('sin Constancia o sin foto: no emite y avisa a OPS', async () => {
    const isdk = isdkWith([tx({ id: 't1' }), tx({ id: 'sin-foto', snap: false })], seller(null));
    const pac = { createRetention: jest.fn() };
    const notifyOps = jest.fn(async () => {});
    const s = await runMonthlyRetentionCfdi({
      isdk,
      pac,
      now: new Date('2026-12-02T15:00:00Z'),
      notifyOps,
    });
    expect(pac.createRetention).not.toHaveBeenCalled();
    expect(s.blocked).toEqual([{ sellerId: 's1', monthKey: '2026-11' }]);
    expect(notifyOps).toHaveBeenCalledWith({
      blocked: [{ sellerId: 's1', monthKey: '2026-11' }],
      missingSnapshot: ['sin-foto'],
    });
    expect(isdk.transactions.updateMetadata).not.toHaveBeenCalled();
  });

  it('job: días 1 a 5 desde las 06:00 CDMX, una vez al día', () => {
    _reset();
    expect(shouldRun(new Date('2026-12-01T11:00:00Z'))).toBe(false); // 05:00 CDMX
    expect(shouldRun(new Date('2026-12-01T13:00:00Z'))).toBe(true); // 07:00 CDMX
    expect(shouldRun(new Date('2026-12-06T13:00:00Z'))).toBe(false);
  });
});
