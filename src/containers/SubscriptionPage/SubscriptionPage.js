import React, { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { useLocation, useHistory } from 'react-router-dom';

import { apiBaseUrl } from '../../util/api';
import { isScrollingDisabled } from '../../ducks/ui.duck';
import { showCreateListingLinkForUser, showPaymentDetailsForUser } from '../../util/userHelpers';
import { useConfiguration } from '../../context/configurationContext';
import { useIntl } from '../../util/reactIntl';

import {
  H3,
  IconSpinner,
  LayoutSideNavigation,
  NamedRedirect,
  Page,
  UserNav,
} from '../../components';
import { SELLER_MODES, getSellerMode } from '../../util/xololoSellerMode';
import TopbarContainer from '../TopbarContainer/TopbarContainer';
import FooterContainer from '../FooterContainer/FooterContainer';

import { BILLING_PLANS, ONBOARDING_FEE_LABEL, STATUS_LABELS } from '../../config/billingPlans';

import css from './SubscriptionPage.module.css';

// XOLOLO Track C (docs/SUBSCRIPTIONS_V1.md §3): página donde el seller
// elige plan (anual/mensual) y paga vía Stripe Checkout (hosted page,
// redirect completo — no Stripe Elements aquí). Vive dentro de "Mi
// cuenta", entre Mi tienda y Documentos legales (mismo patrón sin
// Redux duck que LegalDocsPage.js).
//
// Flujo:
//   1. GET /api/seller-subscription al montar → estado actual.
//   2. Si no hay suscripción activa: 2 tarjetas de plan, botón
//      "Suscribirme" → POST /api/create-subscription-checkout →
//      redirect a Stripe Checkout (session.url).
//   3. Stripe redirige de vuelta a esta misma página con
//      ?checkout=success&session_id=... → POST /api/seller-subscription
//      { sessionId } confirma el pago y persiste el estado.
//   4. ?checkout=canceled → sólo mostramos aviso, sin llamar nada.

const fetchJson = async (url, opts) => {
  const res = await fetch(url, { credentials: 'include', ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'fetch_failed');
    err.status = res.status;
    throw err;
  }
  return data;
};

const postJson = (url, body) =>
  fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

// XOLOLO 2026-12-08 — carga lazy de Stripe.js (CDN oficial). El
// template ya depende de window.Stripe para checkout de tx; aquí lo
// cargamos on-demand sólo si la suscripción con tarjeta guardada
// requiere confirmar 3DS.
let _stripeJsPromise = null;
const ensureStripeJs = async config => {
  const publishableKey = config?.stripe?.publishableKey;
  if (!publishableKey) return null;
  if (typeof window === 'undefined') return null;
  if (window.Stripe) return window.Stripe(publishableKey);
  if (!_stripeJsPromise) {
    _stripeJsPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://js.stripe.com/v3/';
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('stripe_js_load_failed'));
      document.head.appendChild(s);
    });
  }
  try {
    await _stripeJsPromise;
    return window.Stripe ? window.Stripe(publishableKey) : null;
  } catch {
    return null;
  }
};

