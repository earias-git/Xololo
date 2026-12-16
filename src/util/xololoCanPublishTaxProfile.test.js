import {
  canPublishByTaxProfile,
  isPublishAllowedByTaxProfile,
  CANNOT_PUBLISH_TAX_REASONS,
} from './xololoCanPublishTaxProfile';

const COMPLETE_TAX_PROFILE = {
  personType: 'physical_business',
  hasRfc: true,
  rfc: 'ARAE720615AB1',
  razonSocial: 'Enrique Arias',
  regimenFiscal: '626',
  cpFiscal: '04000',
  declaredAt: '2026-12-15T12:00:00.000Z',
};

const mkUser = ({ sellerMode = 'store', taxProfile = null } = {}) => ({
  id: { uuid: 'u-1' },
  attributes: {
    profile: {
      publicData: { sellerMode },
      protectedData: taxProfile ? { xololoTaxProfile: taxProfile } : {},
    },
  },
});

describe('canPublishByTaxProfile', () => {
  it('permite cuando no hay user (defer a otro gate)', () => {
    expect(canPublishByTaxProfile(null).allowed).toBe(true);
  });

  it('exime a casual_reseller — no necesita RFC ni CFDI', () => {
    const r = canPublishByTaxProfile(mkUser({ sellerMode: 'casual_reseller' }));
    expect(r.allowed).toBe(true);
    expect(r.reason).toBe('casual_exempt');
  });

  it('permite store SIN RFC declarado (el gate punitivo es por tasa, no bloquea publish)', () => {
    const r = canPublishByTaxProfile(
      mkUser({ taxProfile: { ...COMPLETE_TAX_PROFILE, hasRfc: false } })
    );
    expect(r.allowed).toBe(true);
    expect(r.reason).toBe('no_rfc_declared');
  });

  it('permite store con RFC y perfil CFDI completo', () => {
    const r = canPublishByTaxProfile(mkUser({ taxProfile: COMPLETE_TAX_PROFILE }));
    expect(r.allowed).toBe(true);
    expect(r.reason).toBe('cfdi_ready');
  });

  it('BLOQUEA store con hasRfc=true pero RFC faltante', () => {
    const r = canPublishByTaxProfile(
      mkUser({ taxProfile: { ...COMPLETE_TAX_PROFILE, rfc: null } })
    );
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe(CANNOT_PUBLISH_TAX_REASONS.INCOMPLETE_CFDI_PROFILE);
  });

  it('BLOQUEA store con razón social faltante', () => {
    const r = canPublishByTaxProfile(
      mkUser({ taxProfile: { ...COMPLETE_TAX_PROFILE, razonSocial: null } })
    );
    expect(r.allowed).toBe(false);
  });

  it('BLOQUEA store con régimen fiscal inválido', () => {
    const r = canPublishByTaxProfile(
      mkUser({ taxProfile: { ...COMPLETE_TAX_PROFILE, regimenFiscal: 'X99' } })
    );
    expect(r.allowed).toBe(false);
  });

  it('BLOQUEA store con CP inválido (no 5 dígitos)', () => {
    const r = canPublishByTaxProfile(
      mkUser({ taxProfile: { ...COMPLETE_TAX_PROFILE, cpFiscal: 'ABC' } })
    );
    expect(r.allowed).toBe(false);
  });

  it('BLOQUEA store con RFC formato inválido', () => {
    const r = canPublishByTaxProfile(
      mkUser({ taxProfile: { ...COMPLETE_TAX_PROFILE, rfc: '123' } })
    );
    expect(r.allowed).toBe(false);
  });

  it('isPublishAllowedByTaxProfile es alias que solo devuelve el flag', () => {
    expect(isPublishAllowedByTaxProfile(mkUser({ taxProfile: COMPLETE_TAX_PROFILE }))).toBe(true);
    expect(
      isPublishAllowedByTaxProfile(
        mkUser({ taxProfile: { ...COMPLETE_TAX_PROFILE, rfc: null } })
      )
    ).toBe(false);
  });
});
