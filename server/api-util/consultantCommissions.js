// XOLOLO ADR-013 PR B — Motor PURO de cálculo de comisiones al consultor.
//
// Sin side-effects: recibe el contexto completo (consultor CX, CXL,
// split, monto cobrado) y devuelve las líneas de comisión que Xololo
// debe pagar en el ciclo quincenal (PR D).
//
// Reglas canónicas LOCKED por ADR-013:
//   1. Suscripción: 20% sobre el bruto cobrado al seller (con IVA).
//   2. Onboarding: pago fijo $499 MXN único (overridable por env en PR D).
//   3. CXL (líder) = +5% sobre el bruto; se paga ADICIONAL al 20% del CX.
//   4. Split consultor↔consultor aplica SOLO a suscripción, no a
//      onboarding (el onboarding se splittea por una regla distinta,
//      cuando el que hizo la asesoría es distinto al CX del seller).
//   5. CXL NO recibe parte del onboarding — es solo recurring.
//
// Interpretación del 20% (decisión #1 earias 2026-12-17):
//   "El 20% es sobre el total incluyendo IVA, mismo que se paga
//    desglosado en la factura o se quita si el pago no desglosa IVA."
//
// Es decir: `grossCommission = 20% × grossSale` es el MONTO NOMINAL a
// pagar al consultor. El desglose IVA/base y las retenciones dependen
// del `modoPago` del consultor (ver RETENTION_TABLE).
//
// Precisión: todo en centavos (subunits) con Math.round al final.
// Suma de splits se garantiza con "remainder a la última entry" para
// que el total pagado sea exactamente `pool`.

// ---------------------------------------------------------------------
// Tasas y constantes LOCKED (modificar requiere ADR-013 + fiscalista)
// ---------------------------------------------------------------------

const SUBSCRIPTION_RATE = 0.20;
const CXL_OVERRIDE_RATE = 0.05;
const DEFAULT_ONBOARDING_AMOUNT_SUBUNITS = 49900; // $499.00 MXN
const IVA_RATE = 0.16;

const SALE_TYPES = {
  SUBSCRIPTION: 'subscription',
  ONBOARDING: 'onboarding',
};

const CONCEPTS = {
  SUBSCRIPTION: 'subscription',
  ONBOARDING: 'onboarding',
  CXL_OVERRIDE: 'cxl_override',
};

// Tabla de tratamiento fiscal por modo de pago al consultor.
//
// factura:    RESICO o 612 que emite CFDI de Ingreso con IVA 16%.
//             Xololo NO retiene (RESICO 626 exento de retención del 10%;
//             612 con RESICO declarado también). Xololo autofactura
//             por Gigstack al pagar.
//
// honorarios: PF Servicios Profesionales. Xololo PM retiene 10% ISR
//             (Art. 106 LISR) + 2/3 del IVA trasladado (Art. 1-A LIVA
//             fracc II-a).
//
// asimilado:  CFDI nómina asimilable. ISR según Art. 96 LISR (tabla
//             mensual compleja) — PR B deja ISR=0 con flag refineLater;
//             se refina en PR D con la tabla vigente.
//
// comision:   Comisión mercantil a PF — equivalente a honorarios.
const RETENTION_TABLE = {
  factura: {
    isrRate: 0,
    ivaRetentionFraction: 0,
    hasIvaCharged: true,
    autoInvoiceVia: 'gigstack',
    refineLater: false,
  },
  honorarios: {
    isrRate: 0.10,
    ivaRetentionFraction: 2 / 3,
    hasIvaCharged: true,
    autoInvoiceVia: null,
    refineLater: false,
  },
  asimilado: {
    isrRate: 0, // TODO PR D: tabla Art. 96 LISR mensual
    ivaRetentionFraction: 0,
    hasIvaCharged: false,
    autoInvoiceVia: null,
    refineLater: true,
  },
  comision: {
    isrRate: 0.10,
    ivaRetentionFraction: 2 / 3,
    hasIvaCharged: true,
    autoInvoiceVia: null,
    refineLater: false,
  },
};

const round = n => Math.round(n);

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------

/**
 * Valida que una lista de splits sume 100 (± tolerancia 0.01) y
 * cada userId esté presente. Lanza si no cumple.
 */
