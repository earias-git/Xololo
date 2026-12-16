// XOLOLO 2026-12-16 — Retenciones IVA/ISR plataformas digitales MX 2027.
//
// Motor PURO (sin IO, sin DB, sin SDK): recibe el shape canónico del
// seller + listing + orden y devuelve el breakdown completo de
// retenciones + neto a transferir al seller + totales listos para
// CFDI de retenciones + CFDI de ingreso que emite el seller al buyer.
//
// Alcance 2027 (ver reports/Retenciones IVA Xololo marketplace.md):
//   LIVA Art. 18-J + LISR Art. 113-A/B/C + LIF 2027 Art. 25 fracc VI/IX.
//   Decreto DOF 13-nov-2026 vigente desde 1-ene-2027.
//
// LOCKED (requiere ADR + opinión fiscalista antes de tocar):
//   - Tasas en RETENTION_RATES. 2.5% ISR y 50% IVA para PF con RFC
//     vienen del LIF 2027 Art. 25 fracc VI inciso a). 20%/100% sin RFC
//     vienen de LISR 113-C-IV y LIF 2027 Art. 25 fracc IX inciso a).
//   - FEATURE_FLAGS.withholdIvaFromPM arranca FALSE. Activar solo tras
//     confirmación fiscalista del LIF 2027 IX-a para PM nacional
//     (discrepancia documentada en el reporte, sección 9).
//   - casual_reseller NO retiene nada (Art. 9 fracc IV LIVA + fuera
//     113-A LISR). Umbral de habitualidad pendiente de ADR separado.
//   - Base IVA para retener = IVA trasladado al buyer (NO la comisión
//     Xololo). Base ISR = ingreso efectivamente percibido SIN IVA.
//   - Comisión Xololo causa IVA 16% normal, se factura aparte al
//     seller, no entra a la retención.
//   - Toda cantidad monetaria en SUB-UNIDADES (centavos) como ints.
//     Redondeo al centavo con Math.round después de la última
//     multiplicación. El SAT acepta este redondeo en CFDI 4.0.

import Decimal from 'decimal.js';

// =====================================================================
// Constantes públicas
// =====================================================================

export const SELLER_TYPES = {
  CASUAL_RESELLER: 'casual_reseller',
  STORE_PF: 'store_pf',
  STORE_PM: 'store_pm',
  FOREIGN_NO_EP: 'foreign_no_ep', // residente extranjero sin EP en MX
  FOREIGN_BANK: 'foreign_bank', // seller con cuenta en el extranjero
};

// Tasas IVA que puede causar un producto en MX (2027).
// 16% general, 8% franja fronteriza norte/sur (decreto vigente),
// 0% alimentos/medicinas (traslado con derecho a acreditamiento),
// EXEMPT productos del Art. 9 LIVA (libros, usados por no empresa, etc).
export const IVA_RATES = {
  GENERAL: 0.16,
  FRONTIER: 0.08,
  ZERO: 0.0,
  EXEMPT: 'exempt', // sentinela: distinto de 0% (sin traslado)
};

