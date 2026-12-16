// XOLOLO 2026-12-16 — Gate antifraude fiscal: bloquea publish cuando
// el seller declaró tener RFC pero su perfil CFDI 4.0 está incompleto.
//
// Rationale: una vez que el seller marca hasRfc=true, Xololo necesita
// los 4 campos literales (RFC, razón social, régimen fiscal, CP
// fiscal) para poder emitir el CFDI de Ingreso del seller al buyer.
// Sin eso no hay comprobante fiscal válido ante SAT y la plataforma
// puede caer en responsabilidad solidaria (LISR 113-C fracc III).
//
// Comportamiento:
//   - casual_reseller → siempre permitido (Art. 9-IV LIVA, no requiere RFC).
//   - hasRfc=false    → permitido (gate por RFC faltante es otro concern,
//                       aquí gatemos inconsistencia: claro que tiene RFC
//                       pero no completó datos).
//   - hasRfc=true + perfil CFDI ready → permitido.
//   - hasRfc=true + perfil incompleto → BLOQUEADO (modal a /account).
//
// LOCKED (toca ADR + opinión fiscalista antes de modificar):
//   - Composición con ADR-007 (xololoCanPublish): los 2 gates son
//     independientes, ambos deben pasar para publicar. El orden en el
//     wizard es (1) plan activo → (2) perfil CFDI completo.
//   - casual_reseller sigue exento de este gate — su régimen no
//     requiere CFDI de Ingreso ni RFC.

import { isCasualReseller } from './xololoSellerMode';
import { getTaxProfile, isTaxProfileCfdiReady } from './xololoTaxProfile';

export const CANNOT_PUBLISH_TAX_REASONS = {
  INCOMPLETE_CFDI_PROFILE: 'incomplete_cfdi_profile',
};

/**
 * ¿El seller puede publicar según el estado de su perfil fiscal CFDI?
 *
 * @param {Object} currentUser - API entity del user autenticado
 * @returns {{ allowed: boolean, reason: string }}
 *   allowed=true → reason ∈ {'casual_exempt','no_rfc_declared','cfdi_ready'}
 *   allowed=false → reason = 'incomplete_cfdi_profile' (hasRfc=true pero
 *     falta RFC, razonSocial, regimenFiscal o cpFiscal, o están inválidos)
 */
export const canPublishByTaxProfile = currentUser => {
  if (!currentUser?.id) {
    // Usuario no autenticado: no es responsabilidad de este gate
    // (la ruta /l/new ya exige login). Permitido para no interferir.
    return { allowed: true, reason: 'not_authenticated' };
  }
  if (isCasualReseller(currentUser)) {
    return { allowed: true, reason: 'casual_exempt' };
  }
  const profile = getTaxProfile(currentUser);
  if (!profile?.hasRfc) {
    // Sin RFC declarado, Xololo retiene la tasa punitiva (20% ISR +
    // 100% IVA) pero el publish sí procede. El seller ya firmó la
    // declaración jurada al guardar el perfil.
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

export const isPublishAllowedByTaxProfile = currentUser =>
  canPublishByTaxProfile(currentUser).allowed;
