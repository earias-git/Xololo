import { PERSON_TYPES } from './xololoPayout';
import { isValidRFC, isValidCP, REGIMEN_FISCAL_OPTIONS } from '../config/satCfdiCatalogs';

// XOLOLO: perfil fiscal del seller.
//
// Se declara una sola vez en Account Settings y aplica a TODOS sus listings.
// A diferencia de xololoTaxClassification (que vive por listing y requiere
// revisión humana), este perfil es del propio seller y afecta cómo se calcula
// el ISR 113-A y la retención por falta de RFC.
//
// Shape persistido en currentUser.attributes.profile.protectedData.xololoTaxProfile:
//   {
//     personType: 'individual' | 'physical_business' | 'moral',
//     hasRfc: true | false,
//     // XOLOLO 2026-12-16 — nuevos campos CFDI 4.0 (requeridos por el
//     // PAC para timbrar el CFDI de Ingreso del seller al buyer):
//     rfc: 'ARAE720615AB1',          // string o null — literal, 12/13 chars
//     razonSocial: 'ENRIQUE ARIAS',  // string o null — nombre fiscal exacto
//     regimenFiscal: '626',          // código SAT (REGIMEN_FISCAL_OPTIONS)
//     cpFiscal: '04000',             // CP del domicilio fiscal, 5 dígitos
//     declaredAt: '2026-10-18T...',
//   }
//
// Backwards compat: perfiles viejos sin los 4 campos nuevos siguen
// funcionando; el preview simplemente no muestra razón social ni CP.
// Los campos se marcan como requeridos SOLO cuando hasRfc=true.
//
// Interpretación legal (apegada a lo estricto, acordada con el usuario).
// Los nombres técnicos (individual / physical_business / moral) vienen del
// motor de cálculo (xololoPayout); abajo se explican con el término humano
// mexicano con el que el seller los reconoce:
//
//   individual (particular)
//                     → vende bienes propios ocasionalmente.
//                       NO causa ISR 113-A ni se le retiene IVA 113-C
//                       (no es "empresario" en términos LISR). Riesgo:
//                       si se vuelve habitual, el SAT puede reclasificarlo.
//
//   physical_business (persona física con actividad empresarial)
//                     → RESICO o Régimen General. SÍ aplica tabla
//                       LISR 113-A: 1% enajenación/servicios, 2.1%
//                       transporte, 4% hospedaje. Sin RFC → 20% ISR
//                       + 16% IVA.
//
//   moral (persona moral)
//                     → SA/SAPI/SC/AC. NO entra al régimen 113-A (es
//                       régimen de personas físicas). La plataforma no
//                       retiene ISR; la PM lo paga por su cuenta.
//
// Default: null (todavía no declaró). El preview trata null como
// "physical_business + hasRfc=true" porque es el caso más común en Xololo
// y el más conservador para el seller (le retiene algo). Al salir de ese
// default, el seller firma la declaración jurada y Xololo registra timestamp.

// Reexportamos PERSON_TYPES del motor de cálculo (xololoPayout) para que
// toda la app use los mismos valores canónicos: 'individual' |
// 'physical_business' | 'moral'. Las etiquetas humanas viven en el array
// de opciones de abajo.
export { PERSON_TYPES };

export const PERSON_TYPE_OPTIONS = [
  {
    key: PERSON_TYPES.PHYSICAL_BUSINESS,
    label: 'Persona física con actividad empresarial (RESICO o Régimen General)',
    helper:
      'Vendes como negocio: tienes RFC o estás por obtenerlo. Xololo retiene el ISR mensual (1% enajenación, 2.1% transporte, 4% hospedaje) y el IVA cuando aplica.',
  },
  {
    key: PERSON_TYPES.INDIVIDUAL,
    label: 'Particular — vendo mis cosas usadas ocasionalmente',
    helper:
      'No eres empresario para efectos del SAT (Art. 9 IV LIVA). Xololo NO retiene ISR 113-A. Si vendes habitualmente el SAT puede reclasificarte y exigirte RFC y declaraciones.',
  },
  {
    key: PERSON_TYPES.MORAL,
    label: 'Persona moral (SA, SAPI, SC, AC)',
    helper:
      'Tu empresa paga el ISR por su cuenta. Xololo no retiene ISR 113-A, sólo factura con el RFC de la empresa.',
  },
];

/**
 * Shape por default cuando el seller aún no declaró. Se trata como
 * "physical_business con RFC" en los cálculos para proteger a Xololo.
 */
export const DEFAULT_TAX_PROFILE = {
  personType: PERSON_TYPES.PHYSICAL_BUSINESS,
  hasRfc: true,
  rfc: null,
  razonSocial: null,
  regimenFiscal: null,
  cpFiscal: null,
  // XOLOLO ADR-012 (Fase A) — dirección fiscal ampliada para catálogo
  // de zona fronteriza. Opcionales: solo requeridos cuando el seller
  // quiera aplicar IVA 8% (Fase B).
  estadoFiscal: null,
  municipioFiscal: null,
  // XOLOLO ADR-012 — gate real de IVA 8%. Solo OPS puede ponerlos en
  // true (verificando CSF + comprobante domicilio + acuse de
  // inscripción al Padrón de Beneficiarios del Estímulo). El seller
  // NO puede autodeclarar fronteraVerified=true.
  fronteraVerified: false,
  fronteraVerifiedAt: null,
  fronteraVerifiedUntil: null,
  declaredAt: null,
};

