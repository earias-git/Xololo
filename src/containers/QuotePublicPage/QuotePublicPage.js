// XOLOLO 2026-12-07 — Feature "Enviar Presupuesto" PR 3 vista pública.
//
// Hoja membretada para el buyer. URL pública /presupuesto/:token.
// - Fetch GET /api/quotes/public/:token (marca viewed server-side).
// - Botón "Imprimir" (window.print()) con CSS print-friendly.
// - CTA "Aceptar y comprar":
//     · si user logged in → POST /api/quotes/accept/:token.
//     · si NO logged in → modal signup express inline (reusa auth.duck
//       signup() que ya crea user + login en Sharetribe).
//
// Cobro real (construir tx Sharetribe con lineItems + descuento) vive
// en PR 4. Este PR solo transita la quote a 'accepted'.

import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { useParams, useHistory } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Helmet } from 'react-helmet-async';

import { apiBaseUrl } from '../../util/api';
import { useConfiguration } from '../../context/configurationContext';
import { useRouteConfiguration } from '../../context/routeConfigurationContext';
import { createResourceLocatorString, findRouteByRouteName } from '../../util/routes';
import { createSlug } from '../../util/urlHelpers';
import { types as sdkTypes } from '../../util/sdkLoader';
import { isScrollingDisabled } from '../../ducks/ui.duck';
import { signup } from '../../ducks/auth.duck';
import { getListingsById } from '../../ducks/marketplaceData.duck';
import { initializeCardPaymentData } from '../../ducks/stripe.duck';
import { showListing } from '../ListingPage/ListingPage.duck';
import { Page, LayoutSingleColumn, IconSpinner } from '../../components';
import TopbarContainer from '../TopbarContainer/TopbarContainer';
import FooterContainer from '../FooterContainer/FooterContainer';
import xololoLogoPrint from '../../assets/xololo-logo-desktop.png';

const { UUID } = sdkTypes;

import css from './QuotePublicPage.module.css';

const formatMxn = subUnits => {
  const n = Number(subUnits) / 100;
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
  }).format(Number.isFinite(n) ? n : 0);
};

const formatDate = iso => {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-MX', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
};

const deliveryLabel = method => {
  switch (method) {
    case 'pickup':
      return 'Recoger con el vendedor';
    case 'localDelivery':
      return 'Entrega local';
    case 'skydropxCarrier':
      return 'Paquetería (Skydropx)';
    case 'freight':
      return 'Carga especializada / flete';
    default:
      return method;
  }
};

