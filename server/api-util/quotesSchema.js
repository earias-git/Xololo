// XOLOLO 2026-12-07 — Feature "Enviar Presupuesto" PR 1 backbone.
//
// Shape canónico de un presupuesto (quote) y validaciones. Vive en
// R2 como JSON; cada quote persiste por id + alias por token público
// + índice por seller.
//
// Estados:
//   draft    → recién creado por el seller, aún no enviado.
//   sent     → el seller envió por WhatsApp/email/URL (opcional).
//   viewed   → el buyer abrió el link al menos una vez.
//   accepted → el buyer aceptó y arrancó el checkout.
//   expired  → pasó el TTL sin aceptación.
//   revoked  → el seller lo canceló manualmente.

const QUOTE_STATUSES = ['draft', 'sent', 'viewed', 'accepted', 'expired', 'revoked'];

// XOLOLO ADR-007 mirror: la feature SOLO aplica a Starter/Empresarial.
// casual_reseller no puede enviar presupuestos (su flujo es venta
// directa de bienes usados).
const ALLOWED_SELLER_MODES = ['store']; // casual_reseller NO

// TTL permitidos en el dropdown del wizard.
const ALLOWED_TTL_DAYS = [3, 7, 15, 30];

// Métodos de entrega soportados — espejo de xololoShippingMethods.
const ALLOWED_DELIVERY_METHODS = ['pickup', 'localDelivery', 'skydropxCarrier', 'freight'];

// Descuentos: por item o general. Unidad siempre en subunits o pct.
const ALLOWED_DISCOUNT_KINDS = ['percentage', 'fixed_mxn_subunits'];

const isNonEmptyString = v => typeof v === 'string' && v.trim().length > 0;
const isPositiveInt = n => Number.isInteger(n) && n > 0;
const isPositiveNumber = n => typeof n === 'number' && Number.isFinite(n) && n > 0;
const isValidPct = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 99.9;

// ----------------------------------------------------------------------
// Validación del input del seller al crear una quote (POST /api/quotes).
// Devuelve { valid: boolean, errors: [{ field, code }] }.
//
// NO sanea — solo valida y deja que el handler decida si rechazar o
// normalizar. El handler usa buildQuoteShape() para producir el objeto
// persistido.
// ----------------------------------------------------------------------
const validateCreateQuoteInput = input => {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: [{ field: 'root', code: 'invalid_shape' }] };
  }

  // Items
  if (!Array.isArray(input.items) || input.items.length === 0) {
    errors.push({ field: 'items', code: 'required_non_empty' });
  } else {
    input.items.forEach((it, idx) => {
      if (!isNonEmptyString(it.listingId)) {
        errors.push({ field: `items[${idx}].listingId`, code: 'required' });
      }
      if (!isPositiveInt(Number(it.quantity))) {
        errors.push({ field: `items[${idx}].quantity`, code: 'positive_int' });
      }
      if (it.itemDiscount) {
        const d = it.itemDiscount;
        if (!ALLOWED_DISCOUNT_KINDS.includes(d.kind)) {
          errors.push({ field: `items[${idx}].itemDiscount.kind`, code: 'invalid_kind' });
        }
        if (d.kind === 'percentage' && !isValidPct(d.value)) {
          errors.push({ field: `items[${idx}].itemDiscount.value`, code: 'invalid_pct' });
        }
        if (d.kind === 'fixed_mxn_subunits' && !isPositiveInt(d.value)) {
          errors.push({ field: `items[${idx}].itemDiscount.value`, code: 'positive_int' });
        }
      }
    });
  }

  // Descuento general (opcional).
  if (input.generalDiscount) {
    const d = input.generalDiscount;
    if (!ALLOWED_DISCOUNT_KINDS.includes(d.kind)) {
      errors.push({ field: 'generalDiscount.kind', code: 'invalid_kind' });
    }
    if (d.kind === 'percentage' && !isValidPct(d.value)) {
      errors.push({ field: 'generalDiscount.value', code: 'invalid_pct' });
    }
    if (d.kind === 'fixed_mxn_subunits' && !isPositiveInt(d.value)) {
      errors.push({ field: 'generalDiscount.value', code: 'positive_int' });
    }
  }

  // Buyer meta — nombre y al menos uno de {email, phone} obligatorios.
  const bm = input.buyerMeta || {};
  if (!isNonEmptyString(bm.name)) {
    errors.push({ field: 'buyerMeta.name', code: 'required' });
  }
  if (!isNonEmptyString(bm.email) && !isNonEmptyString(bm.phone)) {
    errors.push({ field: 'buyerMeta.contact', code: 'require_email_or_phone' });
  }

  // Delivery.
  const dv = input.delivery || {};
  if (!ALLOWED_DELIVERY_METHODS.includes(dv.method)) {
    errors.push({ field: 'delivery.method', code: 'invalid_method' });
  }
  if (dv.method === 'skydropxCarrier') {
    // Peso + dimensiones confirmados por el seller para el presupuesto.
    if (!isPositiveNumber(Number(dv.weightKg))) {
      errors.push({ field: 'delivery.weightKg', code: 'positive_number' });
    }
    ['lengthCm', 'widthCm', 'heightCm'].forEach(k => {
      if (!isPositiveNumber(Number(dv[k]))) {
        errors.push({ field: `delivery.${k}`, code: 'positive_number' });
      }
    });
  }
  if (dv.method === 'localDelivery' || dv.method === 'freight') {
    // El seller debe poner un precio fijo (puede ser 0 si es cortesía).
    if (dv.priceSubunits == null || !Number.isInteger(Number(dv.priceSubunits))) {
      errors.push({ field: 'delivery.priceSubunits', code: 'integer_required' });
    }
  }

  // TTL.
  if (!ALLOWED_TTL_DAYS.includes(Number(input.ttlDays))) {
    errors.push({ field: 'ttlDays', code: 'invalid_ttl' });
  }

  return { valid: errors.length === 0, errors };
};

