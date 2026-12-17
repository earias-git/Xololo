// XOLOLO 2026-12-17 — Gate antifraude fiscal server-side (espejo del
// helper client src/util/xololoCanPublishTaxProfile.js).
//
// Rationale (ADR-007 PR 2 patrón): un colaborador con admin cuyo perfil
// CFDI está incompleto podría forzar el POST de publishDraft bypass del
// modal del wizard. Este módulo se llama desde team-as.publishDraft
// después del plan gate, para cerrar ese hoyo.
//
// Decisión de diseño:
//   - NO emitimos CFDI al momento del publish; el gate aquí es
//     declarativo (asegura que al momento del primer checkout el PAC
//     podrá timbrar sin datos faltantes).
//   - Validación de estructura solamente: formato RFC/CP y lista blanca
//     de regímenes SAT. Validación de vigencia contra 69/69-B va en un
//     módulo separado (a futuro).
//   - casual_reseller exento — Art. 9-IV LIVA, no requiere RFC ni
//     emite CFDI por la venta de bienes muebles usados.
//
// LOCKED (toca ADR + opinión fiscalista antes de modificar):
//   - La lista de ALLOWED_REGIMENES_FISCALES debe coincidir con las
//     claves de REGIMEN_FISCAL_OPTIONS en src/config/satCfdiCatalogs.js.
//   - Los 4 campos requeridos (rfc, razonSocial, regimenFiscal,
//     cpFiscal) deben coincidir con validateTaxProfilePayload del
//     helper client.

// RFC: 13 chars para PF, 12 chars para PM.
const RFC_REGEX_PF = /^[A-Z&Ñ]{4}\d{6}[A-Z0-9]{3}$/;
const RFC_REGEX_PM = /^[A-Z&Ñ]{3}\d{6}[A-Z0-9]{3}$/;

// Subset de regímenes SAT aceptados por Xololo (ver satCfdiCatalogs.js
// para la descripción humana de cada uno). Mantener sincronizado.
const ALLOWED_REGIMENES_FISCALES = new Set([
  '601', // PM — General de Ley Personas Morales
  '603', // PM — Fines no Lucrativos (AC/SC)
  '612', // PF — Actividades Empresariales y Profesionales
  '621', // PF — RIF (vigente para quienes migraron antes de 2022)
  '626', // PF — RESICO
  '616', // PF — Sin obligaciones fiscales
]);

// XOLOLO ADR-010 — Regímenes que estructuralmente califican como
// "empresa" para Art. 9-IV LIVA (ver Art. 16 CFF). LOCKED: debe espejar
// ENTERPRISE_REGIMENES de src/util/xololoRegimenFiscal.js.
const ENTERPRISE_REGIMENES = new Set(['601', '603', '612', '621', '626']);

/**
 * ADR-010: ¿el régimen implica enajenar como "empresa"? Null/vacío =
 * fail-close (asumimos empresa).
 */
const isEnterpriseRegimen = regimenCode => {
  if (!regimenCode) return true;
  if (regimenCode === '616') return false;
  return true;
};

const CANNOT_PUBLISH_TAX_REASONS = {
  INCOMPLETE_CFDI_PROFILE: 'incomplete_cfdi_profile',
};

const isValidRFC = rfc => {
  if (!rfc || typeof rfc !== 'string') return false;
  const trimmed = rfc.trim().toUpperCase();
  return RFC_REGEX_PF.test(trimmed) || RFC_REGEX_PM.test(trimmed);
};

const isValidCP = cp => {
  if (!cp) return false;
  return /^\d{5}$/.test(String(cp).trim());
};

/**
 * Espeja validateTaxProfilePayload del client: devuelve true solo si
 * los 4 campos CFDI 4.0 están presentes y son estructuralmente válidos.
 */
const isTaxProfileCfdiReady = profile => {
  if (!profile) return false;
  if (!profile.hasRfc) return false;
  if (!isValidRFC(profile.rfc)) return false;
  if (!profile.razonSocial || String(profile.razonSocial).trim().length < 2) return false;
  if (!profile.regimenFiscal || !ALLOWED_REGIMENES_FISCALES.has(profile.regimenFiscal)) return false;
  if (!isValidCP(profile.cpFiscal)) return false;
  return true;
};

/**
 * Espeja canPublishByTaxProfile del client. Recibe el shape raw del
 * profile de la Marketplace API (resp.data.data.attributes.profile),
 * NO el objeto normalizado del cliente.
 *
 * @returns {{ allowed: boolean, reason: string }}
 */
const canPublishByTaxProfile = profileFromApi => {
  if (!profileFromApi) {
    // Sin profile legible → no es rol de este gate decidir, fail-open.
    // (El plan gate ya es fail-close si no puede leer al admin.)
    return { allowed: true, reason: 'no_profile_available' };
  }
  const sellerMode = profileFromApi.publicData?.sellerMode;
  if (sellerMode === 'casual_reseller') {
    return { allowed: true, reason: 'casual_exempt' };
  }
  const stored = profileFromApi.protectedData?.xololoTaxProfile;
  // Perfil no declarado aún → DEFAULT_TAX_PROFILE del client asume
  // hasRfc=true + campos nulos. Trátalo igual: faltan los 4 campos.
  // Pero: un admin que nunca tocó el form y nunca publicó, cuando
  // llegue aquí (porque un colaborador trata de publicar en su nombre)
  // DEBE ser bloqueado para que vaya a llenarlo.
  const profile = stored || {
    hasRfc: true,
    rfc: null,
    razonSocial: null,
    regimenFiscal: null,
    cpFiscal: null,
  };
  if (!profile.hasRfc) {
    return { allowed: true, reason: 'no_rfc_declared' };
  }
  if (isTaxProfileCfdiReady(profile)) {
    return { allowed: true, reason: 'cfdi_ready' };
  }
  return {
    allowed: false,
    reason: CANNOT_PUBLISH_TAX_REASONS.INCOMPLETE_CFDI_PROFILE,
  };
};

module.exports = {
  canPublishByTaxProfile,
  isTaxProfileCfdiReady,
  isValidRFC,
  isValidCP,
  ALLOWED_REGIMENES_FISCALES,
  ENTERPRISE_REGIMENES,
  isEnterpriseRegimen,
  CANNOT_PUBLISH_TAX_REASONS,
};
