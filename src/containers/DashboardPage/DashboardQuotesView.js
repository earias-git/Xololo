// XOLOLO 2026-12-07 — Feature "Enviar Presupuesto" PR 2 UI seller.
//
// Vista del Dashboard que permite al seller:
//   - Ver sus presupuestos (lista con status + fecha + total).
//   - Crear uno nuevo (botón → abre wizard inline).
//   - Enviar por WhatsApp/Email/Copiar URL.
//   - Revocar uno activo.
//
// PR 1 ya entregó el backbone server: POST/GET /api/quotes/*. Aquí
// armamos solo la UI.

import React, { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';

import { apiBaseUrl } from '../../util/api';
import { IconSpinner } from '../../components';
import { getSellerMode, SELLER_MODES } from '../../util/xololoSellerMode';
import { canPublishListings } from '../../util/xololoCanPublish';

import QuoteWizard from './QuoteWizard';
import css from './DashboardPage.module.css';

const fetchQuotes = async () => {
  const res = await fetch(`${apiBaseUrl()}/api/quotes/mine?limit=50`, {
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'fetch_failed');
  return data.items || [];
};

const revokeQuote = async id => {
  const res = await fetch(`${apiBaseUrl()}/api/quotes/revoke`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) throw new Error('revoke_failed');
};

const formatDate = iso => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
};

const statusLabel = s => {
  switch (s) {
    case 'draft':
      return { label: 'Borrador', color: '#6b7280' };
    case 'sent':
      return { label: 'Enviado', color: '#2563eb' };
    case 'viewed':
      return { label: 'Visto', color: '#7c3aed' };
    case 'accepted':
      return { label: 'Aceptado', color: '#059669' };
    case 'expired':
      return { label: 'Expirado', color: '#9ca3af' };
    case 'revoked':
      return { label: 'Revocado', color: '#dc2626' };
    default:
      return { label: s, color: '#374151' };
  }
};

const copyToClipboard = async text => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

const buildPublicUrl = token => `${window.location.origin}/presupuesto/${token}`;

const whatsappUrl = (phone, text) => {
  const cleanPhone = String(phone || '').replace(/[^\d]/g, '');
  if (!cleanPhone) return null;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
};

const QuoteRow = ({ quote, onRevoke, onEdit }) => {
  const stat = statusLabel(quote.status);
  const [copied, setCopied] = useState(false);
  const url = buildPublicUrl(quote.token);
  // XOLOLO 2026-12-08 — folio corto para distinguir presupuestos cuando
  // el seller envía varios al mismo buyer.
  const folio = (quote.id || '').slice(0, 8).toUpperCase();
  const buyerFirst = (quote.buyerMeta?.name || '').split(/\s+/)[0] || '';
  const greetingLine = quote.notes
    ? quote.notes.trim()
    : `Hola${buyerFirst ? ' ' + buyerFirst : ''}, te comparto el presupuesto que preparamos.`;
  // Texto corto para WhatsApp (una línea, no satura)
  const waText = `${greetingLine}\n\nPresupuesto #${folio}\n${url}`;
  // Texto rico para email (saludo + presupuesto + link).
  const emailBody = `${greetingLine}\n\nPuedes ver y aceptar tu presupuesto #${folio} aquí:\n${url}\n\nCualquier duda, responde este correo.\n\nSaludos.`;
  const emailSubject = `Tu presupuesto Xololo #${folio}`;
  const waLink = whatsappUrl(quote.buyerMeta?.phone, waText);
  return (
    <tr>
      <td className={css.quoteCell}>
        <strong>{quote.buyerMeta?.name || '—'}</strong>
        {quote.buyerMeta?.company ? (
          <div className={css.quoteCellSub}>{quote.buyerMeta.company}</div>
        ) : null}
      </td>
      <td className={css.quoteCell}>{formatDate(quote.createdAt)}</td>
      <td className={css.quoteCell}>
        <span style={{ color: stat.color, fontWeight: 600 }}>{stat.label}</span>
      </td>
      <td className={css.quoteCell}>{formatDate(quote.expiresAt)}</td>
      <td className={css.quoteCell}>
        <div className={css.quoteActions}>
          {waLink ? (
            <a href={waLink} target="_blank" rel="noopener noreferrer" className={css.quoteBtn}>
              WhatsApp
            </a>
          ) : null}
          {quote.buyerMeta?.email ? (
            <button
              type="button"
              className={css.quoteBtn}
              onClick={async () => {
                // XOLOLO 2026-12-08 — dispara el send-email server-side:
                // Resend envía la hoja membretada en HTML al buyer.
                // Fallback a mailto si Resend falla o no está configurado.
                try {
                  const res = await fetch(`${apiBaseUrl()}/api/quotes/send-email`, {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: quote.id }),
                  });
                  const data = await res.json().catch(() => ({}));
                  if (res.ok && data.sent) {
                    alert(`Email enviado a ${data.sentTo}`);
                    return;
                  }
                  if (res.ok && !data.sent) {
                    // log_only — fallback mailto para que el seller pueda mandar
                    window.location.href = `mailto:${quote.buyerMeta.email}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
                    return;
                  }
                  alert(data.error || 'No pudimos enviar el email. Inténtalo con tu cliente de correo.');
                } catch {
                  window.location.href = `mailto:${quote.buyerMeta.email}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
                }
              }}
            >
              Email
            </button>
          ) : null}
          <button
            type="button"
            className={css.quoteBtn}
            onClick={async () => {
              const ok = await copyToClipboard(url);
              if (ok) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }
            }}
          >
            {copied ? '¡Copiado!' : 'Copiar URL'}
          </button>
          {quote.status === 'draft' ||
          quote.status === 'sent' ||
          quote.status === 'viewed' ? (
            <button
              type="button"
              className={css.quoteBtn}
              onClick={() => onEdit(quote)}
            >
              Editar
            </button>
          ) : null}
          {quote.status !== 'accepted' && quote.status !== 'revoked' ? (
            <button
              type="button"
              className={`${css.quoteBtn} ${css.quoteBtnDanger}`}
              onClick={() => onRevoke(quote.id)}
            >
              Revocar
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );
};

const DashboardQuotesView = () => {
  const currentUser = useSelector(state => state.user?.currentUser);
  const [quotes, setQuotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingQuote, setEditingQuote] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await fetchQuotes();
      setQuotes(items);
    } catch (e) {
      setError(e.message || 'fetch_failed');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  // Gate visual: casual_reseller o sin plan activo → solo mensaje.
  const sellerMode = getSellerMode(currentUser);
  const subscription =
    currentUser?.attributes?.profile?.metadata?.xololoSubscription ||
    currentUser?.attributes?.profile?.publicData?.xololoSubscription ||
    null;
  const planGate = canPublishListings(currentUser, subscription);
  const isCasual = sellerMode === SELLER_MODES.CASUAL_RESELLER;
  if (isCasual) {
    return (
      <div className={css.quotesGate}>
        <h2>Función no disponible en modo casual</h2>
        <p>
          Enviar presupuestos es parte del plan Negocio (Starter o Empresarial). Como vendedor
          casual, tu flujo es la venta directa de bienes usados — no hay presupuesto formal.
        </p>
      </div>
    );
  }
  if (!planGate.allowed) {
    return (
      <div className={css.quotesGate}>
        <h2>Activa tu plan para enviar presupuestos</h2>
        <p>
          Esta función requiere una suscripción activa (Starter o Empresarial).{' '}
          <a href="/account/subscription">Activa tu plan →</a>
        </p>
      </div>
    );
  }

  return (
    <div className={css.quotesRoot}>
      <header className={css.quotesHeader}>
        <div>
          <h2 className={css.quotesTitle}>Enviar presupuesto</h2>
          <p className={css.quotesSub}>
            Arma un carrito preparado para un cliente específico. Se genera un link único que
            puedes enviar por WhatsApp, email o compartir. El cliente revisa el presupuesto en una
            hoja membretada con tus datos y acepta para proceder al pago.
          </p>
        </div>
        <button
          type="button"
          className={css.quotesNewBtn}
          onClick={() => setWizardOpen(true)}
        >
          + Nuevo presupuesto
        </button>
      </header>

      {wizardOpen || editingQuote ? (
        <QuoteWizard
          existingQuote={editingQuote}
          onClose={() => {
            setWizardOpen(false);
            setEditingQuote(null);
          }}
          onCreated={async () => {
            setWizardOpen(false);
            setEditingQuote(null);
            await load();
          }}
        />
      ) : null}

      {loading ? (
        <div className={css.quotesLoading}>
          <IconSpinner />
        </div>
      ) : error ? (
        <div className={css.quotesError}>No pudimos cargar tus presupuestos. Intenta recargar.</div>
      ) : quotes.length === 0 ? (
        <div className={css.quotesEmpty}>
          Aún no tienes presupuestos. Haz click en <strong>+ Nuevo presupuesto</strong> para armar
          el primero.
        </div>
      ) : (
        <table className={css.quotesTable}>
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Creado</th>
              <th>Estado</th>
              <th>Vence</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {quotes.map(q => (
              <QuoteRow
                key={q.id}
                quote={q}
                onEdit={q2 => setEditingQuote(q2)}
                onRevoke={async id => {
                  if (!window.confirm('¿Revocar este presupuesto? El link dejará de funcionar.'))
                    return;
                  try {
                    await revokeQuote(id);
                    await load();
                  } catch {
                    /* ignore */
                  }
                }}
              />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

export default DashboardQuotesView;