const computeLineTotals = quote => {
  // El shape de quote tiene items con snapshot.unitPriceSubUnits.
  // Si no hay snapshot (listing muy viejo), cae a 0 — PR 4 re-resuelve
  // el precio real contra el listing live al aceptar.
  let subtotal = 0;
  const lineTotals = quote.items.map(it => {
    const unit = Number(it.snapshot?.unitPriceSubUnits || 0);
    const qty = Math.max(1, Number(it.quantity) || 1);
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
  let generalDiscountAmount = 0;
  if (quote.generalDiscount?.kind === 'percentage' && quote.generalDiscount.value > 0) {
    generalDiscountAmount = Math.round(total * (Number(quote.generalDiscount.value) / 100));
    total = total - generalDiscountAmount;
  } else if (
    quote.generalDiscount?.kind === 'fixed_mxn_subunits' &&
    quote.generalDiscount.value > 0
  ) {
    generalDiscountAmount = Math.min(total, Number(quote.generalDiscount.value));
    total = total - generalDiscountAmount;
  }
  return { subtotal, total, lineTotals, generalDiscountAmount };
};

// ----------------------------------------------------------------------
// Signup express inline. Email + nombre + password + phone → signup()
// de auth.duck crea user y loguea. Al éxito, el componente cierra el
// modal y hace click en "aceptar" automáticamente.
// ----------------------------------------------------------------------
const SignupExpressModal = ({ onClose, onSuccess, initialEmail, initialName, initialPhone }) => {
  const dispatch = useDispatch();
  const [email, setEmail] = useState(initialEmail || '');
  const [name, setName] = useState(initialName || '');
  const [phone, setPhone] = useState(initialPhone || '');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const onSubmit = async e => {
    e.preventDefault();
    setError(null);
    if (!email || !password || password.length < 8) {
      setError('Email requerido y contraseña mínimo 8 caracteres.');
      return;
    }
    const [firstName, ...rest] = (name || '').trim().split(/\s+/);
    const lastName = rest.join(' ') || firstName || 'Buyer';
    setSubmitting(true);
    try {
      await dispatch(
        signup({
          email,
          password,
          firstName: firstName || 'Buyer',
          lastName,
          protectedData: phone ? { phoneNumber: phone } : {},
        })
      );
      onSuccess?.();
    } catch (err) {
      setError(
        err?.apiErrors?.[0]?.title ||
          err?.message ||
          'No pudimos crear tu cuenta. Revisa tu correo e intenta de nuevo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={css.signupOverlay} role="dialog" aria-modal="true">
      <form className={css.signupModal} onSubmit={onSubmit}>
        <h3>Crear cuenta para aceptar</h3>
        <p className={css.signupSubtitle}>
          Solo necesitamos tus datos básicos para poder procesar tu pedido y enviarte confirmación.
        </p>
        <label>
          Email *
          <input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
          />
        </label>
        <label>
          Nombre completo *
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            required
          />
        </label>
        <label>
          Teléfono (WhatsApp)
          <input
            type="tel"
            value={phone}
            onChange={e => setPhone(e.target.value)}
          />
        </label>
        <label>
          Contraseña * (mínimo 8 caracteres)
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            minLength={8}
            required
          />
        </label>
        {error ? <div className={css.signupError}>{error}</div> : null}
        <div className={css.signupActions}>
          <button type="button" className={css.signupCancel} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" disabled={submitting} className={css.signupSubmit}>
            {submitting ? 'Creando...' : 'Crear cuenta y aceptar'}
          </button>
        </div>
        {/* XOLOLO 2026-12-08 — opción para quien ya tiene cuenta.
            Redirige a /login con el ?from=/presupuesto/:token para
            que el flujo normal de Sharetribe regrese al mismo link
            una vez autenticado. */}
        <div className={css.signupAlreadyAccount}>
          ¿Ya tienes cuenta en Xololo?{' '}
          <a
            href={`/login?from=${encodeURIComponent(window.location.pathname)}`}
          >
            Inicia sesión
          </a>
        </div>
      </form>
    </div>
  );
};

// ----------------------------------------------------------------------
// QuotePublicPage
// ----------------------------------------------------------------------
const QuotePublicPage = () => {
  const { token } = useParams();
  const dispatch = useDispatch();
  const history = useHistory();
  const config = useConfiguration();
  const routes = useRouteConfiguration();
  const scrollingDisabled = useSelector(isScrollingDisabled);
  const currentUser = useSelector(state => state.user?.currentUser);
  const isLogged = !!currentUser?.id;

  const [quote, setQuote] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [accepting, setAccepting] = useState(false);
  const [showSignup, setShowSignup] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState(null);

  // XOLOLO 2026-12-10 — URL pública del presupuesto para "Confirmar
  // compra en:" + QR. En el PDF/print es la forma de que el buyer
  // regrese al presupuesto desde una hoja impresa o compartida.
  const publicQuoteUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/presupuesto/${token}`;
  }, [token]);

  useEffect(() => {
    if (!publicQuoteUrl) return;
    let cancelled = false;
    QRCode.toDataURL(publicQuoteUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 220,
      color: { dark: '#1a1a1a', light: '#ffffff' },
    })
      .then(url => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [publicQuoteUrl]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`${apiBaseUrl()}/api/quotes/public/${token}`, {
          credentials: 'include',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg =
            data.error === 'revoked'
              ? 'Este presupuesto fue revocado por el vendedor.'
              : data.error === 'not_found'
              ? 'No encontramos este presupuesto. Verifica el enlace.'
              : data.error || 'No pudimos cargar el presupuesto.';
          if (active) setError(msg);
        } else if (active) {
          setQuote(data.quote);
        }
      } catch (e) {
        if (active) setError(e.message || 'network_error');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const doAccept = async () => {
    setAccepting(true);
    try {
      const res = await fetch(`${apiBaseUrl()}/api/quotes/accept/${token}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(
          data.error === 'expired'
            ? 'El presupuesto expiró. Pide uno nuevo al vendedor.'
            : data.error === 'revoked'
            ? 'El vendedor revocó este presupuesto.'
            : data.error === 'already_accepted'
            ? 'Este presupuesto ya fue aceptado previamente.'
            : data.error === 'seller_cannot_accept_own_quote'
            ? 'Estás viendo este presupuesto como vendedor. Para aceptarlo, pídele al cliente que lo abra desde su cuenta.'
            : data.error || 'No pudimos aceptar el presupuesto.'
        );
        return;
      }

      // XOLOLO 2026-12-10 — El server devuelve checkoutUrl, pero navegar
      // con window.location.href es una recarga: CheckoutPage no tendría
      // listing en props (history.action='POP') y su handlePageData haría
      // NamedRedirect a ListingPage. Patrón correcto (mismo que CartPage):
      //   1. Hidratar el listing principal vía SDK en el store Redux.
      //   2. Dispatch CheckoutPage.setInitialValues con listing + orderData.
      //   3. history.push al CheckoutPage — history.action='PUSH'.
      // Así CheckoutPage lee listing de props y no redirige.
      if (!quote?.items?.[0]?.listingId) {
        alert('Presupuesto sin items válidos. Pide uno nuevo al vendedor.');
        return;
      }
      const primary = quote.items[0];
      const rest = quote.items.slice(1);
      const primaryUuid = new UUID(primary.listingId);

      try {
        await dispatch(showListing(primaryUuid, config));
      } catch (e) {
        // Si no cargamos el listing (listing borrado, acceso), fallback al
        // viejo redirect — mejor landing en ListingPage que quedarse pegado.
        if (data.checkoutUrl) window.location.href = data.checkoutUrl;
        return;
      }

      const listing = await new Promise(resolve => {
        dispatch((_, getState) => {
          const [l] = getListingsById(getState(), [primaryUuid]);
          resolve(l || null);
        });
      });
      if (!listing) {
        if (data.checkoutUrl) window.location.href = data.checkoutUrl;
        return;
      }

      const additionalCartItems = rest
        .filter(i => i?.listingId)
        .map(i => ({
          listingId: i.listingId,
          quantity: Math.max(1, Number(i.quantity) || 1),
          title: i.snapshot?.title || '',
          image: i.snapshot?.imageUrl || null,
        }));

      const xoloMethod = quote.delivery?.method;
      const derivedDeliveryMethod =
        xoloMethod === 'pickup'
          ? 'pickup'
          : xoloMethod
          ? 'shipping'
          : 'shipping';

      const initialValues = {
        listing,
        orderData: {
          quantity: Math.max(1, Number(primary.quantity) || 1),
          deliveryMethod: derivedDeliveryMethod,
          ...(xoloMethod ? { selectedShippingMethod: xoloMethod } : {}),
          ...(additionalCartItems.length > 0 ? { additionalCartItems } : {}),
          xololoQuoteToken: token,
        },
        confirmPaymentError: null,
      };

      const checkoutRoute = findRouteByRouteName('CheckoutPage', routes);
      const saveToSessionStorage = !currentUser;
      if (checkoutRoute?.setInitialValues) {
        dispatch(checkoutRoute.setInitialValues(initialValues, saveToSessionStorage));
      }
      dispatch(initializeCardPaymentData());

      const slug = createSlug(listing.attributes?.title || 'listing');
      history.push(
        createResourceLocatorString(
          'CheckoutPage',
          routes,
          { id: primary.listingId, slug },
          { quote: token }
        )
      );
    } finally {
      setAccepting(false);
    }
  };

  const handleAcceptClick = () => {
    if (isLogged) {
      doAccept();
      return;
    }
    // XOLOLO 2026-12-08 — si el buyer ya es user de Xololo (verificado
    // server-side al crear la quote) saltamos el signup y lo mandamos
    // directo a login prellenando el email. Al volver autenticado, el
    // flujo normal de Sharetribe regresa al mismo /presupuesto/:token
    // y el useEffect de currentUser dispara accept (ver TODO abajo —
    // por ahora el user vuelve y oprime "Aceptar y comprar" una vez).
    if (quote?.buyerMeta?.isExistingUser === true) {
      const email = encodeURIComponent(quote.buyerMeta?.email || '');
      const from = encodeURIComponent(window.location.pathname);
      window.location.href = `/login?from=${from}${email ? `&email=${email}` : ''}`;
      return;
    }
    setShowSignup(true);
  };

  // Al terminar signup express, auto-click aceptar.
  const onSignupSuccess = async () => {
    setShowSignup(false);
    // Esperar 1 tick a que la session cookie se asiente.
    setTimeout(() => doAccept(), 400);
  };

  const printHandler = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') window.print();
  };

  const renderBody = () => {
    if (loading) {
      return (
        <div className={css.center}>
          <IconSpinner />
        </div>
      );
    }
    if (error) {
      return (
        <div className={css.errorBox}>
          <h2>No pudimos cargar el presupuesto</h2>
          <p>{error}</p>
        </div>
      );
    }
    if (!quote) return null;

    const totals = computeLineTotals(quote);
    const seller = quote.legalSnapshot || {};
    const isExpired = quote.status === 'expired';
    const isAccepted = quote.status === 'accepted';
    const canAccept = !isExpired && !isAccepted && quote.status !== 'revoked';

    return (
      <article className={css.paper}>
        {/* Header: logo + razón social + dirección + validez */}
        <header className={css.header}>
          <div className={css.sellerBlock}>
            {seller.logoUrl ? (
              <img src={seller.logoUrl} alt={seller.displayName || 'Logo'} className={css.logo} />
            ) : null}
            <div>
              <div className={css.sellerName}>
                {seller.legalName || seller.displayName || 'Vendedor'}
              </div>
              {seller.rfc ? <div className={css.sellerLine}>RFC: {seller.rfc}</div> : null}
              {seller.address?.street ? (
                <div className={css.sellerLine}>
                  {seller.address.street}
                  {seller.address.city ? `, ${seller.address.city}` : ''}
                  {seller.address.state ? `, ${seller.address.state}` : ''}
                  {seller.address.postalCode ? ` C.P. ${seller.address.postalCode}` : ''}
                </div>
              ) : null}
              <div className={css.sellerLine}>
                {seller.phone ? `Tel: ${seller.phone}` : ''}
                {seller.email ? (seller.phone ? ' · ' : '') + seller.email : ''}
              </div>
            </div>
          </div>
          <div className={css.metaBlock}>
            <div className={css.metaTitle}>Presupuesto</div>
            <div className={css.metaLine}>
              Emitido: <strong>{formatDate(quote.createdAt)}</strong>
            </div>
            <div className={css.metaLine}>
              Válido hasta:{' '}
              <strong className={isExpired ? css.expired : ''}>
                {formatDate(quote.expiresAt)}
              </strong>
            </div>
            <div className={css.metaLine}>
              Folio: <span className={css.mono}>{quote.id.slice(0, 8).toUpperCase()}</span>
            </div>
            {isAccepted ? <div className={css.acceptedBadge}>Aceptado</div> : null}
            {isExpired ? <div className={css.expiredBadge}>Expirado</div> : null}
          </div>
        </header>

        {/* Buyer */}
        <section className={css.buyerSection}>
          <h3 className={css.sectionTitle}>Para</h3>
          <div>{quote.buyerMeta?.name || '—'}</div>
          {quote.buyerMeta?.company ? <div>{quote.buyerMeta.company}</div> : null}
          {quote.buyerMeta?.position ? (
            <div className={css.muted}>{quote.buyerMeta.position}</div>
          ) : null}
          {quote.buyerMeta?.email ? (
            <div className={css.muted}>{quote.buyerMeta.email}</div>
          ) : null}
          {quote.buyerMeta?.phone ? (
            <div className={css.muted}>{quote.buyerMeta.phone}</div>
          ) : null}
          {quote.buyerMeta?.razonSocial || quote.buyerMeta?.rfc ? (
            <div className={css.muted}>
              {quote.buyerMeta.razonSocial || ''}
              {quote.buyerMeta.rfc ? ` · RFC ${quote.buyerMeta.rfc}` : ''}
            </div>
          ) : null}
        </section>

        {/* Notas / intro */}
        {quote.notes ? (
          <section className={css.notes}>
            <p>{quote.notes}</p>
          </section>
        ) : null}

        {/* Items */}
        <section>
          <h3 className={css.sectionTitle}>Concepto</h3>
          <div className={css.itemsTableWrap}>
          <table className={css.itemsTable}>
            <thead>
              <tr>
                <th>Descripción</th>
                <th className={css.cellCenter}>Cantidad</th>
                <th className={css.cellRight}>Precio unidad</th>
                <th className={css.cellCenter}>Descuento</th>
                <th className={css.cellRight}>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {quote.items.map((it, idx) => {
                const title = it.snapshot?.title || `Producto ${it.listingId}`;
                const unit = Number(it.snapshot?.unitPriceSubUnits || 0);
                const d = it.itemDiscount;
                const discLabel = d
                  ? d.kind === 'percentage'
                    ? `-${d.value}%`
                    : `-${formatMxn(d.value)}`
                  : '';
                // XOLOLO 2026-12-08 — miniatura + link al listing. El
                // link abre en nueva pestaña para no perder el
                // presupuesto.
                const slug = it.snapshot?.slug || 'listing';
                const imageUrl = it.snapshot?.imageUrl;
                const listingHref = `/l/${slug}/${it.listingId}`;
                return (
                  <tr key={idx}>
                    <td>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                        {imageUrl ? (
                          <a
                            href={listingHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-print-hide-link
                          >
                            <img
                              src={imageUrl}
                              alt={title}
                              style={{
                                width: 56,
                                height: 56,
                                objectFit: 'cover',
                                borderRadius: 4,
                                border: '1px solid #e5e7eb',
                              }}
                            />
                          </a>
                        ) : null}
                        <div>
                          <a
                            href={listingHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: '#111827', textDecoration: 'none', fontWeight: 500 }}
                          >
                            {title}
                          </a>
                          <div style={{ fontSize: 11, color: '#6b7280' }}>
                            <a
                              href={listingHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: '#2563eb' }}
                            >
                              Ver producto →
                            </a>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className={css.cellRight}>{it.quantity}</td>
                    <td className={css.cellRight}>{formatMxn(unit)}</td>
                    <td className={css.cellRight}>{discLabel}</td>
                    <td className={css.cellRight}>{formatMxn(totals.lineTotals[idx] || 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </section>

        {/* Totales — incluye el envío en el Total final cuando el seller
            pactó un precio fijo (localDelivery/freight). Para Skydropx
            el envío se cotiza al checkout, así que mostramos "Total +
            envío por cotizar" como nota separada. */}
        {(() => {
          const shippingMethod = quote.delivery?.method;
          const shippingSub =
            shippingMethod === 'localDelivery' || shippingMethod === 'freight'
              ? Number(quote.delivery?.priceSubunits) || 0
              : 0;
          const shippingToQuote = shippingMethod === 'skydropxCarrier';
          const grandTotal = totals.total + shippingSub;
          return (
            <section className={css.totalsBlock}>
              <div className={css.totalsRow}>
                <span>Subtotal</span>
                <span>{formatMxn(totals.subtotal)}</span>
              </div>
              {totals.generalDiscountAmount > 0 ? (
                <div className={css.totalsRow}>
                  <span>Descuento general</span>
                  <span>-{formatMxn(totals.generalDiscountAmount)}</span>
                </div>
              ) : null}
              <div className={css.totalsRow}>
                <span>Envío ({deliveryLabel(shippingMethod)})</span>
                <span>
                  {shippingToQuote
                    ? 'Por cotizar'
                    : shippingSub > 0
                    ? formatMxn(shippingSub)
                    : 'Gratis'}
                </span>
              </div>
              <div className={`${css.totalsRow} ${css.totalsTotal}`}>
                <span>Total</span>
                <span>{formatMxn(grandTotal)}</span>
              </div>
              {shippingToQuote ? (
                <div className={css.deliveryNote}>
                  * El costo de paquetería se cotiza con tu dirección al pasar al checkout.
                </div>
              ) : null}
            </section>
          );
        })()}

        {/* XOLOLO 2026-12-08 — Condiciones del presupuesto. El bloque
            siempre renderiza la vigencia (ttlDays) aunque el seller no
            haya escrito condiciones adicionales. */}
        <section className={css.notes} style={{ marginTop: 16 }}>
          <h3 className={css.sectionTitle}>Condiciones</h3>
          {quote.conditions ? (
            <p style={{ whiteSpace: 'pre-line', margin: 0 }}>{quote.conditions}</p>
          ) : null}
          <p style={{ margin: quote.conditions ? '6px 0 0' : 0 }}>
            Vigencia: {quote.ttlDays} días (válido hasta {formatDate(quote.expiresAt)}).
          </p>
        </section>

        {/* XOLOLO 2026-12-10 — Link + QR para confirmar la compra desde
            el PDF o una hoja impresa. En pantalla se muestra compacto; en
            el print queda legible para escaneo. */}
        {canAccept && publicQuoteUrl ? (
          <section className={css.confirmBlock}>
            <div className={css.confirmText}>
              <h3 className={css.sectionTitle}>Confirmar compra en:</h3>
              <a
                href={publicQuoteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={css.confirmLink}
              >
                {publicQuoteUrl}
              </a>
              <p className={css.confirmHint}>
                Escanea el código o abre el enlace para aceptar y pagar.
              </p>
            </div>
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="QR del presupuesto" className={css.confirmQr} />
            ) : null}
          </section>
        ) : null}

        {/* Footer legal */}
        <footer className={css.footer}>
          <div className={css.footerLegal}>
            <div>
              <strong>{seller.legalName || seller.displayName}</strong>
              {seller.rfc ? ` · RFC ${seller.rfc}` : ''}
            </div>
            {seller.address?.street ? (
              <div>
                {seller.address.street}
                {seller.address.city ? `, ${seller.address.city}` : ''}
                {seller.address.state ? `, ${seller.address.state}` : ''}
              </div>
            ) : null}
          </div>
          <div className={css.footerXololo}>🛡️ Xololo compra segura · xololo.mx</div>
        </footer>

        {/* XOLOLO 2026-12-10 — Bloque de marca solo para la impresión.
            En pantalla queda oculto; en el PDF reemplaza al footer global
            del sitio con un cierre compacto (logo + tagline). */}
        <div className={css.printBrand} aria-hidden="true">
          <img src={xololoLogoPrint} alt="" className={css.printBrandLogo} />
          <p className={css.printBrandTagline}>
            Compra con confianza. Vende con seguridad. El marketplace mexicano donde tu dinero se
            libera solo cuando recibes lo acordado.
          </p>
        </div>

        {/* Acciones (no se imprimen) */}
        <div className={css.actions} data-print-hide>
          <button type="button" onClick={printHandler} className={css.actionBtn}>
            Imprimir / Guardar PDF
          </button>
          {canAccept ? (
            <button
              type="button"
              onClick={handleAcceptClick}
              disabled={accepting}
              className={css.actionBtnPrimary}
            >
              {accepting
                ? 'Procesando...'
                : !isLogged && quote.buyerMeta?.isExistingUser === true
                ? 'Iniciar sesión y aceptar'
                : 'Aceptar y comprar'}
            </button>
          ) : null}
        </div>
      </article>
    );
  };

  // XOLOLO 2026-12-08 — og tags dinámicas para que el preview de
  // WhatsApp/Messenger distinga presupuestos cuando el seller envía
  // varios al mismo buyer. El folio real sale del quote cuando cargó;
  // mientras tanto usamos un prefijo del token (único por presupuesto).
  const folio = quote?.id
    ? quote.id.slice(0, 8).toUpperCase()
    : (token || '').slice(0, 8).toUpperCase();
  const sellerName = quote?.legalSnapshot?.legalName || quote?.legalSnapshot?.displayName || '';
  const previewTitle = sellerName
    ? `Presupuesto #${folio} · ${sellerName}`
    : `Presupuesto Xololo #${folio}`;
  const previewDesc = quote?.buyerMeta?.name
    ? `Presupuesto para ${quote.buyerMeta.name}. Revisa, acepta y procede al pago.`
    : 'Revisa tu presupuesto, acepta y procede al pago seguro con Xololo.';
  return (
    <Page title={previewTitle} scrollingDisabled={scrollingDisabled}>
      <Helmet>
        <meta name="robots" content="noindex,nofollow" />
        <meta property="og:title" content={previewTitle} />
        <meta property="og:description" content={previewDesc} />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary" />
        <meta name="twitter:title" content={previewTitle} />
        <meta name="twitter:description" content={previewDesc} />
      </Helmet>
      <LayoutSingleColumn
        topbar={<TopbarContainer />}
        footer={<FooterContainer />}
      >
        <div className={css.pageRoot}>{renderBody()}</div>
      </LayoutSingleColumn>
      {showSignup ? (
        <SignupExpressModal
          initialEmail={quote?.buyerMeta?.email}
          initialName={quote?.buyerMeta?.name}
          initialPhone={quote?.buyerMeta?.phone}
          onClose={() => setShowSignup(false)}
          onSuccess={onSignupSuccess}
        />
      ) : null}
    </Page>
  );
};

export default QuotePublicPage;
