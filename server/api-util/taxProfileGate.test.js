// XOLOLO 2026-12-17 — Tests del gate antifraude fiscal server-side.
// Espeja los tests de src/util/xololoCanPublishTaxProfile.test.js pero
// contra el shape raw de la Marketplace API (profile.publicData /
// profile.protectedData), que es lo que recibe team-as.publishDraft.

const {
  canPublishByTaxProfile,
  isTaxProfileCfdiReady,
  isValidRFC,
  isValidCP,
  ALLOWED_REGIMENES_FISCALES,
  CANNOT_PUBLISH_TAX_REASONS,
} = require('./taxProfileGate');

const completeProfile = {
  hasRfc: true,
  rfc: 'ARAE720615AB1',
  razonSocial: 'ENRIQUE ARIAS',
  regimenFiscal: '626',
  cpFiscal: '04000',
};

describe('isValidRFC', () => {
  test('acepta RFC de persona física (13 chars)', () => {
    expect(isValidRFC('ARAE720615AB1')).toBe(true);
  });
  test('acepta RFC de persona moral (12 chars)', () => {
    expect(isValidRFC('JMT850101AB2')).toBe(true);
  });
  test('rechaza RFC con longitud inválida', () => {
    expect(isValidRFC('ARAE720615')).toBe(false);
    expect(isValidRFC('ARAE720615AB1EXTRA')).toBe(false);
  });
  test('rechaza RFC vacío o null', () => {
    expect(isValidRFC('')).toBe(false);
    expect(isValidRFC(null)).toBe(false);
    expect(isValidRFC(undefined)).toBe(false);
  });
  test('normaliza lowercase antes de validar', () => {
    expect(isValidRFC('arae720615ab1')).toBe(true);
  });
});

describe('isValidCP', () => {
  test('acepta CP de 5 dígitos', () => {
    expect(isValidCP('04000')).toBe(true);
  });
  test('rechaza CP de otra longitud', () => {
    expect(isValidCP('4000')).toBe(false);
    expect(isValidCP('040000')).toBe(false);
  });
  test('rechaza CP con letras', () => {
    expect(isValidCP('04A00')).toBe(false);
  });
});

describe('ALLOWED_REGIMENES_FISCALES — LOCKED', () => {
  test('contiene exactamente los 6 regímenes del cliente', () => {
    const sorted = [...ALLOWED_REGIMENES_FISCALES].sort();
    expect(sorted).toEqual(['601', '603', '612', '616', '621', '626']);
  });
});

describe('isTaxProfileCfdiReady', () => {
  test('perfil completo → true', () => {
    expect(isTaxProfileCfdiReady(completeProfile)).toBe(true);
  });
  test('sin hasRfc → false', () => {
    expect(isTaxProfileCfdiReady({ ...completeProfile, hasRfc: false })).toBe(false);
  });
  test('RFC inválido → false', () => {
    expect(isTaxProfileCfdiReady({ ...completeProfile, rfc: 'BADRFC' })).toBe(false);
  });
  test('razón social muy corta → false', () => {
    expect(isTaxProfileCfdiReady({ ...completeProfile, razonSocial: 'X' })).toBe(false);
  });
  test('régimen no permitido → false', () => {
    expect(isTaxProfileCfdiReady({ ...completeProfile, regimenFiscal: '605' })).toBe(false);
  });
  test('CP inválido → false', () => {
    expect(isTaxProfileCfdiReady({ ...completeProfile, cpFiscal: '400' })).toBe(false);
  });
  test('null → false', () => {
    expect(isTaxProfileCfdiReady(null)).toBe(false);
  });
});

describe('canPublishByTaxProfile — espejo del helper client', () => {
  test('profile ausente → fail-open (otro gate ya decidirá)', () => {
    expect(canPublishByTaxProfile(null)).toEqual({
      allowed: true,
      reason: 'no_profile_available',
    });
  });

  test('casual_reseller → exento siempre', () => {
    const profile = {
      publicData: { sellerMode: 'casual_reseller' },
      protectedData: { xololoTaxProfile: { hasRfc: true, rfc: null } },
    };
    expect(canPublishByTaxProfile(profile)).toEqual({
      allowed: true,
      reason: 'casual_exempt',
    });
  });

  test('hasRfc=false → permitido (no es rol de este gate)', () => {
    const profile = {
      publicData: { sellerMode: 'store' },
      protectedData: { xololoTaxProfile: { hasRfc: false } },
    };
    expect(canPublishByTaxProfile(profile).allowed).toBe(true);
    expect(canPublishByTaxProfile(profile).reason).toBe('no_rfc_declared');
  });

  test('hasRfc=true + perfil completo → permitido', () => {
    const profile = {
      publicData: { sellerMode: 'store' },
      protectedData: { xololoTaxProfile: completeProfile },
    };
    expect(canPublishByTaxProfile(profile).allowed).toBe(true);
    expect(canPublishByTaxProfile(profile).reason).toBe('cfdi_ready');
  });

  test('hasRfc=true + perfil incompleto → BLOQUEADO', () => {
    const profile = {
      publicData: { sellerMode: 'store' },
      protectedData: {
        xololoTaxProfile: { ...completeProfile, regimenFiscal: null },
      },
    };
    const result = canPublishByTaxProfile(profile);
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe(CANNOT_PUBLISH_TAX_REASONS.INCOMPLETE_CFDI_PROFILE);
  });

  test('perfil nunca declarado + store → BLOQUEADO (treats as incomplete)', () => {
    const profile = {
      publicData: { sellerMode: 'store' },
      protectedData: {},
    };
    const result = canPublishByTaxProfile(profile);
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe(CANNOT_PUBLISH_TAX_REASONS.INCOMPLETE_CFDI_PROFILE);
  });

  test('perfil nunca declarado + casual_reseller → permitido (exento)', () => {
    const profile = {
      publicData: { sellerMode: 'casual_reseller' },
      protectedData: {},
    };
    expect(canPublishByTaxProfile(profile).allowed).toBe(true);
  });

  test('RFC inválido estructuralmente → bloqueado', () => {
    const profile = {
      publicData: { sellerMode: 'store' },
      protectedData: {
        xololoTaxProfile: { ...completeProfile, rfc: 'INVALIDO' },
      },
    };
    expect(canPublishByTaxProfile(profile).allowed).toBe(false);
  });
});