/**
 * Lee el perfil fiscal de un currentUser (shape de SDK). Devuelve
 * DEFAULT_TAX_PROFILE si no está declarado.
 */
export const getTaxProfile = currentUser => {
  const stored = currentUser?.attributes?.profile?.protectedData?.xololoTaxProfile;
  if (!stored) return DEFAULT_TAX_PROFILE;
  return {
    personType: stored.personType || DEFAULT_TAX_PROFILE.personType,
    hasRfc: typeof stored.hasRfc === 'boolean' ? stored.hasRfc : DEFAULT_TAX_PROFILE.hasRfc,
    rfc: stored.rfc || null,
    razonSocial: stored.razonSocial || null,
    regimenFiscal: stored.regimenFiscal || null,
    cpFiscal: stored.cpFiscal || null,
    // ADR-012 Fase A — frontera: solo lectura, el seller no los puede
    // autoactivar; los guard los setea OPS.
    estadoFiscal: stored.estadoFiscal || null,
    municipioFiscal: stored.municipioFiscal || null,
    fronteraVerified: stored.fronteraVerified === true,
    fronteraVerifiedAt: stored.fronteraVerifiedAt || null,
    fronteraVerifiedUntil: stored.fronteraVerifiedUntil || null,
    declaredAt: stored.declaredAt || null,
  };
};

/**
 * Normaliza el RFC al formato canónico (uppercase, sin espacios).
 */
const normalizeRfc = rfc =>
  typeof rfc === 'string' ? rfc.trim().toUpperCase().replace(/\s+/g, '') : null;

/**
 * Construye el payload a persistir en profile.protectedData.xololoTaxProfile
 * desde los valores del TaxProfileForm.
 *
 * Si hasRfc=false → limpia los 4 campos fiscales (RFC, razón, régimen, CP)
 * para evitar datos inconsistentes.
 */
export const buildTaxProfilePayload = values => {
  const personType = values?.personType || DEFAULT_TAX_PROFILE.personType;
  const hasRfc = !!values?.hasRfc;
  const base = {
    personType,
    hasRfc,
    declaredAt: new Date().toISOString(),
  };
  // ADR-012 Fase A: capturamos estado/municipio aun si no hay RFC (útil
  // para dirección de envío por default). Los flags fronteraVerified*
  // NO viajan en este payload: solo OPS los setea vía endpoint
  // administrativo separado (Fase B).
  const estadoFiscal = values?.estadoFiscal ? String(values.estadoFiscal).trim() : null;
  const municipioFiscal = values?.municipioFiscal
    ? String(values.municipioFiscal).trim()
    : null;

  if (!hasRfc) {
    return {
      ...base,
      rfc: null,
      razonSocial: null,
      regimenFiscal: null,
      cpFiscal: null,
      estadoFiscal,
      municipioFiscal,
    };
  }
  return {
    ...base,
    rfc: normalizeRfc(values?.rfc),
    razonSocial: values?.razonSocial ? String(values.razonSocial).trim() : null,
    regimenFiscal: values?.regimenFiscal || null,
    cpFiscal: values?.cpFiscal ? String(values.cpFiscal).trim() : null,
    estadoFiscal,
    municipioFiscal,
  };
};

/**
 * Valida un payload de perfil fiscal antes de persistir. Devuelve
 * un objeto con errores por campo (shape compatible con Final Form).
 * Vacío = válido.
 */
export const validateTaxProfilePayload = values => {
  const errors = {};
  const hasRfc = !!values?.hasRfc;
  if (!values?.personType) errors.personType = 'required';

  if (hasRfc) {
    if (!values.rfc) {
      errors.rfc = 'required';
    } else if (!isValidRFC(values.rfc)) {
      errors.rfc = 'invalid_format';
    }
    if (!values.razonSocial || String(values.razonSocial).trim().length < 2) {
      errors.razonSocial = 'required';
    }
    if (!values.regimenFiscal || !REGIMEN_FISCAL_OPTIONS[values.regimenFiscal]) {
      errors.regimenFiscal = 'required';
    } else {
      // Consistencia régimen ↔ personType.
      const expected = REGIMEN_FISCAL_OPTIONS[values.regimenFiscal].personType;
      if (values.personType && values.personType !== expected) {
        errors.regimenFiscal = 'inconsistent_with_person_type';
      }
    }
    if (!values.cpFiscal) {
      errors.cpFiscal = 'required';
    } else if (!isValidCP(values.cpFiscal)) {
      errors.cpFiscal = 'invalid_format';
    }
  }
  return errors;
};

/**
 * ¿El perfil tiene los 4 campos CFDI 4.0 completos y válidos? Lo usan
 * los gates de publish/payout para decidir si el seller puede operar
 * en el régimen con retenciones + CFDI.
 */
export const isTaxProfileCfdiReady = profile => {
  if (!profile) return false;
  if (!profile.hasRfc) return false;
  return Object.keys(validateTaxProfilePayload(profile)).length === 0;
};