// XOLOLO 2026-12-16: tabla canónica 2027 — toda mutación requiere ADR.
// isrRate y ivaRetentionPct son los dos únicos ejes del motor.
// isrRate se aplica al ingreso sin IVA; ivaRetentionPct al IVA
// trasladado por el seller al buyer.
export const RETENTION_RATES = {
  // Casual — exento total por Art. 9-IV LIVA + fuera 113-A LISR.
  [SELLER_TYPES.CASUAL_RESELLER]: {
    isrRate: 0,
    ivaRetentionPct: 0,
    rationale: 'LIVA 9-IV + fuera 113-A LISR (no actividad empresarial)',
  },
  // Store PF con RFC — regla base plataformas.
  STORE_PF_WITH_RFC: {
    isrRate: 0.025, // LIF 2027 Art. 25-VI-a sustituye el 1% de LISR 113-A-III
    ivaRetentionPct: 0.5, // LIVA 18-J-II-a
    rationale: 'LISR 113-A-III + LIF 2027 Art. 25-VI-a / LIVA 18-J-II-a',
  },
  // Store PF sin RFC — tasa punitiva.
  STORE_PF_WITHOUT_RFC: {
    isrRate: 0.2, // LISR 113-C-IV 2do párrafo
    ivaRetentionPct: 1.0, // LIVA 18-J-II-a 2do supuesto
    rationale: 'LISR 113-C-IV + LIVA 18-J-II-a (sin RFC)',
  },
  // Store PM con RFC — ISR confirmado, IVA detrás de feature flag
  // (discrepancia 2026/2027 documentada en el reporte).
  STORE_PM_WITH_RFC: {
    isrRate: 0.025, // LIF 2027 Art. 25-VI-a extendido a PM
    ivaRetentionPct: 0.5, // LIF 2027 Art. 25-IX-a — activar solo tras confirm
    rationale: 'LIF 2027 Art. 25-VI-a (ISR) + Art. 25-IX-a (IVA, confirmar)',
  },
  // Store PM sin RFC.
  STORE_PM_WITHOUT_RFC: {
    isrRate: 0.2, // LIF 2027 Art. 25-VI 3er párrafo
    ivaRetentionPct: 1.0, // LIF 2027 Art. 25-IX-a sin RFC
    rationale: 'LIF 2027 Art. 25-VI/IX (PM sin RFC)',
  },
  // Residente extranjero sin EP — siempre 100% IVA.
  [SELLER_TYPES.FOREIGN_NO_EP]: {
    isrRate: 0,
    ivaRetentionPct: 1.0,
    rationale: 'LIF 2027 Art. 25-IX-b',
  },
  // Cuenta bancaria en el extranjero — 100% IVA.
  [SELLER_TYPES.FOREIGN_BANK]: {
    isrRate: 0,
    ivaRetentionPct: 1.0,
    rationale: 'LIF 2027 Art. 25-IX-c',
  },
};

// Feature flags LOCKED. PM-IVA arranca OFF hasta que fiscalista confirme
// el alcance exacto del LIF 2027 IX-a para PM nacional (una nota LIVA
// lo cita literal, otras dos notas lo cuestionan — ver reporte §9).
export const FEATURE_FLAGS_DEFAULTS = {
  withholdIvaFromPM: false, // DEFAULT OFF — cambiar solo por ADR separado
};

export const VALIDATION_ERRORS = {
  INVALID_SELLER_TYPE: 'invalid_seller_type',
  PRICE_NOT_POSITIVE: 'price_not_positive',
  INVALID_IVA_RATE: 'invalid_iva_rate',
  RFC_FORMAT: 'rfc_format',
  INCONSISTENT_IVA_FOR_EXEMPT_LISTING: 'inconsistent_iva_for_exempt_listing',
};

// =====================================================================
// Helpers internos
// =====================================================================

// Redondeo SAT: al centavo más cercano. Se hace sobre el resultado
// final de cada cantidad, NO en pasos intermedios (Decimal preserva
// precisión hasta que llamamos a toCents).
const toCents = decimal => Math.round(decimal.toNumber());

const dec = n => new Decimal(n);

// RFC MX: 12 (PM) o 13 (PF) chars. Formato laxo — valida estructura,
// no es chequeo contra padrón SAT (eso requiere consulta externa).
const RFC_REGEX_PF = /^[A-Z&Ñ]{4}\d{6}[A-Z0-9]{3}$/;
const RFC_REGEX_PM = /^[A-Z&Ñ]{3}\d{6}[A-Z0-9]{3}$/;

export const isValidRFC = (rfc, sellerType) => {
  if (!rfc || typeof rfc !== 'string') return false;
  const trimmed = rfc.trim().toUpperCase();
  if (sellerType === SELLER_TYPES.STORE_PM) return RFC_REGEX_PM.test(trimmed);
  if (sellerType === SELLER_TYPES.STORE_PF) return RFC_REGEX_PF.test(trimmed);
  return false;
};

// Resuelve la entrada de RETENTION_RATES a aplicar según el shape
// completo del seller. Centraliza la regla que cruza tipo_persona +
// hasRfc en una sola tabla sin ifs esparcidos.
export const resolveRateKey = sellerProfile => {
  const { type, hasValidRfc } = sellerProfile;
  if (type === SELLER_TYPES.CASUAL_RESELLER) return SELLER_TYPES.CASUAL_RESELLER;
  if (type === SELLER_TYPES.FOREIGN_NO_EP) return SELLER_TYPES.FOREIGN_NO_EP;
  if (type === SELLER_TYPES.FOREIGN_BANK) return SELLER_TYPES.FOREIGN_BANK;
  if (type === SELLER_TYPES.STORE_PF) {
    return hasValidRfc ? 'STORE_PF_WITH_RFC' : 'STORE_PF_WITHOUT_RFC';
  }
  if (type === SELLER_TYPES.STORE_PM) {
    return hasValidRfc ? 'STORE_PM_WITH_RFC' : 'STORE_PM_WITHOUT_RFC';
  }
  throw new Error(VALIDATION_ERRORS.INVALID_SELLER_TYPE);
};

