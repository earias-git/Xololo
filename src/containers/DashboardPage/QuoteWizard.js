// XOLOLO 2026-12-07 — Feature "Enviar Presupuesto" PR 2 UI seller.
//
// Wizard inline (modal) para crear un presupuesto nuevo.
// 5 secciones en single-page:
//   1. Datos del cliente (name, empresa, cargo, email, phone, razón, RFC)
//   2. Items (autocomplete listings propios + qty + descuento por item)
//   3. Descuento general
//   4. Entrega (método + si Skydropx peso+dim)
//   5. TTL + notas
// Botón "Crear" → POST /api/quotes/create → cierra + refresca lista.

import React, { useEffect, useMemo, useState } from 'react';

import { apiBaseUrl } from '../../util/api';
import { IconSpinner } from '../../components';
import { formatSubunitsAsMxn } from './dashboardUtils';
import { getEffectiveUnitPrice } from '../../util/pricingTiers';

import css from './DashboardPage.module.css';

const TTL_OPTIONS = [3, 7, 15, 30];
const DELIVERY_METHODS = [
  { key: 'pickup', label: 'Recoger con el vendedor' },
  { key: 'localDelivery', label: 'Entrega local (precio fijo)' },
  { key: 'skydropxCarrier', label: 'Paquetería (Skydropx, se cotiza al checkout)' },
  { key: 'freight', label: 'Carga especializada / flete (precio fijo)' },
];