const validateSplit = (split, { context = 'split' } = {}) => {
  if (!Array.isArray(split) || split.length === 0) return;
  let sum = 0;
  for (const s of split) {
    if (!s?.consultant?.userId) {
      throw new Error(`${context}: beneficiario sin userId`);
    }
    if (typeof s.pct !== 'number' || s.pct < 0 || s.pct > 100) {
      throw new Error(`${context}: pct fuera de rango ${s.pct}`);
    }
    sum += s.pct;
  }
  if (Math.abs(sum - 100) > 0.01) {
    throw new Error(`${context}: pct suma ${sum}, debe ser 100`);
  }
};

/**
 * Distribuye un monto base (en subunits) entre splits por pct, con la
 * última entry absorbiendo el remainder para que la suma sea exacta.
 */
const distributePool = (poolSubunits, splits) => {
  const out = [];
  let distributed = 0;
  splits.forEach((s, idx) => {
    const isLast = idx === splits.length - 1;
    const share = isLast
      ? poolSubunits - distributed
      : round((poolSubunits * s.pct) / 100);
    distributed += share;
    out.push({ consultant: s.consultant, pct: s.pct, shareSubunits: share });
  });
  return out;
};

/**
 * Construye una entry de comisión aplicando el tratamiento fiscal del
 * modo de pago del beneficiario.
 */
const buildEntry = ({ consultant, concept, grossSubunits, basis }) => {
  const modoPago = consultant.modoPago || 'factura';
  const r = RETENTION_TABLE[modoPago];
  if (!r) throw new Error(`modoPago desconocido: ${modoPago}`);

  let baseSubunits;
  let ivaChargedSubunits;
  if (r.hasIvaCharged) {
    baseSubunits = round(grossSubunits / (1 + IVA_RATE));
    ivaChargedSubunits = grossSubunits - baseSubunits;
  } else {
    baseSubunits = grossSubunits;
    ivaChargedSubunits = 0;
  }

  const retentionIsrSubunits = round(baseSubunits * r.isrRate);
  const retentionIvaSubunits = round(ivaChargedSubunits * r.ivaRetentionFraction);
  const netPayableSubunits =
    grossSubunits - retentionIsrSubunits - retentionIvaSubunits;

  return {
    consultantUserId: consultant.userId,
    consultantRole: consultant.role || 'CX',
    concept,
    basis,
    modoPago,
    autoInvoiceVia: r.autoInvoiceVia,
    tipoPersona: consultant.tipoPersona || null,

    // Importes (subunits = centavos MXN)
    grossCommissionSubunits: grossSubunits,
    baseSubunits,
    ivaChargedSubunits,
    retentionIsrSubunits,
    retentionIvaSubunits,
    netPayableSubunits,

    refineLater: r.refineLater === true,
  };
};

// ---------------------------------------------------------------------
// API principal
// ---------------------------------------------------------------------

/**
 * Calcula las líneas de comisión para un cobro.
 *
 * @param {Object} params
 * @param {'subscription'|'onboarding'} params.saleType - Tipo de venta.
 * @param {number} params.grossSaleSubunits - Monto bruto cobrado al seller
 *   (subscription: cobro Stripe con IVA). Para onboarding se ignora
 *   (se usa `onboardingAmountSubunits`).
 * @param {Object} params.cx - { userId, modoPago, tipoPersona, role }
 *   Consultor del seller.
 * @param {Object} [params.cxl] - Consultor Xololo Líder, si el CX
 *   pertenece a su cadena. Mismo shape que cx. Solo aplica a
 *   suscripción (ADR-013 §4).
 * @param {Array}  [params.subscriptionSplit] - Override OPS: lista
 *   [{consultant, pct}] que suma 100. Solo válido para suscripción.
 * @param {Array}  [params.onboardingSplit] - Lista [{consultant, pct}]
 *   para repartir onboarding cuando la asesoría la hizo alguien
 *   distinto al CX del seller.
 * @param {number} [params.onboardingAmountSubunits=49900] - Monto fijo
 *   del onboarding en centavos MXN.
 *
 * @returns {{entries: Array, totals: Object}}
 */
