const {
  LINE_ITEM_ISR_WITHHOLDING,
  LINE_ITEM_IVA_WITHHOLDING,
  getEffectivePersonType,
  resolveSellerProfile,
  activityOf,
  computeWithholdings,
  appendWithholdingLineItems,
  withheldFromLineItems,
} = require('./withholdingLineItems');
const clientRegimen = require('../../src/util/xololoRegimenFiscal');

const money = amount => ({ amount, currency: 'MXN' });
const user = ({ sellerMode, regimen, rfc, hasRfc = true } = {}) => ({
  attributes: {
    profile: {
      publicData: sellerMode ? { sellerMode } : {},
      protectedData: { xololoTaxProfile: { hasRfc, rfc, regimenFiscal: regimen } },
      metadata: {},
    },
  },
});
const item = (pesos, rate = 0.16) => ({
  unitPrice: pesos,
  quantity: 1,
  taxes: [{ type: 'IVA', rate, inclusive: true }],
});
const PF = { sellerMode: 'store', personType: 'physical_business', hasRfc: true };

describe('withholdingLineItems', () => {
  const env = process.env.XOLOLO_APPLY_WITHHOLDINGS;
  afterEach(() => {
    process.env.XOLOLO_APPLY_WITHHOLDINGS = env;
  });

  it('espejo de régimen = cliente (ADR-010)', () => {
    ['601', '603', '612', '621', '626', '616', '605', null].forEach(regimenFiscal => {
      ['store', 'casual_reseller'].forEach(sellerMode => {
        expect(getEffectivePersonType({ sellerMode, regimenFiscal })).toBe(
          clientRegimen.getEffectivePersonType({ sellerMode, regimenFiscal })
        );
      });
    });
  });

  it('perfil: régimen manda, RFC con formato', () => {
    expect(resolveSellerProfile(user({ regimen: '601', rfc: 'ABC010101AB1' }))).toMatchObject({
      personType: 'moral',
      hasRfc: true,
    });
    expect(resolveSellerProfile(user({ regimen: '612', hasRfc: false }))).toMatchObject({
      personType: 'physical_business',
      hasRfc: false,
    });
    expect(resolveSellerProfile(user({ sellerMode: 'casual_reseller' })).personType).toBe(
      'individual'
    );
  });

  it('PF con RFC: 2.5% ISR y 8% IVA sobre la base sin IVA', () => {
    const r = computeWithholdings({ items: [item(116), item(116)], sellerProfile: PF });
    expect(r.isrSubunits).toBe(500);
    expect(r.ivaSubunits).toBe(1600);
    expect(r.buckets).toEqual([
      expect.objectContaining({ ivaMode: '16%', baseSubunits: 20000, ivaChargedSubunits: 3200 }),
    ]);
  });

  it('PF sin RFC: 20% ISR y 100% del IVA', () => {
    const r = computeWithholdings({ items: [item(232)], sellerProfile: { ...PF, hasRfc: false } });
    expect(r.isrSubunits).toBe(4000);
    expect(r.ivaSubunits).toBe(3200);
  });

  it('PM: 2.5% ISR, IVA apagado salvo bandera', () => {
    const pm = { ...PF, personType: 'moral' };
    expect(computeWithholdings({ items: [item(232)], sellerProfile: pm })).toMatchObject({
      isrSubunits: 500,
      ivaSubunits: 0,
    });
    expect(
      computeWithholdings({ items: [item(232)], sellerProfile: pm, ivaFromPM: true }).ivaSubunits
    ).toBe(1600);
  });

  it('frontera 8%: IVA retenido proporcional (4% de la base)', () => {
    const r = computeWithholdings({ items: [item(216, 0.08)], sellerProfile: PF });
    expect(r.isrSubunits).toBe(500);
    expect(r.ivaSubunits).toBe(800);
  });

  it('vendedor particular: nunca retiene', () => {
    const r = computeWithholdings({
      items: [item(1000)],
      sellerProfile: { sellerMode: 'casual_reseller', personType: 'individual', hasRfc: false },
    });
    expect(r).toMatchObject({ isrSubunits: 0, ivaSubunits: 0 });
  });

  it('actividad: transporte 2.1% solo con clasificación aprobada', () => {
    const l = (code, reviewStatus) => ({
      attributes: { publicData: { taxClassification: { code, reviewStatus } } },
    });
    expect(activityOf(l('actividad_transporte', 'approved'))).toBe('transporte');
    expect(activityOf(l('actividad_transporte', 'pending'))).toBe('enajenacion');
    const r = computeWithholdings({
      items: [item(232)],
      sellerProfile: PF,
      taxActivity: 'transporte',
    });
    expect(r.isrSubunits).toBe(420);
  });

  it('apagado: no toca las partidas ni consulta al Negocio', async () => {
    delete process.env.XOLOLO_APPLY_WITHHOLDINGS;
    const isdk = { users: { show: jest.fn() } };
    const lineItems = [{ code: 'line-item/item' }];
    const r = await appendWithholdingLineItems({ isdk, lineItems, listing: {}, currency: 'MXN' });
    expect(r).toEqual({ lineItems, snapshot: null });
    expect(isdk.users.show).not.toHaveBeenCalled();
  });

  it('encendido: agrega partidas negativas solo del Negocio', async () => {
    process.env.XOLOLO_APPLY_WITHHOLDINGS = 'true';
    const isdk = {
      users: {
        show: jest.fn(async () => ({
          data: { data: user({ regimen: '612', rfc: 'GODE561231GR8' }) },
        })),
      },
    };
    const listing = {
      id: { uuid: 'l1' },
      attributes: { title: 'Maceta', publicData: {} },
      relationships: { author: { data: { id: { uuid: 's1' } } } },
    };
    const lineItems = [
      {
        code: 'line-item/item',
        unitPrice: money(23200),
        quantity: 1,
        lineTotal: money(23200),
        includeFor: ['customer', 'provider'],
      },
    ];
    const r = await appendWithholdingLineItems({ isdk, lineItems, listing, currency: 'MXN' });
    const added = r.lineItems.slice(1);
    expect(added.map(li => [li.code, li.unitPrice.amount, li.quantity, li.includeFor])).toEqual([
      [LINE_ITEM_ISR_WITHHOLDING, 500, -1, ['provider']],
      [LINE_ITEM_IVA_WITHHOLDING, 1600, -1, ['provider']],
    ]);
    expect(r.snapshot).toMatchObject({ isrSubunits: 500, ivaSubunits: 1600, serviceType: '04' });
    expect(
      withheldFromLineItems(added.map(li => ({ ...li, lineTotal: money(-li.unitPrice.amount) })))
    ).toEqual({ isrSubunits: 500, ivaSubunits: 1600 });
  });

  it('encendido sin Negocio: falla (no se vende sin retener)', async () => {
    process.env.XOLOLO_APPLY_WITHHOLDINGS = 'true';
    await expect(
      appendWithholdingLineItems({ isdk: {}, lineItems: [], listing: {}, currency: 'MXN' })
    ).rejects.toThrow('withholding_provider_unavailable');
  });
});
