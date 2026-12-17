// XOLOLO ADR-012 — tests del catálogo LOCKED de municipios fronterizos.

import {
  MUNICIPIOS_FRONTERIZOS_NORTE,
  MUNICIPIOS_FRONTERIZOS_SUR,
  isMunicipioFronterizo,
  getRegionFronteriza,
  isFronteraCandidate,
  isFronteraEligible,
  describeFronteraStatus,
} from './xololoFronteraCatalog';

describe('Catálogo LOCKED — count de municipios por decreto', () => {
  test('Decreto NORTE lista 44 municipios en 6 estados (incluye San Quintín post-2020)', () => {
    // El decreto original DOF 31-dic-2018 listaba 43 municipios. San
    // Quintín se separó de Ensenada como municipio nuevo en 2020 y quedó
    // cubierto por el estímulo. Lista vigente a 2026 = 44.
    const count = Object.values(MUNICIPIOS_FRONTERIZOS_NORTE).reduce(
      (acc, arr) => acc + arr.length,
      0
    );
    expect(count).toBe(44);
    expect(Object.keys(MUNICIPIOS_FRONTERIZOS_NORTE)).toHaveLength(6);
  });

  test('Decreto SUR lista 23 municipios en 4 estados', () => {
    const count = Object.values(MUNICIPIOS_FRONTERIZOS_SUR).reduce(
      (acc, arr) => acc + arr.length,
      0
    );
    // 18 Chiapas + 2 Campeche + 2 Tabasco + 1 Q. Roo = 23.
    // La lista pública reportada varía entre 22 y 23 según fuentes; nos
    // quedamos con 23 que cubre Metapa (municipio chiquito a veces
    // omitido). La aprobación OPS es la que realmente aplica el 8%.
    expect(count).toBe(23);
    expect(Object.keys(MUNICIPIOS_FRONTERIZOS_SUR)).toHaveLength(4);
  });
});

describe('isMunicipioFronterizo — match case/accent-insensitive', () => {
  test('acepta "Tijuana" en "Baja California"', () => {
    expect(isMunicipioFronterizo('Tijuana', 'Baja California')).toBe(true);
  });
  test('acepta "tijuana" lowercase + "baja california" lowercase', () => {
    expect(isMunicipioFronterizo('tijuana', 'baja california')).toBe(true);
  });
  test('acepta "Mexicali" sin acentos', () => {
    expect(isMunicipioFronterizo('MEXICALI', 'BAJA CALIFORNIA')).toBe(true);
  });
  test('acepta "Tapachula" en Chiapas (sur)', () => {
    expect(isMunicipioFronterizo('Tapachula', 'Chiapas')).toBe(true);
  });
  test('acepta "Nuevo Laredo" en Tamaulipas', () => {
    expect(isMunicipioFronterizo('Nuevo Laredo', 'Tamaulipas')).toBe(true);
  });
  test('rechaza "Monterrey" en Nuevo León (no fronterizo)', () => {
    expect(isMunicipioFronterizo('Monterrey', 'Nuevo León')).toBe(false);
  });
  test('rechaza "CDMX"', () => {
    expect(isMunicipioFronterizo('Cuauhtémoc', 'Ciudad de México')).toBe(false);
  });
  test('rechaza municipio válido en estado incorrecto (Tijuana en Sonora)', () => {
    expect(isMunicipioFronterizo('Tijuana', 'Sonora')).toBe(false);
  });
  test('vacío/null → false', () => {
    expect(isMunicipioFronterizo('', 'Baja California')).toBe(false);
    expect(isMunicipioFronterizo('Tijuana', '')).toBe(false);
    expect(isMunicipioFronterizo(null, null)).toBe(false);
  });
});

describe('getRegionFronteriza', () => {
  test('Tijuana → norte', () => {
    expect(getRegionFronteriza('Tijuana', 'Baja California')).toBe('norte');
  });
  test('Tapachula → sur', () => {
    expect(getRegionFronteriza('Tapachula', 'Chiapas')).toBe('sur');
  });
  test('No fronterizo → null', () => {
    expect(getRegionFronteriza('Monterrey', 'Nuevo León')).toBeNull();
  });
});

describe('isFronteraCandidate — heurística UX (sin activar 8%)', () => {
  test('profile con municipioFiscal/estadoFiscal fronterizos → true', () => {
    expect(
      isFronteraCandidate({ municipioFiscal: 'Reynosa', estadoFiscal: 'Tamaulipas' })
    ).toBe(true);
  });
  test('profile sin esos campos → false', () => {
    expect(isFronteraCandidate({})).toBe(false);
    expect(isFronteraCandidate(null)).toBe(false);
  });
});

describe('isFronteraEligible — gate real (requiere verificación OPS)', () => {
  const future = new Date();
  future.setFullYear(future.getFullYear() + 1);
  const past = new Date();
  past.setFullYear(past.getFullYear() - 1);

  test('fronteraVerified=false → false', () => {
    expect(isFronteraEligible({ fronteraVerified: false })).toBe(false);
  });

  test('fronteraVerified=true pero sin fecha until → false', () => {
    expect(isFronteraEligible({ fronteraVerified: true })).toBe(false);
  });

  test('fronteraVerified=true + until futuro → true', () => {
    expect(
      isFronteraEligible({ fronteraVerified: true, fronteraVerifiedUntil: future.toISOString() })
    ).toBe(true);
  });

  test('fronteraVerified=true + until pasado → false (expirado)', () => {
    expect(
      isFronteraEligible({ fronteraVerified: true, fronteraVerifiedUntil: past.toISOString() })
    ).toBe(false);
  });

  test('Fase A: perfil candidato pero NO verificado → NO elegible', () => {
    expect(
      isFronteraEligible({
        municipioFiscal: 'Tijuana',
        estadoFiscal: 'Baja California',
        fronteraVerified: false,
      })
    ).toBe(false);
  });
});

describe('describeFronteraStatus', () => {
  const future = new Date();
  future.setFullYear(future.getFullYear() + 1);
  const past = new Date();
  past.setFullYear(past.getFullYear() - 1);

  test('verificado vigente', () => {
    const r = describeFronteraStatus({
      fronteraVerified: true,
      fronteraVerifiedUntil: future.toISOString(),
    });
    expect(r.kind).toBe('verified');
  });

  test('verificado expirado', () => {
    const r = describeFronteraStatus({
      fronteraVerified: true,
      fronteraVerifiedUntil: past.toISOString(),
    });
    expect(r.kind).toBe('expired');
  });

  test('candidato sin verificar → candidate + región', () => {
    const r = describeFronteraStatus({
      municipioFiscal: 'Tijuana',
      estadoFiscal: 'Baja California',
    });
    expect(r.kind).toBe('candidate');
    expect(r.region).toBe('norte');
  });

  test('no coincide con catálogo', () => {
    const r = describeFronteraStatus({
      municipioFiscal: 'Monterrey',
      estadoFiscal: 'Nuevo León',
    });
    expect(r.kind).toBe('no_match');
  });
});
