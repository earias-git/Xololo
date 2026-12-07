// XOLOLO 2026-12-07 — Feature "Enviar Presupuesto" PR 4 conversión.
//
// Calcula el DESCUENTO TOTAL en subunits desde el shape persistido
// del quote. Server-side es la fuente de verdad: el cliente NO puede
// enviar su propio discount — lo recomputamos aquí para evitar fraude.
//
// Reglas (mismo motor que QuoteWizard.js y QuotePublicPage.js):
//   subtotal = Σ (unitPrice * qty − itemDiscount)
//   total    = subtotal − generalDiscount
//   discount_total_subunits = (unitPrice * qty * N_items) − total
//
// Las decisiones LOCKED del PR 1 — maxima precisión integer,
// orden descuento item antes que general — se respetan.

const computeQuoteDiscountSubunits = ({ items, generalDiscount, listingsById }) => {
  if (!Array.isArray(items) || items.length === 0) return 0;

  // Base = suma de precios "lista" desde los listings REALES (no del
  // snapshot). Server lee el listing actual porque si el seller cambió
  // el precio después de emitir el quote, Sharetribe aplica el nuevo
  // precio al initiate — y el descuento debe ser proporcional.
  let listTotal = 0;
  let priceAfterItemDiscounts = 0;

  for (const it of items) {
    const listing = listingsById[it.listingId];
    if (!listing) continue; // listing borrado — ignora, item no cotizará
    const unitPrice = Number(listing.attributes?.price?.amount || 0);
    const qty = Math.max(1, Number(it.quantity) || 1);
    const lineList = unitPrice * qty;
    listTotal += lineList;

    let lineAfter = lineList;
    const d = it.itemDiscount;
    if (d?.kind === 'percentage' && d.value > 0) {
      lineAfter = Math.round(lineList * (1 - Number(d.value) / 100));
    } else if (d?.kind === 'fixed_mxn_subunits' && d.value > 0) {
      lineAfter = Math.max(0, lineList - Number(d.value));
    }
    priceAfterItemDiscounts += lineAfter;
  }

  let finalTotal = priceAfterItemDiscounts;
  if (generalDiscount?.kind === 'percentage' && Number(generalDiscount.value) > 0) {
    finalTotal = Math.round(finalTotal * (1 - Number(generalDiscount.value) / 100));
  } else if (
    generalDiscount?.kind === 'fixed_mxn_subunits' &&
    Number(generalDiscount.value) > 0
  ) {
    finalTotal = Math.max(0, finalTotal - Number(generalDiscount.value));
  }

  const discount = listTotal - finalTotal;
  return Math.max(0, Math.floor(discount));
};

module.exports = { computeQuoteDiscountSubunits };
