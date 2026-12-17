// XOLOLO: modo de operación del seller y clasificación fiscal
// automática para ventas de segunda mano.
//
// Dos conceptos ortogonales:
//
//   1) sellerMode (perfil del usuario, publicData.sellerMode):
//        - 'store': seller con tienda, suscripción, catálogo recurrente.
//                   Puede vender nuevo y usado.
//        - 'casual_reseller': particular que vende sus bienes usados
//                   ocasionalmente. Sin tienda, sin suscripción, sin
//                   catálogo. Fiscalmente debe ser personType='individual'
//                   para que apliquen las exenciones de Art. 9 IV LIVA
//                   y no 113-A LISR.
//
//   2) condition (del listing, publicData.condition):
//        - 'new': artículo nuevo.
//        - 'used': artículo usado / segunda mano.
//
// La condición de "venta particular de bien usado" (exenta de IVA por
// Art. 9 IV LIVA y fuera de 113-A LISR) depende de la COMBINACIÓN de
// condition='used' + personType='individual'. El sellerMode casual es
// un atajo UX: fuerza esos defaults automáticamente, pero no es
// requisito legal; un seller 'store' particular que lista un usado
// también entra en Art. 9 IV.
//
// Reversamente: un casual que accidentalmente estuviera marcado como
// 'physical_business' NO entra en Art. 9 IV — habría actividad
// empresarial.

import { PERSON_TYPES } from './xololoPayout';
import { TAX_CLASSIFICATIONS, getClassificationByCode } from './xololoTaxClassification';
import {
  getEffectivePersonType,
  isArt9IVCompatibleWithRegimen,
} from './xololoRegimenFiscal';

export const SELLER_MODES = {
  STORE: 'store',
  CASUAL_RESELLER: 'casual_reseller',
};

// Nota: la comisión de servicios administrativos de Xololo ya NO
// depende de sellerMode. Se calcula por producto (según el precio del
// listing) con una tabla por tramos definida en xololoPayout.js como
// COMMISSION_TIERS. Un mismo seller puede tener listings en distintos
// tramos. sellerMode sigue determinando otras cosas: aplicación de
// Art. 9 IV LIVA para 'casual_reseller'+'individual', ocultar storefront
// y suscripción (fase 2 producto).

export const LISTING_CONDITIONS = {
  NEW: 'new',
  USED: 'used',
};

export const LISTING_CONDITION_OPTIONS = [
  { key: LISTING_CONDITIONS.NEW, label: 'Nuevo' },
  { key: LISTING_CONDITIONS.USED, label: 'Usado / segunda mano' },
];

/**
 * Modo de venta del seller según su perfil. Si no lo declaró, default
 * conservador: 'store' (asumimos actividad empresarial, le retiene
 * algo). Al cambiar a 'casual_reseller' Xololo oculta la tienda y
 * fuerza personType='individual'.
 */
export const getSellerMode = currentUser => {
  const stored = currentUser?.attributes?.profile?.publicData?.sellerMode;
  return stored === SELLER_MODES.CASUAL_RESELLER
    ? SELLER_MODES.CASUAL_RESELLER
    : SELLER_MODES.STORE;
};

export const isCasualReseller = currentUser =>
  getSellerMode(currentUser) === SELLER_MODES.CASUAL_RESELLER;

/**
 * Resuelve el personType efectivo a partir de la entrada. ADR-010:
 * el régimen fiscal SAT es la fuente de verdad. Si el caller pasa
 * `regimenFiscal` y/o `sellerMode`, el valor se deriva vía
 * getEffectivePersonType. Si sólo pasa `personType` (callers legacy que
 * aún no migraron), se usa ese valor tal cual. Nueva llamada preferida:
 *   resolveUsedGoodsOverride({ condition, sellerMode, regimenFiscal })
 */
const resolveEffectivePersonType = ({ sellerMode, regimenFiscal, personType }) => {
  if (sellerMode != null || regimenFiscal != null) {
    return getEffectivePersonType({ sellerMode, regimenFiscal });
  }
  return personType;
};

