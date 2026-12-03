// XOLOLO Cart.6 + PR 2 cálculo paquetería (2026-12-03):
// helpers para calcular peso + dimensiones de carritos Skydropx.
//
// Modelo histórico (sin itemsPerBox):
//   length = max(length_i)
//   width  = max(width_i)
//   height = sum(height_i * qty_i)
//   weight = sum(weight_i * qty_i)
//
// Ese modelo falla para mayoreo: qty=25 nochebuenas con h=40cm daba
// altura apilada de 1000 cm (irreal). Skydropx rechazaba o sobrecotizaba.
//
// PR 2 (ADR-008 cálculo): el seller puede declarar en el listing:
//   itemsPerBox: 10            // cuántas piezas caben en una caja
//   boxWeightGrams: 500        // peso del cartón vacío
// Cuando el seller lo declara, el motor expande el carrito a N CAJAS
// REALES, no items apilados. Ej. qty=25 + itemsPerBox=10 → 3 cajas
// de dimensiones [l,w,h] del empaque, con peso 10*w_item + 0.5kg por
// las llenas y 5*w_item + 0.5kg para la parcial.
//
// Backwards-compat: si itemsPerBox es null o <= 1 → comportamiento
// clásico (cada unidad apilada individualmente).
//
// Cada item de entrada:
//   { weightGrams, dimensionLengthCm, dimensionWidthCm, dimensionHeightCm,
//     quantity, itemsPerBox?, boxWeightGrams? }

const FALLBACK_WEIGHT_KG = 0.1;
const FALLBACK_DIM_CM = 1;

// XOLOLO 2026-12-03 — PR 3 ADR-008 cálculo: límites duros de
// paquetería MX. Umbrales conservadores bajo los reales de Skydropx
// (~30 kg, ~150 cm en lado largo) para dar margen.
//   - MAX_WEIGHT_KG_PER_BOX: si una caja excede, se subdivide
//     automáticamente en N cajas de las mismas dimensiones pero
//     con peso = peso_total / N.
//   - MAX_LONGEST_SIDE_CM: si un lado excede, NO podemos subdividir
//     físicamente (no vamos a cortar el producto). El motor devuelve
//     error detallado para que el seller corrija la declaración.
const MAX_WEIGHT_KG_PER_BOX = 25;
const MAX_LONGEST_SIDE_CM = 120;

// Valida que un item tenga peso + 3 dimensiones válidas. Devuelve null
// si el item es cotizable, o un string con el motivo si no lo es.
const invalidReason = item => {
  if (!item) return 'item vacío';
  const { weightGrams, dimensionLengthCm, dimensionWidthCm, dimensionHeightCm } = item;
  if (!weightGrams || Number(weightGrams) <= 0) return 'peso faltante';
  if (!dimensionLengthCm || Number(dimensionLengthCm) <= 0) return 'largo faltante';
  if (!dimensionWidthCm || Number(dimensionWidthCm) <= 0) return 'ancho faltante';
  if (!dimensionHeightCm || Number(dimensionHeightCm) <= 0) return 'alto faltante';
  return null;
};

// Expande un item del carrito en array de "cajas reales" según
// itemsPerBox. Cada caja tiene las dimensiones del empaque base
// (l,w,h del seller). El peso de cada caja = n_items_en_caja *
// weight_item + boxWeightGrams.
//
// Casos:
//   itemsPerBox null|0|1       → 1 caja por unidad de qty (clásico).
//   itemsPerBox > 1, qty < ipb → 1 caja parcial (qty items + cartón).
//   itemsPerBox > 1, qty exacto → qty/ipb cajas llenas.
//   itemsPerBox > 1, qty con resto → floor(qty/ipb) llenas + 1 parcial.
//
// Retorna array de boxes: [{length,width,height,weight(kg),listingId,title,itemsInside}]
const expandItemIntoBoxes = item => {
  const bad = invalidReason(item);
  if (bad) {
    const label = item?.title ? `"${item.title}"` : item?.listingId || 'item';
    throw new Error(`expandItemIntoBoxes: ${label} no cotizable (${bad})`);
  }
  const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
  const wItemGrams = Number(item.weightGrams);
  const boxWeightGrams = Math.max(0, Number(item.boxWeightGrams) || 0);
  const itemsPerBox = Math.floor(Number(item.itemsPerBox) || 0);
  const l = Number(item.dimensionLengthCm);
  const w = Number(item.dimensionWidthCm);
  const h = Number(item.dimensionHeightCm);

  const boxes = [];
  const pushBox = itemsInside => {
    const weightGrams = itemsInside * wItemGrams + boxWeightGrams;
    boxes.push({
      length: l,
      width: w,
      height: h,
      weight: weightGrams / 1000,
      listingId: item.listingId,
      title: item.title,
      itemsInside,
    });
  };

  if (itemsPerBox <= 1) {
    // Clásico: cada unidad en su propia "caja" nocional (el stacking
    // posterior las apila como antes).
    for (let i = 0; i < qty; i += 1) pushBox(1);
  } else {
    const full = Math.floor(qty / itemsPerBox);
    const remainder = qty - full * itemsPerBox;
    for (let i = 0; i < full; i += 1) pushBox(itemsPerBox);
    if (remainder > 0) pushBox(remainder);
  }
  return boxes;
};