const computeCommissionsForSale = ({
  saleType,
  grossSaleSubunits,
  cx,
  cxl,
  subscriptionSplit,
  onboardingSplit,
  onboardingAmountSubunits = DEFAULT_ONBOARDING_AMOUNT_SUBUNITS,
}) => {
  if (!cx?.userId) throw new Error('cx.userId requerido');
  if (!SALE_TYPES[String(saleType || '').toUpperCase()] && !Object.values(SALE_TYPES).includes(saleType)) {
    throw new Error(`saleType inválido: ${saleType}`);
  }

  const entries = [];

  if (saleType === SALE_TYPES.SUBSCRIPTION) {
    const gross = Number(grossSaleSubunits);
    if (!Number.isFinite(gross) || gross <= 0) {
      throw new Error('grossSaleSubunits requerido para subscription');
    }

    // 1. Pool 20% distribuido entre CX (o split OPS).
    const pool = round(gross * SUBSCRIPTION_RATE);
    const splits =
      Array.isArray(subscriptionSplit) && subscriptionSplit.length
        ? subscriptionSplit
        : [{ consultant: cx, pct: 100 }];
    validateSplit(splits, { context: 'subscriptionSplit' });
    const shares = distributePool(pool, splits);
    shares.forEach(s => {
      entries.push(
        buildEntry({
          consultant: s.consultant,
          concept: CONCEPTS.SUBSCRIPTION,
          grossSubunits: s.shareSubunits,
          basis: splits.length > 1 ? 'cx_split' : 'cx_full',
        })
      );
    });

    // 2. CXL override 5% — pago INDEPENDIENTE del split del CX.
    if (cxl?.userId) {
      const cxlGross = round(gross * CXL_OVERRIDE_RATE);
      entries.push(
        buildEntry({
          consultant: cxl,
          concept: CONCEPTS.CXL_OVERRIDE,
          grossSubunits: cxlGross,
          basis: 'cxl_leader',
        })
      );
    }
  } else if (saleType === SALE_TYPES.ONBOARDING) {
    // Monto fijo $499 (overridable por caller).
    const pool = Number(onboardingAmountSubunits);
    if (!Number.isFinite(pool) || pool <= 0) {
      throw new Error('onboardingAmountSubunits inválido');
    }

    const splits =
      Array.isArray(onboardingSplit) && onboardingSplit.length
        ? onboardingSplit
        : [{ consultant: cx, pct: 100 }];
    validateSplit(splits, { context: 'onboardingSplit' });
    const shares = distributePool(pool, splits);
    shares.forEach(s => {
      entries.push(
        buildEntry({
          consultant: s.consultant,
          concept: CONCEPTS.ONBOARDING,
          grossSubunits: s.shareSubunits,
          basis: splits.length > 1 ? 'onboarding_split' : 'onboarding_full',
        })
      );
    });

    // CXL NO recibe parte del onboarding (ADR-013 §5).
  }

  // Totales agregados (útil para OPS y para el ledger).
  const sumField = field => entries.reduce((acc, e) => acc + (e[field] || 0), 0);
  const totals = {
    entriesCount: entries.length,
    grossCommissionSubunits: sumField('grossCommissionSubunits'),
    ivaChargedSubunits: sumField('ivaChargedSubunits'),
    retentionIsrSubunits: sumField('retentionIsrSubunits'),
    retentionIvaSubunits: sumField('retentionIvaSubunits'),
    netPayableSubunits: sumField('netPayableSubunits'),
    // Costo total para Xololo (lo que sale de caja). Si hay autofactura
    // el IVA no es gasto (es acreditable); PR D decide mostrar costo
    // financiero vs costo contable.
    cashOutSubunits: sumField('netPayableSubunits'),
  };

  return { entries, totals };
};

module.exports = {
  // API principal
  computeCommissionsForSale,

  // Constantes y tablas (expuestas para tests y para PR D)
  SUBSCRIPTION_RATE,
  CXL_OVERRIDE_RATE,
  DEFAULT_ONBOARDING_AMOUNT_SUBUNITS,
  IVA_RATE,
  SALE_TYPES,
  CONCEPTS,
  RETENTION_TABLE,

  // Helpers (exportados por si PR D los quiere reusar)
  validateSplit,
  distributePool,
  buildEntry,
};