/**
 * Resuelve el override fiscal AUTOMÁTICO que corresponde cuando el
 * artículo es usado. Retorna null cuando no debe aplicarse override
 * automático (el seller sigue en los defaults de categoría o en la
 * clasificación especial que haya declarado manualmente).
 *
 * Regla (ADR-010, apegada al Art. 9-IV LIVA + Art. 16 CFF):
 *
 *   condition === 'used' AND effectivePersonType === 'individual'
 *     → EXENTO_9_IV automático. "Individual" se deriva del régimen
 *       fiscal SAT (hoy 616 "Sin obligaciones") O del sellerMode
 *       'casual_reseller'. Nunca del personType auto-declarado.
 *
 *   Cualquier otra combinación → null (sin override automático).
 *     - Particular que vende nuevo: comercial normal.
 *     - PF empresarial o PM que vende usado: comercial normal.
 *       (Art. 9-IV excluye expresamente a empresas.)
 *
 * Nota de compatibilidad: el shim `resolveEffectivePersonType` acepta
 * tanto `{sellerMode, regimenFiscal}` (preferido) como `{personType}`
 * para no romper tests antiguos. Nuevos callers pasan sellerMode +
 * regimenFiscal; personType auto-declarado se ignora cuando cualquiera
 * de los otros 2 llega.
 */
export const resolveUsedGoodsOverride = args => {
  const { condition } = args;
  if (condition !== LISTING_CONDITIONS.USED) return null;
  const effective = resolveEffectivePersonType(args);
  if (effective !== PERSON_TYPES.INDIVIDUAL) return null;
  const entry = getClassificationByCode(TAX_CLASSIFICATIONS.EXENTO_9_IV);
  if (!entry) return null;
  return {
    ivaMode: entry.ivaMode,
    taxActivity: entry.taxActivity,
    ivaArticle: entry.ivaArticle,
    source: 'auto_used_particular',
    label: entry.label,
  };
};

/**
 * ADR-010: ¿un override manual EXENTO_9_IV previamente aprobado por OPS
 * sigue siendo compatible con el modo + régimen fiscal actual del seller?
 *
 *   - casual_reseller → siempre compatible (su modo garantiza no empresa).
 *   - store → compatible solo si régimen ∈ {616} (no empresarial).
 *
 * Si incompatible, el motor ignora el override y se encola un ticket
 * OPS al cambio de régimen (hook en ManageAccountPage, follow-up).
 */
export const isManualOverrideStillValidForRegimen = (
  overrideCode,
  { regimenFiscal, sellerMode } = {}
) => {
  if (overrideCode !== TAX_CLASSIFICATIONS.EXENTO_9_IV) return true;
  if (sellerMode === SELLER_MODES.CASUAL_RESELLER) return true;
  return isArt9IVCompatibleWithRegimen(regimenFiscal);
};

/**
 * Mensaje educativo para el seller según la combinación condition
 * + personType efectivo. Útil para el preview cuando quiere comunicar
 * POR QUÉ su payout cambió (o no).
 *
 * Signatura preferida: { condition, sellerMode, regimenFiscal }.
 * Signatura legacy: { condition, personType } — sigue funcionando.
 */
export const getUsedGoodsNotice = args => {
  const { condition } = args;
  if (condition !== LISTING_CONDITIONS.USED) return null;
  const effectivePersonType = resolveEffectivePersonType(args);

  if (effectivePersonType === PERSON_TYPES.INDIVIDUAL) {
    return {
      kind: 'exempt',
      text:
        'Venta particular de bien usado: por Art. 9 fracc. IV LIVA no causa IVA, ' +
        'y por no haber actividad empresarial no entra en LISR 113-A. ' +
        'Recibes el 100% del precio (menos la comisión de Xololo).',
    };
  }
  if (effectivePersonType === PERSON_TYPES.PHYSICAL_BUSINESS) {
    return {
      kind: 'commercial',
      text:
        'Venta comercial de artículo usado: aunque sea segunda mano, Art. 9 IV ' +
        'excluye expresamente a quienes realizan actividad empresarial. Se cobra ' +
        'IVA 16% y Xololo retiene ISR 113-A.',
    };
  }
  if (effectivePersonType === PERSON_TYPES.MORAL) {
    return {
      kind: 'commercial',
      text:
        'Persona moral enajenando bien usado: se cobra IVA 16%. ISR 113-A no ' +
        'aplica a PM; la empresa declara el ISR por su cuenta.',
    };
  }
  return null;
};