// =====================================================================
// Validación
// =====================================================================

const validate = input => {
  const errors = [];
  const { listingPriceSubUnits, listingIvaRate, sellerProfile } = input;

  if (!Number.isInteger(listingPriceSubUnits) || listingPriceSubUnits <= 0) {
    errors.push(VALIDATION_ERRORS.PRICE_NOT_POSITIVE);
  }

  const validIvaRates = [IVA_RATES.GENERAL, IVA_RATES.FRONTIER, IVA_RATES.ZERO, IVA_RATES.EXEMPT];
  if (!validIvaRates.includes(listingIvaRate)) {
    errors.push(VALIDATION_ERRORS.INVALID_IVA_RATE);
  }

  // casual_reseller SIEMPRE está en exento (es un bien usado por no empresa).
  // Si viene con otra tasa, es un bug de captura en el perfil del seller.
  if (
    sellerProfile?.type === SELLER_TYPES.CASUAL_RESELLER &&
    listingIvaRate !== IVA_RATES.EXEMPT
  ) {
    errors.push(VALIDATION_ERRORS.INCONSISTENT_IVA_FOR_EXEMPT_LISTING);
  }

  if (!sellerProfile || !Object.values(SELLER_TYPES).includes(sellerProfile.type)) {
    errors.push(VALIDATION_ERRORS.INVALID_SELLER_TYPE);
  }

  // Formato RFC si se dice que es válido.
  if (
    sellerProfile?.hasValidRfc &&
    sellerProfile.rfc &&
    (sellerProfile.type === SELLER_TYPES.STORE_PF ||
      sellerProfile.type === SELLER_TYPES.STORE_PM) &&
    !isValidRFC(sellerProfile.rfc, sellerProfile.type)
  ) {
    errors.push(VALIDATION_ERRORS.RFC_FORMAT);
  }

  return errors;
};

// =====================================================================
// API pública
// =====================================================================

/**
 * Calcula el breakdown canónico de retenciones para una orden.
 *
 * @param {Object} input
 * @param {number} input.listingPriceSubUnits  Precio del listing (sin
 *   IVA) en centavos. Fuente de verdad del seller.
 * @param {number|string} input.listingIvaRate  Tasa IVA del producto:
 *   IVA_RATES.GENERAL (0.16) | FRONTIER (0.08) | ZERO (0) | EXEMPT.
 *   Para productos del Art. 9 LIVA o casual_reseller → EXEMPT.
 * @param {Object} input.sellerProfile
 * @param {string} input.sellerProfile.type  uno de SELLER_TYPES.
 * @param {boolean} input.sellerProfile.hasValidRfc
 * @param {string} [input.sellerProfile.rfc]  opcional, para validar formato.
 * @param {number} [input.xololoCommissionSubUnits=0]  Comisión que
 *   Xololo cobra al seller (centavos). Causa IVA 16% aparte; NO afecta
 *   la base de retención — se incluye en el breakdown solo para armar
 *   el neto final a transferir vía Stripe.
 * @param {Object} [input.featureFlags]  override de FEATURE_FLAGS_DEFAULTS.
 *
 * @returns {Object}  breakdown canónico (ver shape abajo).
 */