// Expande TODOS los items del carrito en el array completo de cajas
// reales. Útil para /shipments (createShipment acepta parcels[]).
// Al final aplica enforceCarrierLimits para que ninguna caja exceda
// los umbrales duros de paquetería MX.
const expandCartIntoBoxes = items => {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('expandCartIntoBoxes: items array vacío');
  }
  const out = [];
  for (const item of items) {
    const boxes = expandItemIntoBoxes(item);
    for (const b of boxes) out.push(b);
  }
  return enforceCarrierLimits(out);
};

// XOLOLO 2026-12-03 — PR 3 ADR-008: red de seguridad post-expansión.
// Si una caja excede MAX_WEIGHT_KG_PER_BOX, la subdivide en N cajas
// de mismas dimensiones con peso = peso_total / N. Si algún lado
// excede MAX_LONGEST_SIDE_CM, lanza porque no podemos partir el
// producto físicamente (el seller debe corregir la declaración).
//
// @param {Array} boxes - [{length,width,height,weight,listingId,title,itemsInside}]
// @returns {Array} - boxes dentro de límites
const enforceCarrierLimits = boxes => {
  const out = [];
  for (const b of boxes) {
    // 1) Validación dimensional: no partible.
    const longest = Math.max(b.length, b.width, b.height);
    if (longest > MAX_LONGEST_SIDE_CM) {
      const label = b.title ? `"${b.title}"` : b.listingId || 'item';
      throw new Error(
        `enforceCarrierLimits: ${label} tiene un lado de ${longest}cm (máx ${MAX_LONGEST_SIDE_CM}cm). ` +
          `Revisa las medidas del producto o usa Carga especializada en vez de Paquetería.`
      );
    }
    // 2) Peso: subdivide si excede.
    if (b.weight > MAX_WEIGHT_KG_PER_BOX) {
      const splits = Math.ceil(b.weight / MAX_WEIGHT_KG_PER_BOX);
      const weightPerSplit = Math.round((b.weight / splits) * 1000) / 1000;
      // Items distribuidos equitativamente para el log/traza. No afecta
      // el peso (Skydropx cobra por kg, no por unit count del label).
      const itemsPerSplit = b.itemsInside
        ? Math.ceil(b.itemsInside / splits)
        : null;
      for (let i = 0; i < splits; i += 1) {
        out.push({
          length: b.length,
          width: b.width,
          height: b.height,
          weight: weightPerSplit,
          listingId: b.listingId,
          title: b.title,
          itemsInside: itemsPerSplit,
          splitFromOverweight: true,
        });
      }
    } else {
      out.push(b);
    }
  }
  return out;
};