const formatDate = iso => {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString('es-MX', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch (e) {
    return null;
  }
};

// XOLOLO 2026-12-08 — overrides de precio para Empresarial.
// Alineado con ENTERPRISE_PRICING del upgrade in-place: $299/mes anual
// ($3,588/año) y $499/mes mensual. Starter sigue tomando el priceLabel
// de billingPlans.js.
const ENTERPRISE_BILLING_OVERRIDE = {
  annual: {
    priceLabel: '$3,588 MXN',
    periodLabel: 'al año',
    hint: 'Equivale a $299/mes · IVA incluido · incluye 2 colaboradores · se renueva anualmente',
  },
  monthly: {
    priceLabel: '$499 MXN',
    periodLabel: 'al mes',
    hint: 'IVA incluido · incluye 2 colaboradores · cancelable cuando quieras',
  },
};

const PlanCard = ({ plan, tier, onSubscribe, loading }) => {
  const override = tier === 'enterprise' ? ENTERPRISE_BILLING_OVERRIDE[plan.key] : null;
  const priceLabel = override?.priceLabel || plan.priceLabel;
  const periodLabel = override?.periodLabel || plan.periodLabel;
  const hint = override?.hint || plan.hint;
  return (
    <div className={`${css.planCard} ${plan.highlight ? css.planCardHighlight : ''}`}>
      {plan.highlight ? <span className={css.planBadge}>Recomendado</span> : null}
      <h4 className={css.planName}>{plan.label}</h4>
      <p className={css.planPrice}>
        {priceLabel} <span className={css.planPeriod}>{periodLabel}</span>
      </p>
      <p className={css.planHint}>{hint}</p>
      <button
        type="button"
        className={css.subscribeBtn}
        onClick={() => onSubscribe(plan.key, tier)}
        disabled={loading}
      >
        {loading ? 'Redirigiendo…' : 'Suscribirme'}
      </button>
    </div>
  );
};

// XOLOLO Tier Empresarial · E6.5 — card de upgrade in-place para
// sellers Starter activos. Backend: POST /api/subscription/upgrade-to-enterprise.
//
// Flujo UI (3 pasos):
//   1. Card con tabla comparativa + CTA "Upgrade a Empresarial →"
//   2. Selector de seats extras (0 por default, 2 incluidos siempre)
//   3. Preview del cargo prorrateado + confirmación final
const ENTERPRISE_PRICING = {
  annual: { monthly: '$299 MXN/mes', total: '$3,588/año', seat: '$69/mes por extra' },
  monthly: { monthly: '$499 MXN/mes', total: null, seat: '$99/mes por extra' },
};

// Label para el badge del tier activo.
const TIER_LABEL = {
  starter: 'Starter',
  enterprise: 'Empresarial',
};

const COMPARISON_ROWS = [
  { label: 'Tienda en línea con nombre público', starter: true, enterprise: true },
  { label: 'Sello Verified', starter: true, enterprise: true },
  { label: 'Xololear (promoción)', starter: true, enterprise: true },
  { label: 'Catálogo recurrente', starter: true, enterprise: true },
  { label: 'Colaboradores con permisos granulares', starter: false, enterprise: 'Hasta 2 incluidos + extras' },
  { label: 'Bitácora cross-user del equipo', starter: false, enterprise: true },
  { label: 'Roles preset (Manager, Logística, Finanzas…)', starter: false, enterprise: true },
  { label: 'Panel Equipo en Mi panel', starter: false, enterprise: true },
];

const Check = () => <span style={{ color: '#059669', fontWeight: 700 }}>✓</span>;
const Dash = () => <span style={{ color: '#9ca3af' }}>—</span>;

const formatMoney = (amount, currency = 'MXN') => {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(Number(amount) || 0);
  return `${sign}$${abs.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
};

const formatPreviewDate = iso => {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-MX', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

const MAX_SEATS_EXTRA = 20;

const UpgradeToEnterpriseCard = ({ billing, onDone }) => {
  // step: 'compare' → tabla comparativa + CTA (default)
  //       'seats'   → selector de colaboradores extras
  //       'preview' → preview del cargo prorrateado
  const [step, setStep] = useState('compare');
  const [seatsExtra, setSeatsExtra] = useState(0);
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const pricing = ENTERPRISE_PRICING[billing] || ENTERPRISE_PRICING.monthly;

  const translateError = (code, data) =>
    ({
      no_active_starter: 'No encontramos una suscripción Starter activa para cambiar de plan.',
      already_enterprise: 'Tu cuenta ya es Empresarial.',
      starter_item_not_found_in_stripe:
        'No pudimos encontrar tu plan actual en Stripe. Contacta a soporte.',
      stripe_billing_missing: 'Stripe no está configurado en este entorno. Contacta a soporte.',
      prices_not_configured:
        'El plan Empresarial aún no está disponible: faltan Prices en Stripe. Nuestro equipo ya fue notificado.',
      stripe_sdk_outdated:
        'Hay un problema técnico con nuestra integración de Stripe. Contacta a soporte.',
    }[code] || (data?.detail ? `Error: ${data.detail}` : `Error: ${code || 'desconocido'}`));

  const goToSeats = () => {
    setStep('seats');
    setError(null);
  };

  const goToPreview = async () => {
    setStep('preview');
    setLoadingPreview(true);
    setPreview(null);
    setError(null);
    try {
      const res = await fetch(
        `${apiBaseUrl()}/api/subscription/upgrade-preview?seatsExtra=${seatsExtra}`,
        { credentials: 'include' }
      );
      const data = await res.json().catch(() => ({}));
      setLoadingPreview(false);
      if (!res.ok) {
        setError(translateError(data?.error, data));
        return;
      }
      setPreview(data);
    } catch (e) {
      setLoadingPreview(false);
      setError(`Error: ${e.message}`);
    }
  };

  const backToSeats = () => {
    setStep('seats');
    setPreview(null);
    setError(null);
  };

  const cancelAll = () => {
    setStep('compare');
    setPreview(null);
    setError(null);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${apiBaseUrl()}/api/subscription/upgrade-to-enterprise`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seatsExtra }),
      });
      const data = await res.json().catch(() => ({}));
      setBusy(false);
      if (!res.ok) {
        setError(translateError(data?.error, data));
        return;
      }
      const extrasMsg =
        seatsExtra > 0
          ? ` Compraste ${seatsExtra} ${seatsExtra === 1 ? 'colaborador adicional' : 'colaboradores adicionales'}.`
          : '';
      setSuccess(
        `✓ ¡Listo! Tu cuenta ahora es Empresarial.${extrasMsg} Ya puedes invitar colaboradores desde tu Dashboard.`
      );
      setStep('compare');
      setTimeout(() => onDone?.(), 1800);
    } catch (e) {
      setBusy(false);
      setError(`Error: ${e.message}`);
    }
  };

  return (
    <div className={css.upgradeCard}>
      <div className={css.upgradeHeader}>
        <div>
          <h3 className={css.upgradeTitle}>
            <span aria-hidden="true">🏢</span> Cambiar a Empresarial
          </h3>
          <p className={css.upgradeLead}>
            Suma colaboradores a tu tienda con permisos granulares. Mismos depósitos, mismas
            facturas — tú sigues siendo el titular.
          </p>
        </div>
        <div className={css.upgradePricing}>
          <strong className={css.upgradePrice}>{pricing.monthly}</strong>
          {pricing.total ? <small>{pricing.total}</small> : null}
          <small className={css.upgradeSeat}>+ {pricing.seat}</small>
        </div>
      </div>

      <table className={css.compareTable}>
        <thead>
          <tr>
            <th />
            <th>Starter actual</th>
            <th className={css.compareHighlight}>Empresarial</th>
          </tr>
        </thead>
        <tbody>
          {COMPARISON_ROWS.map((row, i) => (
            <tr key={i}>
              <td>{row.label}</td>
              <td className={css.compareCell}>
                {row.starter === true ? <Check /> : row.starter === false ? <Dash /> : row.starter}
              </td>
              <td className={`${css.compareCell} ${css.compareHighlight}`}>
                {row.enterprise === true ? (
                  <Check />
                ) : row.enterprise === false ? (
                  <Dash />
                ) : (
                  row.enterprise
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {success ? <p className={css.upgradeSuccess}>{success}</p> : null}

      {/* Paso 1: tabla comparativa + CTA inicial */}
      {!success && step === 'compare' ? (
        <div className={css.upgradeActions}>
          <button type="button" className={css.upgradeCta} onClick={goToSeats}>
            Cambiar a Empresarial →
          </button>
        </div>
      ) : null}

      {/* Paso 2: selector de colaboradores extras */}
      {!success && step === 'seats' ? (
        <div className={css.seatsPanel}>
          <h4 className={css.seatsTitle}>¿Cuántos colaboradores adicionales quieres?</h4>
          <p className={css.seatsIntro}>
            Empresarial incluye <strong>2 colaboradores sin costo extra</strong>. Si necesitas
            más, puedes agregarlos ahora y pagarlos prorrateados junto con el cambio de plan.
            También puedes comprarlos más tarde desde Mi panel.
          </p>

          <div className={css.seatsStepper}>
            <button
              type="button"
              className={css.seatsStepBtn}
              onClick={() => setSeatsExtra(n => Math.max(0, n - 1))}
              disabled={seatsExtra <= 0}
              aria-label="Quitar un colaborador"
            >
              −
            </button>
            <div className={css.seatsCount}>
              <strong>{seatsExtra}</strong>
              <small>
                {seatsExtra === 0
                  ? 'solo los 2 incluidos'
                  : seatsExtra === 1
                  ? 'colaborador extra'
                  : 'colaboradores extras'}
              </small>
            </div>
            <button
              type="button"
              className={css.seatsStepBtn}
              onClick={() => setSeatsExtra(n => Math.min(MAX_SEATS_EXTRA, n + 1))}
              disabled={seatsExtra >= MAX_SEATS_EXTRA}
              aria-label="Agregar un colaborador"
            >
              +
            </button>
          </div>

          <p className={css.seatsHint}>
            Total del equipo: hasta <strong>{2 + seatsExtra}</strong> colaboradores · costo
            extra: <strong>{pricing.seat}</strong>
          </p>

          <div className={css.upgradeConfirmButtons}>
            <button
              type="button"
              className={css.upgradeSecondary}
              onClick={cancelAll}
              disabled={busy}
            >
              Cancelar
            </button>
            <button type="button" className={css.upgradeCta} onClick={goToPreview}>
              Ver preview del cargo →
            </button>
          </div>
        </div>
      ) : null}

      {/* Paso 3: preview del cargo prorrateado + confirmación */}
      {!success && step === 'preview' ? (
        <div className={css.previewPanel}>
          <h4 className={css.previewTitle}>Preview del cambio</h4>

          {loadingPreview ? (
            <p className={css.muted}>Calculando el ajuste con Stripe…</p>
          ) : null}

          {error ? <p className={css.upgradeError}>{error}</p> : null}

          {preview ? (
            <>
              {preview.daysRemaining != null ? (
                <p className={css.previewContext}>
                  Te quedan <strong>{preview.daysRemaining} días</strong> del ciclo{' '}
                  {preview.starterPlan === 'annual' ? 'anual' : 'mensual'} actual.
                  {seatsExtra > 0 ? (
                    <>
                      {' '}
                      Incluye{' '}
                      <strong>
                        {seatsExtra}{' '}
                        {seatsExtra === 1 ? 'colaborador extra' : 'colaboradores extras'}
                      </strong>
                      .
                    </>
                  ) : null}
                </p>
              ) : null}

              <table className={css.previewTable}>
                <tbody>
                  {preview.today.lines.map((line, i) => (
                    <tr key={i} className={line.isCredit ? css.previewCredit : ''}>
                      <td>{line.description}</td>
                      <td className={css.previewAmount}>
                        {formatMoney(line.amount, preview.today.currency)}
                      </td>
                    </tr>
                  ))}
                  {preview.today.tax ? (
                    <tr>
                      <td>Impuestos</td>
                      <td className={css.previewAmount}>
                        {formatMoney(preview.today.tax, preview.today.currency)}
                      </td>
                    </tr>
                  ) : null}
                  <tr className={css.previewTotalRow}>
                    <td>
                      <strong>A pagar HOY</strong>
                    </td>
                    <td className={css.previewAmount}>
                      <strong>
                        {formatMoney(preview.today.total, preview.today.currency)}
                      </strong>
                    </td>
                  </tr>
                </tbody>
              </table>

              <p className={css.previewNext}>
                Próxima factura:{' '}
                <strong>
                  {formatMoney(preview.nextRenewal.amount, preview.nextRenewal.currency)}
                </strong>{' '}
                el <strong>{formatPreviewDate(preview.nextRenewal.date)}</strong>
                {seatsExtra > 0 && preview.nextRenewal.seatsAmount ? (
                  <>
                    {' '}
                    (plan {formatMoney(preview.nextRenewal.planAmount, preview.nextRenewal.currency)}{' '}
                    + {seatsExtra} {seatsExtra === 1 ? 'seat' : 'seats'}{' '}
                    {formatMoney(preview.nextRenewal.seatsAmount, preview.nextRenewal.currency)})
                  </>
                ) : null}
                .
              </p>

              <p className={css.previewLegal}>
                Al confirmar aceptas que se emita el cargo adicional de hoy en tu
                método de pago registrado. El CFDI se emitirá manualmente mientras
                terminamos de configurar el PAC — nuestro equipo te lo hace llegar.
              </p>
            </>
          ) : null}

          <div className={css.upgradeConfirmButtons}>
            <button
              type="button"
              className={css.upgradeSecondary}
              onClick={backToSeats}
              disabled={busy}
            >
              ← Cambiar colaboradores
            </button>
            <button
              type="button"
              className={css.upgradeCta}
              onClick={submit}
              disabled={busy || !preview}
            >
              {busy
                ? 'Procesando…'
                : preview
                ? `Sí, cambiar a Empresarial por ${formatMoney(preview.today.total, preview.today.currency)}`
                : 'Cargando…'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

const SubscriptionPageComponent = () => {
  const config = useConfiguration();
  const intl = useIntl();
  const location = useLocation();
  const history = useHistory();
  const scrollingDisabled = useSelector(isScrollingDisabled);
  const currentUser = useSelector(state => state.user?.currentUser || null);

  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [checkoutLoading, setCheckoutLoading] = useState(null);
  const [banner, setBanner] = useState(null);
  // XOLOLO 2026-12-08 — selector de tier para que el seller pueda contratar
  // Empresarial directo desde SubscriptionPage (no solo Starter y después
  // upgrade). Defaultea a 'starter' por ser el plan recomendado.
  const [selectedTier, setSelectedTier] = useState('starter');
  const confirmedRef = useRef(false);

  // XOLOLO: seller casual no paga suscripción. El redirect va DESPUÉS de
  // los hooks para no romper rules-of-hooks; se evalúa al final antes
  // del render principal.
  const isCasual = !!currentUser?.id && getSellerMode(currentUser) === SELLER_MODES.CASUAL_RESELLER;

  const load = () => {
    setState(s => ({ ...s, status: 'loading' }));
    fetchJson(`${apiBaseUrl()}/api/seller-subscription`).then(
      d => setState({ status: 'ok', data: d, error: null }),
      e => setState({ status: 'error', data: null, error: e.message })
    );
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // XOLOLO: derivados del estado (declarados arriba porque los useEffect
  // y el render los referencian). Antes `const sub = state.data` vivía
  // justo antes del return y el useEffect de pendingSignupPlan lo listaba
  // en su array de deps → ReferenceError TDZ en cada render → página en
  // blanco. Fix 2026-11-03.
  const sub = state.data;
  const isActive = sub?.status === 'active';
  const statusLabel = sub?.status ? STATUS_LABELS[sub.status] : null;

  // XOLOLO fix post-reunión Mario (2026-11-06): startCheckout ahora
  // propaga tier ('starter'|'enterprise') al endpoint. El backend ya
  // lo soportaba desde E6 pero el frontend no lo mandaba — eso obligaba
  // al signup Empresarial a pasar por Starter + upgrade.
  // XOLOLO 2026-12-08 — intenta reusar la tarjeta guardada en "Formas
  // de pago" para evitar que Stripe pida tarjeta otra vez. Si no hay
  // ninguna guardada (404 no_saved_method) cae al Stripe Checkout
  // Session clásico.
  const startCheckout = async (planKey, tier = 'starter') => {
    const loadingKey = `${planKey}-${tier}`;
    setCheckoutLoading(loadingKey);
    try {
      // Path A — tarjeta guardada
      const res = await fetch(`${apiBaseUrl()}/api/subscribe-with-saved-card`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: planKey, tier }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 404 && data.error === 'no_saved_method') {
        // Path B — fallback a Stripe Checkout clásico
        const data2 = await postJson(
          `${apiBaseUrl()}/api/create-subscription-checkout`,
          { plan: planKey, tier }
        );
        window.location.href = data2.url;
        return;
      }

      if (!res.ok) {
        const msg =
          data.error === 'card_declined'
            ? `Tu tarjeta guardada fue rechazada (${data.code || 'error'}). Intenta con otra en el pago.`
            : data.hint || data.error || 'No pudimos iniciar la suscripción.';
        setBanner({ tone: 'error', text: msg });
        setCheckoutLoading(null);
        return;
      }

      if (data.status === 'requires_action') {
        // 3DS — confirmar con Stripe.js
        const stripeJs = await ensureStripeJs(config);
        if (!stripeJs) {
          setBanner({
            tone: 'error',
            text: 'No pudimos cargar Stripe para confirmar el pago.',
          });
          setCheckoutLoading(null);
          return;
        }
        const result = await stripeJs.confirmCardPayment(data.clientSecret);
        if (result.error) {
          setBanner({
            tone: 'error',
            text: `No pudimos confirmar el pago: ${result.error.message || 'error'}.`,
          });
          setCheckoutLoading(null);
          return;
        }
        // Éxito tras 3DS — sincroniza metadata en Sharetribe.
        await postJson(`${apiBaseUrl()}/api/seller-subscription`, {
          subscriptionId: data.subscriptionId,
        }).catch(() => null);
        setBanner({
          tone: 'success',
          text: '¡Suscripción activada! Ya puedes publicar en Xololo.',
        });
        setCheckoutLoading(null);
        load();
        return;
      }

      if (data.status === 'succeeded') {
        setBanner({
          tone: 'success',
          text: '¡Suscripción activada con tu tarjeta guardada!',
        });
        setCheckoutLoading(null);
        load();
        return;
      }

      // Caso raro — tratamos como error
      setBanner({
        tone: 'error',
        text: 'La suscripción quedó en estado incompleto. Contacta soporte.',
      });
      setCheckoutLoading(null);
    } catch (e) {
      setBanner({ tone: 'error', text: `No se pudo iniciar el pago: ${e.message}` });
      setCheckoutLoading(null);
    }
  };

  // XOLOLO /planes → signup → aquí: si hay un pendingSignupPlan guardado
  // en sessionStorage por AuthenticationPage, dispara el checkout del
  // plan correspondiente automáticamente al cargar la página. El seller
  // llega con el plan ya seleccionado y solo tiene que confirmar en
  // Stripe. Para Enterprise mostramos un banner en vez de autodisparar,
  // porque el flow requiere elegir seats extras.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (state.status !== 'ok' || !sub) return;
    if (sub.status === 'active') return; // ya tiene suscripción
    let pending = null;
    try {
      const raw = window.sessionStorage.getItem('xololoPendingSignupPlan');
      pending = raw ? JSON.parse(raw) : null;
    } catch (_) {
      /* ignore */
    }
    if (!pending?.planKey || !pending?.cycle) return;

    // Consume el valor para no re-disparar en re-mounts.
    try {
      window.sessionStorage.removeItem('xololoPendingSignupPlan');
    } catch (_) {}

    if (pending.planKey === 'starter') {
      // Dispara el checkout Starter directo con el ciclo elegido.
      startCheckout(pending.cycle, 'starter');
    } else if (pending.planKey === 'enterprise') {
      // XOLOLO fix post-reunión Mario (2026-11-06): antes aquí se
      // mostraba un banner pidiendo suscribirse primero a Starter y
      // luego upgradear. Ahora se dispara directo el checkout Empresarial
      // — el backend (create-subscription-checkout) ya soporta
      // tier='enterprise' desde E6.
      startCheckout(pending.cycle, 'enterprise');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.status, sub]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const checkout = params.get('checkout');
    const sessionId = params.get('session_id');

    if (checkout === 'canceled') {
      setBanner({
        tone: 'info',
        text: 'El pago se canceló — puedes intentarlo de nuevo cuando quieras.',
      });
      history.replace({ pathname: location.pathname });
      return;
    }

    if (checkout === 'success' && sessionId && !confirmedRef.current) {
      confirmedRef.current = true;
      postJson(`${apiBaseUrl()}/api/seller-subscription`, { sessionId }).then(
        () => {
          setBanner({
            tone: 'success',
            text: '¡Suscripción activada! Ya puedes publicar en Xololo.',
          });
          history.replace({ pathname: location.pathname });
          load();
        },
        e => {
          setBanner({
            tone: 'error',
            text: `No pudimos confirmar el pago automáticamente (${e.message}). Si Stripe ya te cobró, contáctanos.`,
          });
          history.replace({ pathname: location.pathname });
        }
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  const showManageListingsLink = showCreateListingLinkForUser(config, currentUser);
  const { showPayoutDetails, showPaymentMethods } = showPaymentDetailsForUser(config, currentUser);
  const accountSettingsNavProps = {
    currentPage: 'SubscriptionPage',
    showPaymentMethods,
    showPayoutDetails,
  };

  if (isCasual) {
    return <NamedRedirect name="ManageAccountPage" />;
  }

  return (
    <Page title="Suscripción" scrollingDisabled={scrollingDisabled}>
      <LayoutSideNavigation
        topbar={
          <>
            <TopbarContainer />
            <UserNav
              currentPage="SubscriptionPage"
              showManageListingsLink={showManageListingsLink}
            />
          </>
        }
        sideNav={null}
        useAccountSettingsNav
        accountSettingsNavProps={accountSettingsNavProps}
        footer={<FooterContainer />}
        intl={intl}
      >
        <div className={css.content}>
          <H3 as="h1">Suscripción</H3>
          <p className={css.intro}>
            Tu suscripción es lo que mantiene tu tienda y productos visibles en xololo.mx.
          </p>

          {banner ? (
            <p className={`${css.banner} ${css[`banner--${banner.tone}`]}`}>{banner.text}</p>
          ) : null}

          {state.status === 'loading' ? (
            <div className={css.loading}>
              <IconSpinner />
            </div>
          ) : state.status === 'error' ? (
            <p className={css.errorBox}>No pudimos cargar tu suscripción. {state.error}</p>
          ) : isActive ? (
            <>
              <div className={css.activeCard}>
                <div className={css.activeHead}>
                  <span>
                    Plan {sub.plan === 'annual' ? 'anual' : 'mensual'}
                    {' · '}
                    <strong>{TIER_LABEL[sub.tier] || TIER_LABEL.starter}</strong>
                    {sub.tier === 'enterprise' ? (
                      <span className={css.tierBadge}>🏢 Empresarial</span>
                    ) : null}
                  </span>
                  {statusLabel ? (
                    <span className={`${css.statusPill} ${css[`statusPill--${statusLabel.tone}`]}`}>
                      {statusLabel.text}
                    </span>
                  ) : null}
                </div>
                {sub.currentPeriodEnd ? (
                  <p className={css.activeDetail}>
                    {sub.cancelAtPeriodEnd
                      ? `Se pausa y no se renueva el ${formatDate(sub.currentPeriodEnd)}.`
                      : `Se renueva automáticamente el ${formatDate(sub.currentPeriodEnd)}.`}
                  </p>
                ) : null}
              </div>

              {sub.tier !== 'enterprise' ? (
                <UpgradeToEnterpriseCard
                  billing={sub.plan === 'annual' ? 'annual' : 'monthly'}
                  onDone={load}
                />
              ) : null}
            </>
          ) : (
            <>
              {/* XOLOLO 2026-12-08 — selector de tier: Starter | Empresarial.
                  El backend ya soporta tier='enterprise' en el signup
                  directo (fix post-reunión Mario 2026-11-06). */}
              <div
                role="radiogroup"
                aria-label="Nivel de plan"
                style={{
                  display: 'inline-flex',
                  gap: 4,
                  padding: 4,
                  background: '#f3f4f6',
                  borderRadius: 999,
                  margin: '0 0 20px',
                }}
              >
                {[
                  { key: 'starter', label: 'Starter' },
                  { key: 'enterprise', label: 'Empresarial' },
                ].map(t => (
                  <button
                    key={t.key}
                    type="button"
                    role="radio"
                    aria-checked={selectedTier === t.key}
                    onClick={() => setSelectedTier(t.key)}
                    style={{
                      padding: '8px 20px',
                      borderRadius: 999,
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: 14,
                      fontWeight: 600,
                      background: selectedTier === t.key ? '#ffffff' : 'transparent',
                      color: selectedTier === t.key ? '#111827' : '#6b7280',
                      boxShadow:
                        selectedTier === t.key
                          ? '0 1px 2px rgba(0,0,0,0.08), 0 1px 1px rgba(0,0,0,0.04)'
                          : 'none',
                    }}
                  >
                    {t.label}
                    {t.key === 'enterprise' ? (
                      <span style={{ marginLeft: 6, fontSize: 12 }}>🏢</span>
                    ) : null}
                  </button>
                ))}
              </div>
              <p
                style={{
                  margin: '0 0 16px',
                  fontSize: 13,
                  color: '#6b7280',
                  lineHeight: 1.5,
                }}
              >
                {selectedTier === 'enterprise'
                  ? 'Empresarial incluye 2 colaboradores con permisos granulares, bitácora del equipo, roles preset y panel Equipo. Ideal si ya tienes quién te ayude a operar.'
                  : 'Starter es el plan ideal para arrancar: tienda, catálogo, sello Verified y promoción Xololear. Puedes subir a Empresarial en cualquier momento.'}
              </p>
              <div className={css.planGrid}>
                {BILLING_PLANS.map(plan => (
                  <PlanCard
                    key={plan.key}
                    plan={plan}
                    tier={selectedTier}
                    onSubscribe={startCheckout}
                    loading={
                      checkoutLoading === `${plan.key}-${selectedTier}`
                    }
                  />
                ))}
              </div>
              {sub?.onboardingFeePaid ? (
                <p className={css.onboardingNoteOk}>
                  ✓ Ya pagaste tu cuota de onboarding anteriormente — no se te va a cobrar de nuevo,
                  sólo el plan que elijas.
                </p>
              ) : (
                <p className={css.onboardingNote}>
                  Ambos planes incluyen una cuota única de onboarding de {ONBOARDING_FEE_LABEL}{' '}
                  (hasta 3 horas de asesoría con un consultor Xololo) — se cobra junto con tu primer
                  pago, no se repite después.
                </p>
              )}
            </>
          )}
        </div>
      </LayoutSideNavigation>
    </Page>
  );
};

export default SubscriptionPageComponent;