export const calculateOrderWithholdings = input => {
  const errors = validate(input);
  if (errors.length > 0) {
    return { valid: false, errors, breakdown: null };
  }

  const {
    listingPriceSubUnits,
    listingIvaRate,
    sellerProfile,
    xololoCommissionSubUnits = 0,
    featureFlags = {},
  } = input;

  const flags = { ...FEATURE_FLAGS_DEFAULTS, ...featureFlags };

  const rateKey = resolveRateKey(sellerProfile);
  const rateEntry = RETENTION_RATES[rateKey];

  // --- IVA del producto trasladado al buyer ---
  // EXEMPT → no hay traslado. ZERO → hay traslado al 0% (acreditable).
  // Ambos dan base de IVA = 0 para la retención.
  const ivaRateNumeric = listingIvaRate === IVA_RATES.EXEMPT ? 0 : listingIvaRate;
  const ivaChargedDec = dec(listingPriceSubUnits).times(ivaRateNumeric);
  const ivaChargedToBuyerSubUnits = toCents(ivaChargedDec);

  // Precio total que paga el buyer por el listing (antes de envío).
  const buyerPaysListingSubUnits = listingPriceSubUnits + ivaChargedToBuyerSubUnits;

  // --- Retención IVA ---
  // Base = IVA trasladado. Si EXEMPT/ZERO → 0.
  // Gate: PM-IVA detrás de feature flag mientras fiscalista confirma.
  let ivaRetentionPct = rateEntry.ivaRetentionPct;
  const isPmRate = rateKey === 'STORE_PM_WITH_RFC' || rateKey === 'STORE_PM_WITHOUT_RFC';
  if (isPmRate && !flags.withholdIvaFromPM) {
    ivaRetentionPct = 0;
  }
  const ivaRetainedDec = dec(ivaChargedToBuyerSubUnits).times(ivaRetentionPct);
  const ivaRetainedSubUnits = toCents(ivaRetainedDec);

  // --- Retención ISR ---
  // Base = ingreso efectivamente percibido SIN IVA (LISR 113-A párr. 1).
  const isrRetainedDec = dec(listingPriceSubUnits).times(rateEntry.isrRate);
  const isrRetainedSubUnits = toCents(isrRetainedDec);

  // --- Comisión Xololo (informativa; NO afecta retenciones) ---
  // IVA 16% sobre la comisión, siempre general (comisión es un servicio
  // digital del Art. 18-B LIVA; frontera no aplica a Xololo PM centro).
  const xololoCommissionIvaDec = dec(xololoCommissionSubUnits).times(IVA_RATES.GENERAL);
  const xololoCommissionIvaSubUnits = toCents(xololoCommissionIvaDec);
  const xololoCommissionTotalSubUnits = xololoCommissionSubUnits + xololoCommissionIvaSubUnits;

  // --- Neto a transferir al seller vía Stripe transfer ---
  // Lo que cobró el buyer por el listing MENOS retenciones MENOS
  // comisión + IVA Xololo. Esto es lo que Stripe transfer debe mover
  // al connected account del seller.
  const sellerNetSubUnits =
    buyerPaysListingSubUnits -
    ivaRetainedSubUnits -
    isrRetainedSubUnits -
    xololoCommissionTotalSubUnits;

  return {
    valid: true,
    errors: [],
    breakdown: {
      // Inputs reflejados para auditoría del ledger.
      listingPriceSubUnits,
      listingIvaRate,
      sellerType: sellerProfile.type,
      hasValidRfc: !!sellerProfile.hasValidRfc,
      rateKey,
      rateRationale: rateEntry.rationale,
      flagsApplied: flags,

      // Lado buyer.
      ivaChargedToBuyerSubUnits,
      buyerPaysListingSubUnits,

      // Retenciones.
      ivaRetentionPct, // efectiva (0 si flag off para PM)
      ivaRetainedSubUnits,
      isrRetentionPct: rateEntry.isrRate,
      isrRetainedSubUnits,

      // Comisión Xololo.
      xololoCommissionSubUnits,
      xololoCommissionIvaSubUnits,
      xololoCommissionTotalSubUnits,

      // Neto al seller.
      sellerNetSubUnits,

      // Totales para CFDI de retenciones (resumen mensual agrega estos).
      totalRetainedSubUnits: ivaRetainedSubUnits + isrRetainedSubUnits,
    },
  };
};

/**
 * Agrega retenciones del mes por seller — insumo del CFDI mensual de
 * retenciones + de la declaración informativa Art. 18-J-III LIVA.
 *
 * @param {Array<Object>} breakdowns  resultados de calculateOrderWithholdings
 *   del mismo seller en el período.
 * @returns {Object}  totales agregados o null si array vacío.
 */
export const aggregateForMonthlyCFDI = breakdowns => {
  if (!Array.isArray(breakdowns) || breakdowns.length === 0) return null;
  const sum = key => breakdowns.reduce((acc, b) => acc + (b[key] || 0), 0);
  return {
    orders: breakdowns.length,
    totalGrossIncomeSubUnits: sum('listingPriceSubUnits'),
    totalIvaChargedSubUnits: sum('ivaChargedToBuyerSubUnits'),
    totalIvaRetainedSubUnits: sum('ivaRetainedSubUnits'),
    totalIsrRetainedSubUnits: sum('isrRetainedSubUnits'),
    totalXololoCommissionSubUnits: sum('xololoCommissionSubUnits'),
    totalRetainedSubUnits: sum('totalRetainedSubUnits'),
  };
};
