// XOLOLO 2026-12-16 — Catálogos SAT CFDI 4.0 relevantes para sellers
// de marketplace. Subset filtrado: solo los regímenes que un seller
// típico de Xololo puede tener. Catálogo oficial completo:
// http://omawww.sat.gob.mx/tramitesyservicios/Paginas/catalogos_emision_cfdi.htm
//
// LOCKED (toca ADR si se añade/quita régimen):
//   - 601 General Ley Personas Morales — PM general.
//   - 612 Actividades Empresariales y Profesionales — PF con negocio formal.
//   - 621 Incorporación Fiscal — vigente para quienes migraron antes de 2022.
//   - 626 Régimen Simplificado de Confianza (RESICO) — PF nuevo desde 2022.
//   - 603 Personas Morales con Fines no Lucrativos — AC/SC sin fines de lucro.
//   - 616 Sin obligaciones fiscales — residentes extranjeros sin RFC MX, etc.
//
// NO se incluyen regímenes como 605 (Sueldos y Salarios) porque un
// empleado puro no vende por plataforma — si viene aquí es porque además
// tiene una actividad empresarial y debe usar 612 o 626.

export const REGIMEN_FISCAL_OPTIONS = {
  // Personas Morales.
  '601': {
    code: '601',
    label: '601 — General de Ley Personas Morales',
    personType: 'moral',
    helper: 'Sociedades mercantiles (SA, SAPI, S de RL, etc.).',
  },
  '603': {
    code: '603',
    label: '603 — Personas Morales con Fines no Lucrativos',
    personType: 'moral',
    helper: 'Asociaciones y sociedades civiles sin fines de lucro (AC, SC).',
  },

  // Personas Físicas con actividad empresarial.
  '612': {
    code: '612',
    label: '612 — Actividades Empresariales y Profesionales',
    personType: 'physical_business',
    helper: 'PF con negocio formal: tienes alta en SAT con actividad empresarial o profesional.',
  },
  '621': {
    code: '621',
    label: '621 — Incorporación Fiscal (RIF)',
    personType: 'physical_business',
    helper: 'Vigente para quienes migraron antes de 2022. Nuevos contribuyentes van a RESICO (626).',
  },
  '626': {
    code: '626',
    label: '626 — Régimen Simplificado de Confianza (RESICO)',
    personType: 'physical_business',
    helper:
      'PF con ingresos hasta $3.5M anuales. Tasa ISR fija 1%–2.5% según ingreso. Más simple de llevar.',
  },

  // Sin RFC.
  '616': {
    code: '616',
    label: '616 — Sin obligaciones fiscales',
    personType: 'individual',
    helper: 'Particular que vende cosas usadas ocasionalmente. Compatible con Art. 9-IV LIVA.',
  },
};

// Lista ordenada para los <select> del form. Agrupa por tipo de persona
// y pone primero los más comunes.
export const REGIMEN_FISCAL_ORDER = ['626', '612', '601', '621', '603', '616'];

/**
 * Devuelve true si el régimen fiscal es compatible con el tipo de persona
 * declarado por el seller. Previene configuraciones inválidas como
 * personType='moral' + régimen 612 (que es solo PF).
 */
export const isRegimenValidForPersonType = (regimenCode, personType) => {
  const r = REGIMEN_FISCAL_OPTIONS[regimenCode];
  if (!r) return false;
  return r.personType === personType;
};

/**
 * Valida un RFC mexicano. Acepta ambos formatos (PF 13 chars, PM 12).
 * No consulta al SAT — solo valida estructura. Para validar vigencia,
 * se usará el endpoint de listas negras 69-B/69 en un PR separado.
 */
const RFC_REGEX_PF = /^[A-Z&Ñ]{4}\d{6}[A-Z0-9]{3}$/;
const RFC_REGEX_PM = /^[A-Z&Ñ]{3}\d{6}[A-Z0-9]{3}$/;

export const isValidRFC = rfc => {
  if (!rfc || typeof rfc !== 'string') return false;
  const trimmed = rfc.trim().toUpperCase();
  return RFC_REGEX_PF.test(trimmed) || RFC_REGEX_PM.test(trimmed);
};

export const detectRFCPersonType = rfc => {
  if (!rfc || typeof rfc !== 'string') return null;
  const trimmed = rfc.trim().toUpperCase();
  if (RFC_REGEX_PF.test(trimmed)) return 'physical_business';
  if (RFC_REGEX_PM.test(trimmed)) return 'moral';
  return null;
};

/**
 * Valida un CP mexicano: 5 dígitos.
 */
export const isValidCP = cp => {
  if (!cp) return false;
  return /^\d{5}$/.test(String(cp).trim());
};