const fetchMyListings = async () => {
  // Reusamos el endpoint de promote-listings que ya trae los listings
  // publicados del seller (con título, precio, imagen).
  const res = await fetch(`${apiBaseUrl()}/api/seller-promo-listings`, {
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'fetch_failed');
  return data.listings || data || [];
};

const emptyItem = () => ({
  listingId: '',
  quantity: 1,
  itemDiscount: null,
  snapshot: null,
});

// XOLOLO 2026-12-08 — el wizard sirve tanto para crear como para
// editar un presupuesto existente (prop `existingQuote`). En modo
// edición no permitimos cambiar items si la quote ya se envió/vio,
// pero por ahora tratamos ambos iguales: el seller edita todo.
const QuoteWizard = ({ onClose, onCreated, existingQuote }) => {
  const isEdit = !!existingQuote;
  const [listings, setListings] = useState([]);
  const [loadingListings, setLoadingListings] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Form state. En modo edición hidratamos desde existingQuote.
  const [buyerMeta, setBuyerMeta] = useState(
    existingQuote?.buyerMeta || {
      name: '',
      company: '',
      position: '',
      email: '',
      phone: '',
      razonSocial: '',
      rfc: '',
    }
  );
  const [items, setItems] = useState(
    existingQuote?.items?.length ? existingQuote.items : [emptyItem()]
  );
  const [generalDiscount, setGeneralDiscount] = useState(
    existingQuote?.generalDiscount || { kind: '', value: '' }
  );
  const [delivery, setDelivery] = useState(existingQuote?.delivery || { method: 'pickup' });
  const [ttlDays, setTtlDays] = useState(existingQuote?.ttlDays || 7);
  const [notes, setNotes] = useState(existingQuote?.notes || '');
  // XOLOLO 2026-12-08 — campo libre "Condiciones del presupuesto" que
  // vive aparte del saludo/intro. La vigencia (ttlDays) se agrega
  // automáticamente al renderizar la hoja membretada.
  const [conditions, setConditions] = useState(existingQuote?.conditions || '');

  useEffect(() => {
    (async () => {
      try {
        const ls = await fetchMyListings();
        setListings(Array.isArray(ls) ? ls : []);
      } catch (e) {
        setError(e.message || 'listings_fetch_failed');
      } finally {
        setLoadingListings(false);
      }
    })();
  }, []);

  // XOLOLO 2026-12-08 — el endpoint seller-promo-listings devuelve el
  // shape plano { id, title, priceSubunits, priceCurrency, pricingTiers }.
  // Lee precio base + aplica tier si la qty cae en medio-mayoreo o mayoreo
  // (ADR-008). Si el seller marca 100 pzs de nochebuena y configuró
  // mayoreo >=100 -10%, el wizard mostrará el precio efectivo.
  //
  // Nota: el motor server recalcula igual al cobrar (lineItems.js usa
  // resolveListingEffectiveUnitPriceSubunits), así que este cálculo
  // cliente es para PREVIEW honesto al seller, no fuente de verdad.
  const getBasePriceSub = l =>
    Number(
      l?.priceSubunits ??
        l?.attributes?.price?.amount ??
        l?.price?.amount ??
        0
    );
  const getUnitPriceSub = (l, qty = 1) => {
    const base = getBasePriceSub(l);
    const tiers = l?.pricingTiers;
    if (tiers && tiers.enabled && qty > 1) {
      try {
        const eff = getEffectiveUnitPrice(tiers, qty, base);
        return Number(eff?.unitPrice) || base;
      } catch {
        return base;
      }
    }
    return base;
  };

  const listingById = useMemo(() => {
    const map = {};
    for (const l of listings) {
      const id = l.id?.uuid || l.id || l.listingId;
      if (id) map[id] = l;
    }
    return map;
  }, [listings]);

  const updateItem = (idx, patch) => {
    setItems(prev => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };
  const addItem = () => setItems(prev => [...prev, emptyItem()]);
  const removeItem = idx => setItems(prev => prev.filter((_, i) => i !== idx));

  const totals = useMemo(() => {
    let subtotal = 0;
    const lineTotals = items.map(it => {
      const l = listingById[it.listingId];
      const qty = Math.max(1, Number(it.quantity) || 1);
      // XOLOLO 2026-12-08 ADR-008 — unit resuelve tier según qty
      const unit = getUnitPriceSub(l, qty);
      let lineTotal = unit * qty;
      if (it.itemDiscount?.kind === 'percentage' && it.itemDiscount.value > 0) {
        lineTotal = Math.round(lineTotal * (1 - Number(it.itemDiscount.value) / 100));
      } else if (it.itemDiscount?.kind === 'fixed_mxn_subunits') {
        lineTotal = Math.max(0, lineTotal - Number(it.itemDiscount.value));
      }
      subtotal += lineTotal;
      return lineTotal;
    });
    let total = subtotal;
    if (generalDiscount.kind === 'percentage' && generalDiscount.value > 0) {
      total = Math.round(total * (1 - Number(generalDiscount.value) / 100));
    } else if (generalDiscount.kind === 'fixed_mxn_subunits' && generalDiscount.value > 0) {
      total = Math.max(0, total - Number(generalDiscount.value));
    }
    return { subtotal, total, lineTotals };
  }, [items, generalDiscount, listingById]);

  const buildPayload = () => {
    const payload = {
      items: items
        .filter(it => it.listingId && Number(it.quantity) > 0)
        .map(it => ({
          listingId: it.listingId,
          quantity: Math.max(1, Math.floor(Number(it.quantity))),
          itemDiscount:
            it.itemDiscount?.kind && Number(it.itemDiscount.value) > 0
              ? {
                  kind: it.itemDiscount.kind,
                  value: Number(it.itemDiscount.value),
                }
              : null,
          snapshot: (() => {
            const l = listingById[it.listingId];
            if (!l) return null;
            const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
            // XOLOLO 2026-12-08 ADR-008 — snapshot con precio efectivo
            // por tier para que el buyer vea en la hoja membretada el
            // mismo unitario que ve el seller en el wizard. También
            // incluimos imageUrl + slug para miniatura y link en la
            // vista pública.
            return {
              title: l.title || l.attributes?.title || null,
              unitPriceSubUnits: getUnitPriceSub(l, qty),
              slug: l.slug || null,
              imageUrl: l.imageUrl || null,
            };
          })(),
        })),
      generalDiscount:
        generalDiscount.kind && Number(generalDiscount.value) > 0
          ? { kind: generalDiscount.kind, value: Number(generalDiscount.value) }
          : null,
      buyerMeta,
      delivery,
      ttlDays: Number(ttlDays),
      notes: notes.trim() || null,
      conditions: conditions.trim() || null,
    };
    return payload;
  };

  const onSubmit = async e => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const url = isEdit ? '/api/quotes/update' : '/api/quotes/create';
      const payload = isEdit
        ? { id: existingQuote.id, ...buildPayload() }
        : buildPayload();
      const res = await fetch(`${apiBaseUrl()}${url}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          data.error === 'quote_feature_gated'
            ? 'Tu plan actual no incluye envío de presupuestos.'
            : data.error === 'invalid_input'
            ? 'Faltan datos: ' +
              (data.details || []).map(d => `${d.field} (${d.code})`).join(', ')
            : data.error || 'create_failed'
        );
        return;
      }
      onCreated?.();
    } catch (err) {
      setError(err.message || 'create_failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={css.quoteWizardOverlay} role="dialog" aria-modal="true">
      <form className={css.quoteWizard} onSubmit={onSubmit}>
        <header className={css.quoteWizardHead}>
          <h3>{isEdit ? 'Editar presupuesto' : 'Nuevo presupuesto'}</h3>
          <button type="button" className={css.quoteWizardClose} onClick={onClose}>
            ×
          </button>
        </header>
        <div className={css.quoteWizardBody}>
          {/* 1. Datos del cliente */}
          <section className={css.quoteWizardSection}>
            <h4>1. Datos del cliente</h4>
            <div className={css.quoteWizardGrid}>
              <label>
                Nombre *
                <input
                  type="text"
                  value={buyerMeta.name}
                  onChange={e => setBuyerMeta({ ...buyerMeta, name: e.target.value })}
                  required
                />
              </label>
              <label>
                Empresa
                <input
                  type="text"
                  value={buyerMeta.company}
                  onChange={e => setBuyerMeta({ ...buyerMeta, company: e.target.value })}
                />
              </label>
              <label>
                Cargo
                <input
                  type="text"
                  value={buyerMeta.position}
                  onChange={e => setBuyerMeta({ ...buyerMeta, position: e.target.value })}
                />
              </label>
              <label>
                Email
                <input
                  type="email"
                  value={buyerMeta.email}
                  onChange={e => setBuyerMeta({ ...buyerMeta, email: e.target.value })}
                />
              </label>
              <label>
                Teléfono (WhatsApp)
                <input
                  type="tel"
                  value={buyerMeta.phone}
                  onChange={e => setBuyerMeta({ ...buyerMeta, phone: e.target.value })}
                />
              </label>
              <label>
                Razón social
                <input
                  type="text"
                  value={buyerMeta.razonSocial}
                  onChange={e => setBuyerMeta({ ...buyerMeta, razonSocial: e.target.value })}
                />
              </label>
              <label>
                RFC
                <input
                  type="text"
                  value={buyerMeta.rfc}
                  onChange={e =>
                    setBuyerMeta({ ...buyerMeta, rfc: e.target.value.toUpperCase() })
                  }
                  maxLength={13}
                />
              </label>
            </div>
          </section>

          {/* 2. Items */}
          <section className={css.quoteWizardSection}>
            <h4>2. Productos y servicios</h4>
            {loadingListings ? (
              <IconSpinner />
            ) : (
              <>
                {items.map((it, idx) => {
                  const selected = listingById[it.listingId];
                  const itQty = Math.max(1, Number(it.quantity) || 1);
                  const unit = getUnitPriceSub(selected, itQty);
                  const baseUnit = getBasePriceSub(selected);
                  const tiers = selected?.pricingTiers;
                  const tieredApplied = tiers?.enabled && unit < baseUnit;
                  // XOLOLO 2026-12-08 — diagnóstico visible al seller:
                  // si el listing tiene tiers pero la qty no los alcanza,
                  // le decimos desde qué cantidad empieza mayoreo; si NO
                  // tiene tiers configurados, le decimos que ese listing
                  // se cobra al precio de lista (ningún mayoreo aplica).
                  let tierHint = null;
                  if (selected) {
                    if (!tiers || !tiers.enabled) {
                      tierHint = 'Este listing no tiene mayoreo configurado';
                    } else if (!tieredApplied) {
                      const medioMinQty = tiers.medioMayoreo?.enabled
                        ? tiers.medioMayoreo.minQty
                        : null;
                      const mayoreoMinQty = tiers.mayoreo?.enabled
                        ? tiers.mayoreo.minQty
                        : null;
                      const nextThreshold = [medioMinQty, mayoreoMinQty]
                        .filter(n => Number.isInteger(n) && n > itQty)
                        .sort((a, b) => a - b)[0];
                      if (nextThreshold) {
                        tierHint = `Mayoreo a partir de ${nextThreshold} pzs`;
                      }
                    }
                  }
                  return (
                    <div key={idx} className={css.quoteWizardItem}>
                      <label className={css.quoteWizardItemListing}>
                        Producto o servicio
                        <select
                          value={it.listingId}
                          onChange={e => updateItem(idx, { listingId: e.target.value })}
                        >
                          <option value="">— Elegir —</option>
                          {listings.map(l => {
                            const id = l.id?.uuid || l.id || l.listingId;
                            const title = l.title || l.attributes?.title || id;
                            const p = getUnitPriceSub(l);
                            return (
                              <option key={id} value={id}>
                                {title} — {formatSubunitsAsMxn(p)}
                              </option>
                            );
                          })}
                        </select>
                      </label>
                      <label className={css.quoteWizardItemQty}>
                        Cantidad
                        <input
                          type="number"
                          min="1"
                          value={it.quantity}
                          onChange={e => updateItem(idx, { quantity: Number(e.target.value) })}
                        />
                      </label>
                      <label className={css.quoteWizardItemDiscount}>
                        Descuento
                        <div className={css.quoteWizardItemDiscountRow}>
                          <select
                            value={it.itemDiscount?.kind || ''}
                            onChange={e =>
                              updateItem(idx, {
                                itemDiscount: e.target.value
                                  ? { kind: e.target.value, value: it.itemDiscount?.value || 0 }
                                  : null,
                              })
                            }
                          >
                            <option value="">Sin descuento</option>
                            <option value="percentage">% sobre precio</option>
                            <option value="fixed_mxn_subunits">$ fijo (centavos)</option>
                          </select>
                          {it.itemDiscount ? (
                            <input
                              type="number"
                              min="0"
                              step={
                                it.itemDiscount.kind === 'percentage' ? '0.1' : '1'
                              }
                              value={it.itemDiscount.value || ''}
                              onChange={e =>
                                updateItem(idx, {
                                  itemDiscount: {
                                    ...it.itemDiscount,
                                    value: Number(e.target.value),
                                  },
                                })
                              }
                            />
                          ) : null}
                        </div>
                      </label>
                      <div className={css.quoteWizardItemTotal}>
                        {unit > 0 ? formatSubunitsAsMxn(totals.lineTotals[idx] || 0) : '—'}
                        {tieredApplied ? (
                          <div
                            style={{
                              fontSize: 11,
                              color: '#059669',
                              fontWeight: 600,
                              marginTop: 2,
                            }}
                            title={`Precio por tier aplicado automáticamente a ${itQty} pzs`}
                          >
                            Mayoreo: {formatSubunitsAsMxn(unit)}/u
                          </div>
                        ) : tierHint ? (
                          <div
                            style={{
                              fontSize: 11,
                              color: '#6b7280',
                              marginTop: 2,
                            }}
                          >
                            {tierHint}
                          </div>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        className={css.quoteWizardItemRemove}
                        onClick={() => removeItem(idx)}
                        disabled={items.length <= 1}
                        aria-label="Eliminar item"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
                <button type="button" className={css.quoteWizardAddItem} onClick={addItem}>
                  + Agregar item
                </button>
              </>
            )}
          </section>

          {/* 3. Descuento general */}
          <section className={css.quoteWizardSection}>
            <h4>3. Descuento general (opcional)</h4>
            <div className={css.quoteWizardItemDiscountRow}>
              <select
                value={generalDiscount.kind || ''}
                onChange={e =>
                  setGeneralDiscount({
                    kind: e.target.value,
                    value: generalDiscount.value || 0,
                  })
                }
              >
                <option value="">Sin descuento</option>
                <option value="percentage">% sobre subtotal</option>
                <option value="fixed_mxn_subunits">$ fijo (centavos)</option>
              </select>
              {generalDiscount.kind ? (
                <input
                  type="number"
                  min="0"
                  step={generalDiscount.kind === 'percentage' ? '0.1' : '1'}
                  value={generalDiscount.value || ''}
                  onChange={e =>
                    setGeneralDiscount({
                      ...generalDiscount,
                      value: Number(e.target.value),
                    })
                  }
                />
              ) : null}
            </div>
          </section>

          {/* 4. Entrega */}
          <section className={css.quoteWizardSection}>
            <h4>4. Método de entrega</h4>
            <label>
              Método
              <select
                value={delivery.method}
                onChange={e => setDelivery({ method: e.target.value })}
              >
                {DELIVERY_METHODS.map(m => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            {delivery.method === 'localDelivery' || delivery.method === 'freight' ? (
              <label>
                Precio (MXN) *
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={
                    delivery.priceSubunits
                      ? (delivery.priceSubunits / 100).toString()
                      : ''
                  }
                  onChange={e => {
                    // XOLOLO 2026-12-08 — UX en pesos; persistimos subunits
                    // (centavos) para el shape uniforme del server.
                    const pesos = Number(e.target.value);
                    setDelivery({
                      method: delivery.method,
                      priceSubunits: Math.round(pesos * 100),
                    });
                  }}
                  placeholder="Ej. 150.00"
                  required
                />
              </label>
            ) : null}
            {delivery.method === 'skydropxCarrier' ? (
              <div className={css.quoteWizardGrid}>
                <label>
                  Peso (kg) *
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={delivery.weightKg || ''}
                    onChange={e =>
                      setDelivery({ ...delivery, weightKg: Number(e.target.value) })
                    }
                    required
                  />
                </label>
                <label>
                  Largo (cm) *
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={delivery.lengthCm || ''}
                    onChange={e =>
                      setDelivery({ ...delivery, lengthCm: Number(e.target.value) })
                    }
                    required
                  />
                </label>
                <label>
                  Ancho (cm) *
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={delivery.widthCm || ''}
                    onChange={e =>
                      setDelivery({ ...delivery, widthCm: Number(e.target.value) })
                    }
                    required
                  />
                </label>
                <label>
                  Alto (cm) *
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={delivery.heightCm || ''}
                    onChange={e =>
                      setDelivery({ ...delivery, heightCm: Number(e.target.value) })
                    }
                    required
                  />
                </label>
              </div>
            ) : null}
          </section>

          {/* 5. Validez y notas */}
          <section className={css.quoteWizardSection}>
            <h4>5. Validez y notas</h4>
            <label>
              Vigencia del presupuesto
              <select value={ttlDays} onChange={e => setTtlDays(Number(e.target.value))}>
                {TTL_OPTIONS.map(d => (
                  <option key={d} value={d}>
                    {d} días
                  </option>
                ))}
              </select>
            </label>
            <label>
              Saludo / Introducción (opcional)
              <textarea
                rows={3}
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Estimado cliente, le enviamos el presupuesto que nos solicitó..."
              />
            </label>
            <label>
              Condiciones del presupuesto (opcional)
              <textarea
                rows={3}
                value={conditions}
                onChange={e => setConditions(e.target.value)}
                placeholder="Al comprar vía Xololo tu compra es segura: el pago queda retenido hasta que confirmes la recepción. Tiempo de entrega 5 días hábiles."
              />
            </label>
            <p style={{ fontSize: 12, color: '#6b7280', marginTop: 4 }}>
              La vigencia ({ttlDays} días) se agregará automáticamente al final de las condiciones en la hoja membretada.
            </p>
          </section>

          {/* Totales — refleja mismo cálculo que ve el buyer en la hoja */}
          {(() => {
            const shippingSub =
              delivery.method === 'localDelivery' || delivery.method === 'freight'
                ? Number(delivery.priceSubunits) || 0
                : 0;
            const shippingToQuote = delivery.method === 'skydropxCarrier';
            const grandTotal = totals.total + shippingSub;
            return (
              <section className={`${css.quoteWizardSection} ${css.quoteWizardTotals}`}>
                <div>
                  Subtotal: <strong>{formatSubunitsAsMxn(totals.subtotal)}</strong>
                </div>
                <div>
                  Envío:{' '}
                  <strong>
                    {shippingToQuote
                      ? 'Por cotizar al checkout'
                      : shippingSub > 0
                      ? formatSubunitsAsMxn(shippingSub)
                      : 'Gratis'}
                  </strong>
                </div>
                <div>
                  Total{shippingToQuote ? ' (sin envío)' : ''}:{' '}
                  <strong>{formatSubunitsAsMxn(grandTotal)}</strong>
                </div>
              </section>
            );
          })()}

          {error ? <div className={css.quoteWizardError}>{error}</div> : null}
        </div>

        <footer className={css.quoteWizardFoot}>
          <button type="button" onClick={onClose} className={css.quoteWizardCancel}>
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting}
            className={css.quoteWizardSubmit}
          >
            {submitting
              ? isEdit
                ? 'Guardando...'
                : 'Creando...'
              : isEdit
              ? 'Guardar cambios'
              : 'Crear presupuesto'}
          </button>
        </footer>
      </form>
    </div>
  );
};

export default QuoteWizard;