// ----------------------------------------------------------------------
// Construye el shape persistido a partir de un input validado.
// - Genera id (uuid-like corto) y token público.
// - Snapshot de los datos legales del seller (razón social, RFC, etc.)
//   para que el presupuesto no cambie si el seller edita su perfil.
// ----------------------------------------------------------------------
const crypto = require('crypto');

const randId = (n = 16) => crypto.randomBytes(n).toString('hex');
// Token corto, URL-safe, SIEMPRE 12 chars alfanuméricos = ~71 bits.
// Colisión despreciable para TTL ≤30 días. Mapeo bytes-aleatorios
// → índice en el alfabeto para garantizar longitud exacta (base64url
// podía quedar <12 después de filtrar `-`/`_`).
const TOKEN_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const randToken = () => {
  const bytes = crypto.randomBytes(12);
  let out = '';
  for (let i = 0; i < 12; i += 1) {
    out += TOKEN_ALPHABET[bytes[i] % TOKEN_ALPHABET.length];
  }
  return out;
};

const nowIso = () => new Date().toISOString();

const buildQuoteShape = ({ sellerId, input, legalSnapshot }) => {
  const createdAt = nowIso();
  const ttlDays = Number(input.ttlDays);
  const expiresAt = new Date(Date.now() + ttlDays * 86400 * 1000).toISOString();
  return {
    id: randId(),
    token: randToken(),
    sellerId,
    items: input.items.map(it => ({
      listingId: String(it.listingId),
      quantity: Number(it.quantity),
      itemDiscount: it.itemDiscount
        ? {
            kind: it.itemDiscount.kind,
            value: Number(it.itemDiscount.value),
          }
        : null,
      // Snapshot opcional del nombre/precio al momento de crear el
      // presupuesto — para que el presupuesto se vea idéntico al buyer
      // aunque el seller edite el listing después. No es fuente de
      // verdad para el cobro (eso siempre viene del listing real al
      // aceptar).
      snapshot: it.snapshot || null,
    })),
    generalDiscount: input.generalDiscount
      ? {
          kind: input.generalDiscount.kind,
          value: Number(input.generalDiscount.value),
        }
      : null,
    buyerMeta: {
      name: String(input.buyerMeta.name || '').trim(),
      email: String(input.buyerMeta.email || '').trim() || null,
      phone: String(input.buyerMeta.phone || '').trim() || null,
      company: String(input.buyerMeta.company || '').trim() || null,
      position: String(input.buyerMeta.position || '').trim() || null,
      razonSocial: String(input.buyerMeta.razonSocial || '').trim() || null,
      rfc: String(input.buyerMeta.rfc || '').trim().toUpperCase() || null,
    },
    delivery: input.delivery,
    notes: String(input.notes || '').trim() || null,
    // XOLOLO 2026-12-08 — campo libre "Condiciones del presupuesto"
    // (términos, tiempo entrega, etc.). La vigencia se renderiza aparte.
    conditions: String(input.conditions || '').trim() || null,
    ttlDays,
    legalSnapshot: legalSnapshot || null,
    createdAt,
    expiresAt,
    status: 'draft',
    viewedAt: null,
    acceptedAt: null,
    acceptedBy: null,
    revokedAt: null,
    txId: null, // se setea cuando acepta y arranca la tx Sharetribe
  };
};

// ----------------------------------------------------------------------
// Chequea si una quote expiró basada en expiresAt. Devuelve un objeto
// con posible status actualizado para re-persistir.
// ----------------------------------------------------------------------
const maybeExpire = quote => {
  if (!quote) return quote;
  if (quote.status === 'accepted' || quote.status === 'revoked') return quote;
  if (new Date(quote.expiresAt).getTime() < Date.now()) {
    return { ...quote, status: 'expired' };
  }
  return quote;
};

module.exports = {
  QUOTE_STATUSES,
  ALLOWED_SELLER_MODES,
  ALLOWED_TTL_DAYS,
  ALLOWED_DELIVERY_METHODS,
  ALLOWED_DISCOUNT_KINDS,
  validateCreateQuoteInput,
  buildQuoteShape,
  maybeExpire,
  randId,
  randToken,
};
