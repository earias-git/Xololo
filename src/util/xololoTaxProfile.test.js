import {
  DEFAULT_TAX_PROFILE,
  PERSON_TYPES,
  buildTaxProfilePayload,
  getTaxProfile,
  isTaxProfileCfdiReady,
  validateTaxProfilePayload,
} from './xololoTaxProfile';

const userWith = protectedData => ({
  attributes: { profile: { protectedData } },
});

describe('xololoTaxProfile', () => {
  describe('getTaxProfile', () => {
    it('returns DEFAULT_TAX_PROFILE when the user has not declared', () => {
      expect(getTaxProfile(null)).toEqual(DEFAULT_TAX_PROFILE);
      expect(getTaxProfile(undefined)).toEqual(DEFAULT_TAX_PROFILE);
      expect(getTaxProfile({})).toEqual(DEFAULT_TAX_PROFILE);
      expect(getTaxProfile(userWith({}))).toEqual(DEFAULT_TAX_PROFILE);
    });

    it('reads a declared profile and preserves the fields', () => {
      const user = userWith({
        xololoTaxProfile: {
          personType: PERSON_TYPES.INDIVIDUAL,
          hasRfc: false,
          declaredAt: '2026-10-18T12:34:56.000Z',
        },
      });
      const p = getTaxProfile(user);
      expect(p.personType).toBe(PERSON_TYPES.INDIVIDUAL);
      expect(p.hasRfc).toBe(false);
      expect(p.declaredAt).toBe('2026-10-18T12:34:56.000Z');
    });

    it('falls back to defaults for missing fields in a partial profile', () => {
      const user = userWith({
        xololoTaxProfile: { personType: PERSON_TYPES.MORAL },
      });
      const p = getTaxProfile(user);
      expect(p.personType).toBe(PERSON_TYPES.MORAL);
      expect(p.hasRfc).toBe(DEFAULT_TAX_PROFILE.hasRfc);
    });

    it('defaults to physical_business + hasRfc=true as the conservative default', () => {
      // Rationale: a undeclared seller is treated as if they will owe
      // retentions so the preview does not under-promise.
      expect(DEFAULT_TAX_PROFILE.personType).toBe(PERSON_TYPES.PHYSICAL_BUSINESS);
      expect(DEFAULT_TAX_PROFILE.hasRfc).toBe(true);
    });
  });

  describe('buildTaxProfilePayload', () => {
    it('stamps declaredAt as an ISO timestamp', () => {
      const payload = buildTaxProfilePayload({
        personType: PERSON_TYPES.INDIVIDUAL,
        hasRfc: false,
      });
      // ISO yyyy-mm-ddThh:mm:ss...Z
      expect(payload.declaredAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    });

    it('passes through personType and coerces hasRfc to boolean', () => {
      const payload = buildTaxProfilePayload({
        personType: PERSON_TYPES.MORAL,
        hasRfc: 'yes',
      });
      expect(payload.personType).toBe(PERSON_TYPES.MORAL);
      expect(payload.hasRfc).toBe(true);
    });

    it('falls back to DEFAULT personType when missing', () => {
      const payload = buildTaxProfilePayload({});
      expect(payload.personType).toBe(DEFAULT_TAX_PROFILE.personType);
      expect(payload.hasRfc).toBe(false);
    });

    // XOLOLO 2026-12-16 — tests para los 4 campos CFDI 4.0 nuevos.
    it('persists RFC/razonSocial/regimenFiscal/cpFiscal cuando hasRfc=true', () => {
      const payload = buildTaxProfilePayload({
        personType: PERSON_TYPES.PHYSICAL_BUSINESS,
        hasRfc: true,
        rfc: '  araE720615ab1 ',
        razonSocial: '  Enrique Arias  ',
        regimenFiscal: '626',
        cpFiscal: '04000',
      });
      expect(payload.rfc).toBe('ARAE720615AB1'); // normalizado
      expect(payload.razonSocial).toBe('Enrique Arias');
      expect(payload.regimenFiscal).toBe('626');
      expect(payload.cpFiscal).toBe('04000');
    });

    it('limpia los 4 campos CFDI cuando hasRfc=false', () => {
      const payload = buildTaxProfilePayload({
        personType: PERSON_TYPES.INDIVIDUAL,
        hasRfc: false,
        rfc: 'XAXX010101000',
        razonSocial: 'Noop',
        regimenFiscal: '616',
        cpFiscal: '12345',
      });
      expect(payload.rfc).toBeNull();
      expect(payload.razonSocial).toBeNull();
      expect(payload.regimenFiscal).toBeNull();
      expect(payload.cpFiscal).toBeNull();
    });
  });

  describe('validateTaxProfilePayload', () => {
    it('sin errores para PF empresarial RESICO completo', () => {
      const errors = validateTaxProfilePayload({
        personType: PERSON_TYPES.PHYSICAL_BUSINESS,
        hasRfc: true,
        rfc: 'ARAE720615AB1',
        razonSocial: 'Enrique Arias',
        regimenFiscal: '626',
        cpFiscal: '04000',
      });
      expect(errors).toEqual({});
    });

    it('sin errores para hasRfc=false (no exige los 4 campos)', () => {
      const errors = validateTaxProfilePayload({
        personType: PERSON_TYPES.INDIVIDUAL,
        hasRfc: false,
      });
      expect(errors).toEqual({});
    });

    it('marca cada campo faltante cuando hasRfc=true', () => {
      const errors = validateTaxProfilePayload({
        personType: PERSON_TYPES.PHYSICAL_BUSINESS,
        hasRfc: true,
      });
      expect(errors.rfc).toBe('required');
      expect(errors.razonSocial).toBe('required');
      expect(errors.regimenFiscal).toBe('required');
      expect(errors.cpFiscal).toBe('required');
    });

    it('marca RFC con formato inválido', () => {
      const errors = validateTaxProfilePayload({
        personType: PERSON_TYPES.PHYSICAL_BUSINESS,
        hasRfc: true,
        rfc: '123',
        razonSocial: 'X',
        regimenFiscal: '626',
        cpFiscal: '04000',
      });
      expect(errors.rfc).toBe('invalid_format');
    });

    it('marca CP con formato inválido (no 5 dígitos)', () => {
      const errors = validateTaxProfilePayload({
        personType: PERSON_TYPES.PHYSICAL_BUSINESS,
        hasRfc: true,
        rfc: 'ARAE720615AB1',
        razonSocial: 'Enrique',
        regimenFiscal: '626',
        cpFiscal: 'ABC',
      });
      expect(errors.cpFiscal).toBe('invalid_format');
    });

    it('marca régimen inconsistente con personType (PF declarando 601 PM)', () => {
      const errors = validateTaxProfilePayload({
        personType: PERSON_TYPES.PHYSICAL_BUSINESS,
        hasRfc: true,
        rfc: 'ARAE720615AB1',
        razonSocial: 'Enrique',
        regimenFiscal: '601', // 601 es PM
        cpFiscal: '04000',
      });
      expect(errors.regimenFiscal).toBe('inconsistent_with_person_type');
    });
  });

  describe('isTaxProfileCfdiReady', () => {
    it('false si falta RFC', () => {
      expect(isTaxProfileCfdiReady({ hasRfc: false })).toBe(false);
    });

    it('true cuando los 4 campos están completos y válidos', () => {
      expect(
        isTaxProfileCfdiReady({
          personType: PERSON_TYPES.PHYSICAL_BUSINESS,
          hasRfc: true,
          rfc: 'ARAE720615AB1',
          razonSocial: 'Enrique Arias',
          regimenFiscal: '626',
          cpFiscal: '04000',
        })
      ).toBe(true);
    });

    it('false si falta un campo', () => {
      expect(
        isTaxProfileCfdiReady({
          personType: PERSON_TYPES.PHYSICAL_BUSINESS,
          hasRfc: true,
          rfc: 'ARAE720615AB1',
          razonSocial: 'Enrique Arias',
          regimenFiscal: '626',
          cpFiscal: null,
        })
      ).toBe(false);
    });
  });
});
