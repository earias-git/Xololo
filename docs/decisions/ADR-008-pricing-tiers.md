# ADR-008 — Precios escalonados por volumen (medio-mayoreo / mayoreo)

**Fecha:** 2026-12-02
**Estado:** Aceptado (PR 1, PR 2 y PR 3 entregados)
**Decisor:** earias
**Contexto previo:** ADR-001..007

## Contexto

Hasta ADR-007 el listing opera con un único precio unitario (B2C). Varios
sectores piloto (empezando por **sector verde** — plantas, viveros,
insumos agrícolas) necesitan ofrecer descuentos escalonados cuando el
buyer compra volumen:

> Nochebuena $35 /unidad.
> De 100 a 500 → 10% descuento ($31.50).
> De 501 en adelante → 15% descuento ($29.75).

Los sellers `casual_reseller` (venta particular de usado por Art. 9 IV
LIVA) NO venden en volumen por definición, así que esta feature aplica
exclusivamente a sellers `store` con suscripción activa.

**Comisión Xololo.** El modelo vigente post-refactor de comisiones (ver
memory `comisiones-segunda-mano` + Task #60) es:

- **`store`** (con plan `$169 MXN/mes anual` o Empresarial): paga la
  suscripción. **NO paga comisión por venta.** Solo paga Stripe
  `3.6% + IVA` del motor de cobro.
- **`casual_reseller`** (segunda mano): no paga suscripción. Paga
  comisión escalonada `2% / 4% / 6%` (sube con precio por artículo) +
  Stripe `3.6% + IVA`.

→ Los tiers de volumen solo aplican a `store`, que no paga comisión Xololo
por venta. El seller recibe `precio_efectivo - stripe_fee`. No hay
interacción con el motor de comisiones de Xololo.

## Decisión

Adoptamos **2 tiers opcionales e independientes**, modelo de descuento
**plano** (toda la cantidad paga el precio del tier alcanzado), tiers
viven en el **master listing** y aplican idénticos a todos los siblings
de variante (ADR-003/004).

### Shape de datos (`publicData.pricingTiers`)

```json
{
  "pricingTiers": {
    "enabled": true,
    "basePrice": 3500,          // centavos MXN, mismo valor que listing.attributes.price
    "medioMayoreo": {
      "enabled": true,
      "minQty": 100,
      "discountPct": 10,
      "unitPrice": 3150          // cacheado para display rápido
    },
    "mayoreo": {
      "enabled": true,
      "minQty": 501,
      "discountPct": 15,
      "unitPrice": 2975          // cacheado para display rápido
    }
  }
}
```

**Reglas de validación** (client + server):

- Cualquiera de los dos tiers puede estar `enabled: false` de forma
  independiente.
- `minQty` entero ≥ 2 (mínimo 2 unidades para hablar de "mayoreo").
- `discountPct` entero 1-99.
- Si ambos están enabled: `mayoreo.minQty > medioMayoreo.minQty` Y
  `mayoreo.discountPct ≥ medioMayoreo.discountPct`.
- `basePrice` siempre refleja `listing.attributes.price.amount` al
  guardar; es la fuente de verdad para recalcular `unitPrice` si el
  precio cambia.

### Motor de cálculo (`src/util/pricingTiers.js`)

Función pura **plana**:

```
getEffectiveUnitPrice(pricingTiers, qty) → { unitPrice, tierId, discountPct }
```

- `qty < medioMayoreo.minQty` (o este tier disabled) → tier `b2c`.
- `qty ≥ mayoreo.minQty` (si enabled) → tier `mayoreo`.
- else `qty ≥ medioMayoreo.minQty` → tier `medioMayoreo`.
- Todas las unidades compradas pagan ese `unitPrice` (plano, no marginal).

### UI Seller (EditListingPricingForm)

Wizard conversacional debajo del `FieldCurrencyInput` existente,
dentro de `<PricingTiersSection>` (componente nuevo) montado solo cuando:

1. `sellerMode === 'store'` (nunca para `casual_reseller`).
2. `featureFlag.pricingTiersEnabledCategories.includes(categoryLevel1)`
   (sector verde en el piloto; vacío por default).
3. No es booking.

Dos preguntas independientes:

> **¿Quieres vender a medio-mayoreo?** ○ No  ● Sí
>   ↳ A partir de `[100]` unidades, descuento `[10]`% → precio `$31.50`
>
> **¿Quieres vender a mayoreo?** ○ No  ● Sí
>   ↳ A partir de `[501]` unidades, descuento `[15]`% → precio `$29.75`

Precios recalculados en vivo. Validaciones vivas (minQty, discount
monótonos).

### UI Buyer (ListingPage)

Tabla compacta debajo del precio principal cuando `pricingTiers.enabled`:

| Cantidad | Precio unitario | Ahorro |
|---|---|---|
| 1 – 99 | $35.00 | — |
| 100 – 500 | $31.50 | -10% |
| 501 o más | $29.75 | -15% |

El selector de cantidad del OrderPanel actualiza el precio unitario
mostrado en el header en vivo. **Fase PR 2** (no entra en PR 1).

### Display de precio con/sin IVA

Decisión D5: el precio mostrado al público incluye impuestos cuando
aplican. Para sector verde (plantas vivas) la tasa es 0%, el display
es igual al neto. Para otros sectores con tasa 16% el display suma IVA
al display del tier (seguirá mostrando subtotal y IVA separados en
checkout, igual que hoy).

## LOCKED — no tocar sin actualizar este ADR

1. **Motor plano.** `getEffectiveUnitPrice` NO implementa descuento
   marginal. Toda la cantidad paga el precio del tier alcanzado.
   Cambio requiere ADR-008 update.
2. **Solo `store`.** La sección del wizard es invisible para
   `casual_reseller`. Permitir casual rompe el modelo fiscal
   (venta ocasional de bien usado vs mayoreo = actividad empresarial).
3. **Tiers viven en master.** Siblings leen tiers **vía pull** desde
   el master (igual que `variantValueImages` de ADR-003). NO agregar
   `pricingTiers` a `REPLICABLE_TABS` de `replicateMasterSharedFieldsThunk`.
4. **Max 2 tiers.** El shape acepta exactamente `medioMayoreo` +
   `mayoreo`. Agregar un tercero exige ADR update y rediseño del
   wizard — no agregar siletamente.
5. **Server recalcula precio.** Toda transacción server-side recalcula
   `unitPrice` desde `publicData.pricingTiers` + `qty` del lineItem.
   NUNCA confiar en un `unitPrice` enviado por el cliente.
6. **No toca motor de comisión.** Xololo no cobra comisión sobre
   ventas de `store` — tiers solo cambian el precio efectivo, Stripe
   recalcula sobre ese. Motor de comisión de `casual_reseller` queda
   intacto y es inalcanzable desde este flujo.
7. **Gates de activación.** Dos listas en `configListing.js`:
   `pricingTiersEnabledCommunities` (gate por comunidad del seller —
   LOCKED en `['opf']` tras PR 3) y `pricingTiersEnabledCategories`
   (fallback por categoryLevel1 — vacío por default). Añadir una
   comunidad o categoría a estas listas exige ADR update + smoke test.
   Son el ÚNICO punto por el que el wizard se expone.

## Alcance PR 1 (esta PR)

- `src/util/pricingTiers.js` — motor + validaciones + tests.
- `src/config/configDefault.js` — añadir `listing.pricingTiersEnabledCategories: []`.
- `src/containers/EditListingPage/EditListingWizard/EditListingPricingPanel/PricingTiersSection.js` —
  nuevo sub-componente wizard.
- Integración en `EditListingPricingForm.js` **detrás del flag OFF**.
- `EditListingPricingPanel.js` — fold de los campos del wizard en
  `publicData.pricingTiers` al submit.
- Server validation — nuevo helper `server/api-util/pricingTiersValidator.js`
  llamado en el flow de update/create listing.
- Traducciones es/en/de/fr nuevas (keys `EditListingPricingForm.pricingTiers.*`).
- Tests unitarios de motor + validador.

## Alcance PR 2 (ENTREGADO 2026-12-02)

- `src/containers/ListingPage/SectionPricingTiers.{js,module.css,test.js}`:
  tabla de 2-3 rangos con labels, precios por unidad y % ahorro.
  Montada en `ListingPageCarousel.js` y `ListingPageCoverPhoto.js`
  justo encima del `<OrderPanel>`. Sibling de variante hereda tiers
  desde el master vía pull (coherente con ADR-003/004).
- `server/api-util/pricingTiersRuntime.js` + tests (14/14): motor
  server-side CommonJS que convierte `(pricingTiers, qty) → unitPriceSubunits`
  con fallback seguro al precio original cuando el shape no aplica.
- `server/api-util/lineItems.js`: `transactionLineItems` ahora recalcula
  `unitPrice` del primary order y de cada additional cart item a través
  de `resolveListingEffectiveUnitPriceSubunits`. Se aplica SOLO cuando
  `unitType === 'item'`, no es negotiation, no es priceVariant y
  `quantity >= 2`. Para `quantity === 1` y listings sin tiers, el
  comportamiento es bit-identical al baseline — **cero regresión**
  verificada (16/16 tests previos siguen pasando, los 6 fallos de la
  suite son pre-existentes al PR 2).
- `src/translations/{en,es,de,fr}.json`: 15 keys nuevas por idioma.

El selector de qty del OrderPanel ya dispara automáticamente
`handleFetchLineItems`, así que el breakdown en vivo actualiza su
precio con el nuevo motor sin cambios adicionales en el form.

## Alcance PR 3 (ENTREGADO 2026-12-02)

**Cambio de modelo del gate.** Al revisar la taxonomía se confirmó
que **no existe una categoría "sector-verde"** en `CATEGORY_TREE`
(src/config/listingAttributes.js). OPF es una **comunidad** sectorial
(ADR-006), no una categoría. Una nochebuena puede estar catalogada
como `hogar.jardin` o `alimentos.frescos`, pero el hecho de ser
"sector verde" viene del seller perteneciendo a OPF.

Por eso el gate del wizard se amplía:

- **Gate preferido — por comunidad.** `pricingTiersEnabledCommunities`
  en `configListing.js` (arranca con `['opf']`). Se lee desde
  `publicData.sellerCommunities` del listing (mirror plano del
  profile del seller mantenido por ADR-006). Independiente de quién
  edita (admin o colaborador).

- **Gate fallback — por categoría.** `pricingTiersEnabledCategories`
  sigue existiendo (arranca vacío) por si en el futuro queremos
  abrir tiers a una categoría completa sin importar la comunidad
  del seller.

- **OR semántico.** Con que un solo gate pase, el wizard aparece.
  Casual_reseller, booking y price-variants siguen siendo gates AND
  (bloqueantes siempre).

Dashboard admin + docs onboarding sellers OPF quedan como follow-ups
blandos — se pueden entregar cuando el piloto genere las primeras
órdenes con descuento aplicado.

## Smoke test — PR 2 (entregado)

1. ListingPage de un listing SIN `pricingTiers` → NO se renderiza
   `SectionPricingTiers` (6 tests cubriéndolo).
2. ListingPage con `pricingTiers.enabled: true` y ambos tiers → tabla
   con 3 filas (Público / Medio-mayoreo / Mayoreo) + nota "plano".
3. Solo medio-mayoreo on → tabla con 2 filas (Público + Medio).
4. Solo mayoreo on → tabla con 2 filas (Público + Mayoreo).
5. Variantes: sibling de master con tiers → hereda tabla idéntica
   (lee desde `currentListing` que al ser sibling preserva el
   `publicData.pricingTiers` ya que siblings pull, no copy).
6. OrderPanel selector qty = 1 → precio unitario = `listing.price`
   (idéntico al baseline).
7. OrderPanel selector qty = 150 (listing con medio-mayoreo desde
   100) → breakdown muestra `unitPrice` descontado y subtotal con
   descuento aplicado.
8. Server: `transactionLineItems({ listing, orderData: { quantity: 501 } })`
   con listing que tiene mayoreo → línea primary usa `unitPrice`
   del tier mayoreo.
9. Server: listing SIN pricingTiers → `unitPrice` idéntico al
   baseline (16/16 tests existentes siguen pasando).
10. Carrito multi-producto: cada item recalcula su propio tier vs
    su propia qty (no se mezclan qtys entre items).

## Smoke test — PR 1 (entregado)

1. Seller `store` con `sector-verde` en categoría + flag ON → ve el
   wizard de tiers debajo del precio. Puede configurar solo medio,
   solo mayoreo, los dos, o ninguno.
2. Seller `store` con otra categoría + flag OFF → NO ve el wizard.
   Panel idéntico al baseline.
3. Seller `casual_reseller` + flag ON y categoría habilitada → NO ve
   el wizard.
4. Flag OFF global (default): ningún seller ve el wizard.
5. Guardar con solo medio-mayoreo → publicData.pricingTiers tiene
   `medioMayoreo.enabled: true`, `mayoreo.enabled: false`.
6. Validación viva: mayoreo.minQty ≤ medio.minQty → error inline.
7. Validación viva: mayoreo.discount < medio.discount → error inline.
8. Server validation: intentar persistir `discountPct: 150` → 400
   rechazado.
9. Server validation: `pricingTiers.enabled && !medio.enabled && !mayoreo.enabled`
   → 400 rechazado (al menos uno debe estar enabled si pricingTiers.enabled).
10. Blindaje ADR-003: listar variantes de un master con pricingTiers
    → siblings NO reciben copia en su publicData (vive solo en master).

## Blindaje de no regresión

Verificar antes de merge que ninguno de estos flows cambia:

- ADR-001 search order Algolia→Sharetribe→IA intacto.
- ADR-002 Stripe OXXO/SPEI sigue cerrado.
- ADR-003 `variantValueImages` solo en master, siblings leen vía pull.
- ADR-004 `syncVariantSiblingsThunk` + `setStockThunk` sin cambios.
- ADR-005 `/api/landing-listings` shape igual.
- ADR-006 comunidades + facetas sin tocar.
- ADR-007 `PUBLISHABLE_STATUSES` cliente + server intactos. Casual
  exemption intacta. Gate server-side intacto.
- Compra sin tiers (qty=1 o sin pricingTiers en listing) → precio,
  Stripe fee, comisión casual, lineItems idénticos al baseline.
- Comisión escalonada casual_reseller 2/4/6 por precio intacta.

## Referencias

- `src/util/pricingTiers.js` (nuevo)
- `src/util/xololoSellerMode.js` (reutilizado para gate)
- `src/containers/EditListingPage/EditListingWizard/EditListingPricingPanel/`
- `server/api-util/pricingTiersValidator.js` (nuevo)
- ADR-003 — pull de campos del master sin replicación
- ADR-007 — distinción casual_reseller vs store
