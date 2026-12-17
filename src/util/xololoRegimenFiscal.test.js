// XOLOLO ADR-010 — tests del motor "régimen fiscal → is-empresa".

import {
  ENTERPRISE_REGIMENES,
  isEnterpriseRegimen,
  derivePersonTypeFromRegimen,
  getEffectivePersonType,
  isArt9IVCompatibleWithRegimen,
} from './xololoRegimenFiscal';
import { PERSON_TYPES } from './xololoPayout';

describe('ENTERPRISE_REGIMENES — LOCKED por ADR-010', () => {
  test('contiene exactamente 601, 603, 612, 621, 626', () => {
    expect([...ENTERPRISE_REGIMENES].sort()).toEqual(['601', '603', '612', '621', '626']);
  });
});

describe('isEnterpriseRegimen', () => {
  test('601 General PM → empresa', () => {
    expect(isEnterpriseRegimen('601')).toBe(true);
  });
  test('603 PM no lucrativa → empresa', () => {
    expect(isEnterpriseRegimen('603')).toBe(true);
  });
  test('612 Actividades Empresariales y Profesionales → empresa (conservador)', () => {
    expect(isEnterpriseRegimen('612')).toBe(true);
  });
  test('626 RESICO → empresa', () => {
    expect(isEnterpriseRegimen('626')).toBe(true);
  });
  test('616 Sin obligaciones → NO empresa', () => {
    expect(isEnterpriseRegimen('616')).toBe(false);
  });
  test('null/undefined/vacío → empresa (fail-close)', () => {
    expect(isEnterpriseRegimen(null)).toBe(true);
    expect(isEnterpriseRegimen(undefined)).toBe(true);
    expect(isEnterpriseRegimen('')).toBe(true);
  });
  test('código desconocido → empresa (fail-close)', () => {
    expect(isEnterpriseRegimen('999')).toBe(true);
  });
});

describe('derivePersonTypeFromRegimen', () => {
  test('601 → MORAL', () => {
    expect(derivePersonTypeFromRegimen('601')).toBe(PERSON_TYPES.MORAL);
  });
  test('603 → MORAL', () => {
    expect(derivePersonTypeFromRegimen('603')).toBe(PERSON_TYPES.MORAL);
  });
  test('612 → PHYSICAL_BUSINESS', () => {
    expect(derivePersonTypeFromRegimen('612')).toBe(PERSON_TYPES.PHYSICAL_BUSINESS);
  });
  test('621 → PHYSICAL_BUSINESS', () => {
    expect(derivePersonTypeFromRegimen('621')).toBe(PERSON_TYPES.PHYSICAL_BUSINESS);
  });
  test('626 RESICO → PHYSICAL_BUSINESS', () => {
    expect(derivePersonTypeFromRegimen('626')).toBe(PERSON_TYPES.PHYSICAL_BUSINESS);
  });
  test('616 → INDIVIDUAL', () => {
    expect(derivePersonTypeFromRegimen('616')).toBe(PERSON_TYPES.INDIVIDUAL);
  });
  test('null/vacío → PHYSICAL_BUSINESS (fail-close del lado retenedor)', () => {
    // PM no retiene LISR 113-A ni LIVA 18-J, así que default MORAL
    // dejaría a Xololo sin retener a sellers de régimen desconocido.
    // Default PHYSICAL_BUSINESS garantiza retención para el 95% real.
    expect(derivePersonTypeFromRegimen(null)).toBe(PERSON_TYPES.PHYSICAL_BUSINESS);
    expect(derivePersonTypeFromRegimen('')).toBe(PERSON_TYPES.PHYSICAL_BUSINESS);
  });
  test('código desconocido → PHYSICAL_BUSINESS (mismo fail-close)', () => {
    expect(derivePersonTypeFromRegimen('999')).toBe(PERSON_TYPES.PHYSICAL_BUSINESS);
  });
});

describe('getEffectivePersonType', () => {
  test('casual_reseller → INDIVIDUAL independiente del régimen', () => {
    expect(getEffectivePersonType({ sellerMode: 'casual_reseller' })).toBe(PERSON_TYPES.INDIVIDUAL);
    expect(
      getEffectivePersonType({ sellerMode: 'casual_reseller', regimenFiscal: '601' })
    ).toBe(PERSON_TYPES.INDIVIDUAL);
  });

  test('store con 626 RESICO → PHYSICAL_BUSINESS', () => {
    expect(getEffectivePersonType({ sellerMode: 'store', regimenFiscal: '626' })).toBe(
      PERSON_TYPES.PHYSICAL_BUSINESS
    );
  });

  test('store con 616 → INDIVIDUAL', () => {
    expect(getEffectivePersonType({ sellerMode: 'store', regimenFiscal: '616' })).toBe(
      PERSON_TYPES.INDIVIDUAL
    );
  });

  test('store con 601 PM → MORAL', () => {
    expect(getEffectivePersonType({ sellerMode: 'store', regimenFiscal: '601' })).toBe(
      PERSON_TYPES.MORAL
    );
  });

  test('store sin régimen declarado → PHYSICAL_BUSINESS (fail-close retenedor)', () => {
    expect(getEffectivePersonType({ sellerMode: 'store' })).toBe(
      PERSON_TYPES.PHYSICAL_BUSINESS
    );
    expect(getEffectivePersonType({ sellerMode: 'store', regimenFiscal: null })).toBe(
      PERSON_TYPES.PHYSICAL_BUSINESS
    );
  });

  test('sin args → PHYSICAL_BUSINESS', () => {
    expect(getEffectivePersonType()).toBe(PERSON_TYPES.PHYSICAL_BUSINESS);
  });
});

describe('isArt9IVCompatibleWithRegimen', () => {
  test('régimen empresarial → NO compatible (Art. 9 IV no aplica a empresas)', () => {
    expect(isArt9IVCompatibleWithRegimen('601')).toBe(false);
    expect(isArt9IVCompatibleWithRegimen('612')).toBe(false);
    expect(isArt9IVCompatibleWithRegimen('626')).toBe(false);
  });
  test('616 → compatible', () => {
    expect(isArt9IVCompatibleWithRegimen('616')).toBe(true);
  });
  test('sin régimen → NO compatible (fail-close)', () => {
    expect(isArt9IVCompatibleWithRegimen(null)).toBe(false);
  });
});