// Agrega N items → parcel único { length, width, height, weight (kg) }.
// Modelo LEGACY (no considera itemsPerBox). Se mantiene por compat con
// tests y call sites antiguos. Lanza Error si algún item no es cotizable.
const aggregateParcel = items => {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('aggregateParcel: items array vacío');
  }

  let maxLen = 0;
  let maxWid = 0;
  let sumHei = 0;
  let sumWeightGrams = 0;

  for (const item of items) {
    const bad = invalidReason(item);
    if (bad) {
      const label = item?.title ? `"${item.title}"` : item?.listingId || 'item';
      throw new Error(`aggregateParcel: ${label} no cotizable (${bad})`);
    }
    const qty = Number(item.quantity) || 1;
    maxLen = Math.max(maxLen, Number(item.dimensionLengthCm));
    maxWid = Math.max(maxWid, Number(item.dimensionWidthCm));
    sumHei += Number(item.dimensionHeightCm) * qty;
    sumWeightGrams += Number(item.weightGrams) * qty;
  }

  return {
    length: Math.max(maxLen, FALLBACK_DIM_CM),
    width: Math.max(maxWid, FALLBACK_DIM_CM),
    height: Math.max(sumHei, FALLBACK_DIM_CM),
    weight: Math.max(sumWeightGrams / 1000, FALLBACK_WEIGHT_KG),
  };
};

// XOLOLO PR 4 hotfix 2026-12-03 — Skydropx /quotations acepta
// parcel SINGULAR. El stacking vertical del PR 2 generaba bultos
// virtuales irreales (ej. 6 cajas apiladas = 300cm de alto) que
// Skydropx interpretaba como carga LTL y devolvía solo flete
// especializado ($4K+).
//
// Nueva estrategia: enviar UNA caja REPRESENTATIVA (dims = max
// de las cajas, weight = promedio) + devolver boxCount para que
// el endpoint multiplique el rate.total × boxCount antes de firmar
// HMAC. Skydropx cotiza una caja real → paquetería normal → rate
// realista. La guía al final pasa el array real a /shipments.
//
// Edge case: todas las cajas iguales (caso típico) → avg = exacto.
// Carrito mixto → avg ponderado, aproximación razonable.
const aggregateParcelForQuotation = items => {
  const boxes = expandCartIntoBoxes(items);
  const boxCount = boxes.length;
  let maxLen = 0;
  let maxWid = 0;
  let maxHei = 0;
  let totalWeightKg = 0;
  for (const b of boxes) {
    maxLen = Math.max(maxLen, b.length);
    maxWid = Math.max(maxWid, b.width);
    maxHei = Math.max(maxHei, b.height);
    totalWeightKg += b.weight;
  }
  const avgWeight = boxCount > 0 ? totalWeightKg / boxCount : totalWeightKg;
  return {
    length: Math.max(maxLen, FALLBACK_DIM_CM),
    width: Math.max(maxWid, FALLBACK_DIM_CM),
    height: Math.max(maxHei, FALLBACK_DIM_CM),
    weight: Math.max(avgWeight, FALLBACK_WEIGHT_KG),
    boxCount,
  };
};

// Extrae los campos de shipping de un publicData de listing en el shape
// que el motor espera. Devuelve null si el listing no es cotizable
// (falta peso o dimensiones).
const parcelDataFromListing = (listing, quantity = 1) => {
  const pd = listing?.attributes?.publicData || {};
  // XOLOLO Envíos v2: prefiere las medidas del método
  // xololoShippingMethods.skydropxCarrier cuando existen (fuente de
  // verdad nueva). Cae al legacy (pd.weightGrams / dimensionXCm) para
  // listings sin migrar.
  const v2 = pd.xololoShippingMethods?.skydropxCarrier || {};
  return {
    listingId: listing?.id?.uuid,
    title: listing?.attributes?.title,
    weightGrams: v2.weightGrams ?? pd.weightGrams,
    dimensionLengthCm: v2.dimensionLengthCm ?? pd.dimensionLengthCm,
    dimensionWidthCm: v2.dimensionWidthCm ?? pd.dimensionWidthCm,
    dimensionHeightCm: v2.dimensionHeightCm ?? pd.dimensionHeightCm,
    itemsPerBox: v2.itemsPerBox ?? null,
    boxWeightGrams: v2.boxWeightGrams ?? 0,
    quantity,
  };
};

module.exports = {
  aggregateParcel,
  aggregateParcelForQuotation,
  expandItemIntoBoxes,
  expandCartIntoBoxes,
  enforceCarrierLimits,
  parcelDataFromListing,
  // Expuestos para tests y para la UI de advertencia al seller.
  MAX_WEIGHT_KG_PER_BOX,
  MAX_LONGEST_SIDE_CM,
};
