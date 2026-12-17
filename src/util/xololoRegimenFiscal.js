// XOLOLO 2026-12-17 — ADR-010: fuente de verdad del "¿es empresa?" para
// efectos del Art. 9-IV LIVA (bienes muebles usados).
//
// Art. 9 fracc. IV LIVA: "No se pagará el impuesto en la enajenación de
// bienes muebles usados, a excepción de los enajenados por empresas."
//
// Art. 16 CFF (al que remite LIVA): "Se considera empresa la persona
// física o moral que realice actividades comerciales, industriales,
// agrícolas, ganaderas, pesqueras o silvícolas."
//
// Decisión Xololo: el régimen fiscal SAT del seller es la fuente de
// verdad del is-empresa. El `personType` auto-declarado NO es fuente
// primaria; se deriva del régimen. Mientras no tengamos la Constancia
// SAT parseada por Gigstack, el régimen declarado en el perfil (uno de
// los 6 regímenes del catálogo) es el input, y se valida estructura
// únicamente (RFC + régimen + CP + razón social). Al integrar Gigstack,
// la Constancia sobrescribe este input con las obligaciones reales.
//
// LOCKED (toca ADR-010 + opinión fiscalista antes de modificar):
//   - La lista ENTERPRISE_REGIMENES (601, 603, 612, 621, 626) no se
//     modifica. Caso borderline 612 (profesional vs empresarial) se
//     resuelve conservador = empresa hasta Gigstack.
//   - Default sin régimen declarado = 'moral' (PM) → IVA 16%. Fail-close.
//   - casual_reseller NUNCA toma el régimen; su modo manda:
//     effectivePersonType siempre 'individual'.

import { PERSON_TYPES } from './xololoPayout';

// Regímenes que el Art. 16 CFF identifica estructuralmente como
// "empresa". No incluye 616 (sin obligaciones) ni 605 (sueldos, no en
// catálogo hoy).
export const ENTERPRISE_REGIMENES = new Set(['601', '603', '612', '621', '626']);

// Regímenes de personas morales (base para derivar personType).
const MORAL_REGIMENES = new Set(['601', '603']);

// Regímenes de personas físicas con actividad empresarial.
const PHYSICAL_BUSINESS_REGIMENES = new Set(['612', '621', '626']);

// Regímenes de personas físicas sin actividad empresarial (particular).
const INDIVIDUAL_REGIMENES = new Set(['616']);

/**
 * ¿El régimen fiscal corresponde a una "empresa" en términos del
 * Art. 16 CFF? LOCKED por ADR-010.
 *
 * Reglas:
 *   - 601, 603 (PM) → true
 *   - 612, 621, 626 (PF empresarial) → true
 *   - 616 (sin obligaciones) → false
 *   - null/undefined/'' → true (fail-close: trátalo como empresa).
 *   - Código no reconocido → true (mismo fail-close).
 */
export const isEnterpriseRegimen = regimenCode => {
  if (!regimenCode) return true;
  if (INDIVIDUAL_REGIMENES.has(regimenCode)) return false;
  // Todo lo demás (empresarial declarado O código inválido) → empresa.
  return true;
};

/**
 * Deriva el PERSON_TYPE canónico del régimen fiscal. Es la ÚNICA función
 * que debe usarse para obtener el personType efectivo del motor fiscal.
 *
 * Reglas:
 *   - PM (601, 603) → MORAL
 *   - PF empresarial (612, 621, 626) → PHYSICAL_BUSINESS
 *   - 616 → INDIVIDUAL
 *   - null/undefined/'' / desconocido → PHYSICAL_BUSINESS (fail-close
 *     del lado retenedor: MORAL no retiene LISR 113-A ni LIVA 18-J,
 *     entonces usar MORAL como default dejaría a Xololo sin retener
 *     a sellers de régimen desconocido — riesgo de responsabilidad
 *     solidaria LISR 113-C. El 95% de sellers Xololo son PF
 *     empresarial, así que el default retiene correcto para ellos; la
 *     PM genuina declara 601/603 y cae en MORAL explícitamente).
 */
export const derivePersonTypeFromRegimen = regimenCode => {
  if (!regimenCode) return PERSON_TYPES.PHYSICAL_BUSINESS;
  if (MORAL_REGIMENES.has(regimenCode)) return PERSON_TYPES.MORAL;
  if (PHYSICAL_BUSINESS_REGIMENES.has(regimenCode)) return PERSON_TYPES.PHYSICAL_BUSINESS;
  if (INDIVIDUAL_REGIMENES.has(regimenCode)) return PERSON_TYPES.INDIVIDUAL;
  // Código desconocido → PHYSICAL_BUSINESS (fail-close del lado
  // retenedor; mismo razonamiento que el default sin régimen).
  return PERSON_TYPES.PHYSICAL_BUSINESS;
};

/**
 * Deriva el personType efectivo combinando sellerMode + régimen fiscal.
 * Es lo que deben consumir los formularios y el XoloPayoutPreview.
 *
 *   - sellerMode === 'casual_reseller' → siempre INDIVIDUAL (el modo
 *     manda, no requiere régimen; el seller firmó la declaración de
 *     Art. 9-IV al activarlo).
 *   - sellerMode === 'store' → derivar del régimen fiscal.
 *
 * El `personType` auto-declarado del profile se IGNORA. Si alguien lo
 * pasa, no afecta este cálculo (ver ADR-010 §3).
 */
export const getEffectivePersonType = ({ sellerMode, regimenFiscal } = {}) => {
  if (sellerMode === 'casual_reseller') return PERSON_TYPES.INDIVIDUAL;
  return derivePersonTypeFromRegimen(regimenFiscal);
};

/**
 * ¿Es compatible aplicar la clasificación EXENTO_9_IV con el régimen
 * actual del seller? Solo cuando NO es empresa.
 *
 * Se usa en 2 lugares:
 *   1. TaxClassificationField: ocultar la opción del dropdown.
 *   2. Motor fiscal (XoloPayoutPreview): ignorar un override previo
 *      aprobado por OPS cuando el seller ya cambió a régimen empresarial.
 */
export const isArt9IVCompatibleWithRegimen = regimenCode =>
  !isEnterpriseRegimen(regimenCode);
