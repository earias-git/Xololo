import React, { useCallback, useEffect, useState } from 'react';

import { apiBaseUrl } from '../../util/api';
import CommissionsPanel from './CommissionsPanel';
import CommissionsCyclePanel from './CommissionsCyclePanel';
import PortfolioTransferHistoryPanel from './PortfolioTransferHistoryPanel';

import css from './OpsConsolePage.module.css';

// XOLOLO 2026-12-10 — Xololo CRM PR 2 — vista /ops/contact.
//
// Dos tabs:
//   · Tickets abiertos — lista de ContactTicket en status=open. Click
//     muestra el detalle + botón "cerrar". Mailto "responder al interesado"
//     como acción principal (hasta que PR 5 traiga inbound parse).
//   · Consultores — CRUD ligero: agrega/edita user Xololo como consultor
//     con especialidades (states / communities / topics). PR 3 usa estos
//     para enrutar automáticamente.

const api = async (path, opts = {}) => {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method: opts.method || 'GET',
    credentials: 'include',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
};

const TOPIC_LABELS = {
  presentacion_xololo: 'Presentación Xololo',
  publicar_producto: 'Publicar producto',
  configurar_tienda: 'Configurar tienda',
  onboarding: 'Onboarding',
  envios: 'Envíos',
  pagos: 'Cobros / pagos',
  comprar_seguro: 'Comprar seguro',
  comunidad_opf: 'Comunidad OPF',
  reportar_problema: 'Reportar problema',
  otro: 'Otro',
};

const MX_STATES = [
  'Aguascalientes', 'Baja California', 'Baja California Sur', 'Campeche', 'Chiapas',
  'Chihuahua', 'Ciudad de México', 'Coahuila', 'Colima', 'Durango',
  'Estado de México', 'Guanajuato', 'Guerrero', 'Hidalgo', 'Jalisco',
  'Michoacán', 'Morelos', 'Nayarit', 'Nuevo León', 'Oaxaca',
  'Puebla', 'Querétaro', 'Quintana Roo', 'San Luis Potosí', 'Sinaloa',
  'Sonora', 'Tabasco', 'Tamaulipas', 'Tlaxcala', 'Veracruz',
  'Yucatán', 'Zacatecas',
];

const COMMUNITIES = [
  { value: 'opf', label: 'OPF – Sector Verde' },
];

const TOPICS_FOR_SPEC = Object.entries(TOPIC_LABELS).map(([value, label]) => ({ value, label }));

const timeAgo = iso => {
  if (!iso) return '—';
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60000);
  if (min < 60) return `hace ${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h}h`;
  const d = Math.floor(h / 24);
  return `hace ${d}d`;
};

const folio = id => (id || '').slice(0, 8).toUpperCase();

// ---------------------------------------------------------------------
// Tickets tab
// ---------------------------------------------------------------------

const ASSIGN_REASON_LABEL = {
  stickiness_user: 'Mismo seller (pide soporte)',
  history: 'Historial (mismo cliente que antes)',
  community: 'Comunidad',
  state: 'Estado',
  topic: 'Tema',
  fallback: 'Fallback nacional',
  manual: 'Manual (OPS)',
  no_match: 'Sin match',
  no_active_consultants: 'No hay consultores activos',
};

const TicketsTab = () => {
  const [state, setState] = useState({ loading: true, items: [], error: null });
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState({ loading: false, ticket: null, error: null });
  const [closing, setClosing] = useState(false);
  const [consultantPool, setConsultantPool] = useState([]);
  const [assigning, setAssigning] = useState(false);
  const [assignPick, setAssignPick] = useState('');
  const [resolveOpen, setResolveOpen] = useState(false);

  const load = useCallback(() => {
    setState({ loading: true, items: [], error: null });
    api('/api/admin/contact/open').then(
      r => {
        if (!r.ok) {
          setState({ loading: false, items: [], error: r.data?.error || 'load_failed' });
          return;
        }
        setState({ loading: false, items: r.data.items || [], error: null });
      },
      e => setState({ loading: false, items: [], error: e.message })
    );
  }, []);

  useEffect(() => {
    load();
    // Pool de consultores activos para el selector de asignación manual.
    api('/api/admin/consultants?active=true').then(r => {
      if (r.ok) setConsultantPool(r.data.items || []);
    });
  }, [load]);

  useEffect(() => {
    if (!selectedId) {
      setDetail({ loading: false, ticket: null, error: null });
      setAssignPick('');
      return;
    }
    setDetail({ loading: true, ticket: null, error: null });
    api(`/api/admin/contact/${selectedId}`).then(
      r => {
        if (!r.ok) {
          setDetail({ loading: false, ticket: null, error: r.data?.error || 'load_failed' });
          return;
        }
        setDetail({ loading: false, ticket: r.data.ticket, error: null });
        setAssignPick(r.data.ticket?.assignedTo?.userId || '');
      },
      e => setDetail({ loading: false, ticket: null, error: e.message })
    );
  }, [selectedId]);

  const reload = useCallback(() => {
    load();
    if (selectedId) {
      api(`/api/admin/contact/${selectedId}`).then(r => {
        if (r.ok) setDetail({ loading: false, ticket: r.data.ticket, error: null });
      });
    }
  }, [load, selectedId]);

  const assignManual = async () => {
    if (!detail.ticket || !assignPick) return;
    setAssigning(true);
    const r = await api(`/api/admin/contact/${detail.ticket.id}/assign`, {
      method: 'POST',
      body: { consultantUserId: assignPick },
    });
    setAssigning(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos asignar');
      return;
    }
    reload();
  };

  const runAuto = async () => {
    if (!detail.ticket) return;
    setAssigning(true);
    const r = await api(`/api/admin/contact/${detail.ticket.id}/assign`, {
      method: 'POST',
      body: { runAuto: true },
    });
    setAssigning(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos correr el motor');
      return;
    }
    if (!r.data?.assignedTo) {
      alert(`El motor no encontró match. Razón: ${r.data?.reason || 'no_match'}`);
    }
    reload();
  };

  const closeTicket = async () => {
    if (!detail.ticket) return;
    if (!window.confirm(`¿Cerrar el ticket ${folio(detail.ticket.id)}?`)) return;
    setClosing(true);
    const r = await api(`/api/admin/contact/${detail.ticket.id}/close`, {
      method: 'POST',
      body: { reason: '' },
    });
    setClosing(false);
    if (!r.ok) {
      alert('No pudimos cerrar el ticket');
      return;
    }
    setSelectedId(null);
    load();
  };

  // XOLOLO 2026-12-15 — PR 16a: resolver con rating 5★ + notas. Abre
  // modal; al confirmar llama /resolve con body={rating,notes}.
  const resolveTicket = async ({ rating, notes }) => {
    if (!detail.ticket) return { ok: false };
    const r = await api(`/api/admin/contact/${detail.ticket.id}/resolve`, {
      method: 'POST',
      body: { rating, notes },
    });
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos resolver el ticket');
      return { ok: false };
    }
    setSelectedId(null);
    load();
    return { ok: true };
  };

  if (state.loading) return <p>Cargando tickets…</p>;
  if (state.error) return <p style={{ color: '#991b1b' }}>Error: {state.error}</p>;
  if (!state.items.length)
    return <p style={{ color: '#6b7280' }}>No hay tickets abiertos. Cuando un interesado llene /contacto aparecerán aquí.</p>;

  return (
    <div
      style={{
        display: 'grid',
        // XOLOLO 2026-12-14: auto-fit colapsa a 1 col en mobile.
        gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
        gap: 20,
      }}
    >
      {/* Lista */}
      <div>
        <div style={{ marginBottom: 8, fontSize: 12, color: '#6b7280' }}>
          {state.items.length} ticket{state.items.length === 1 ? '' : 's'} abierto{state.items.length === 1 ? '' : 's'}
          <button
            type="button"
            onClick={load}
            style={{
              marginLeft: 8,
              padding: '2px 8px',
              fontSize: 11,
              background: '#f3f4f6',
              border: '1px solid #e5e7eb',
              borderRadius: 4,
              cursor: 'pointer',
            }}
          >
            Refrescar
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {state.items.map(t => (
            <button
              type="button"
              key={t.id}
              onClick={() => setSelectedId(t.id)}
              style={{
                textAlign: 'left',
                padding: '12px 14px',
                background: selectedId === t.id ? '#eef2ff' : '#fff',
                border: `1px solid ${selectedId === t.id ? '#6366f1' : '#e5e7eb'}`,
                borderRadius: 8,
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 14 }}>{t.requester?.name || '—'}</strong>
                  {/* XOLOLO 2026-12-15 — PR 16a: mini badge seller */}
                  {t.linkedSeller?.userId ? (
                    <span
                      title={`Seller existente${t.linkedSeller.displayName ? ` · ${t.linkedSeller.displayName}` : ''}`}
                      style={{
                        padding: '1px 6px',
                        background: t.linkedSeller.sellerMode === 'casual_reseller' ? '#fef3c7' : '#dbeafe',
                        color: t.linkedSeller.sellerMode === 'casual_reseller' ? '#92400e' : '#1e40af',
                        borderRadius: 3,
                        fontSize: 9,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: 0.3,
                      }}
                    >
                      {t.linkedSeller.verified ? '✓ ' : ''}
                      {t.linkedSeller.sellerMode === 'casual_reseller' ? 'Casual' : 'Seller'}
                    </span>
                  ) : null}
                </div>
                <span style={{ fontSize: 11, color: '#6b7280' }}>{timeAgo(t.createdAt)}</span>
              </div>
              <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                {t.requester?.email} · {t.context?.state || 'sin estado'} · {TOPIC_LABELS[t.context?.topic] || t.context?.topic || 'otro'}
              </div>
              <div
                style={{
                  marginTop: 6,
                  fontSize: 13,
                  color: '#374151',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {t.message}
              </div>
              {t.assignedTo ? (
                <div style={{ marginTop: 6, fontSize: 11, color: '#4f46e5' }}>
                  → {t.assignedTo.name || t.assignedTo.email} <span style={{ color: '#9ca3af' }}>({ASSIGN_REASON_LABEL[t.assignedTo.reason] || t.assignedTo.reason})</span>
                </div>
              ) : (
                <div style={{ marginTop: 6, fontSize: 11, color: '#d97706' }}>
                  Sin asignar
                </div>
              )}
              {t.context?.wantsConsultant ? (
                <div style={{ marginTop: 4, fontSize: 10, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: 0.3 }}>
                  {(() => {
                    const prefs = Array.isArray(t.context?.contactPreferences)
                      ? t.context.contactPreferences
                      : [];
                    const labels = { call: '📞 Llamada', video: '🎥 Video', inperson: '🤝 Presencial' };
                    if (prefs.length === 0) return 'Pidió contacto';
                    return prefs.map(p => labels[p] || p).join(' · ');
                  })()}
                </div>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* Detalle */}
      <div>
        {!selectedId ? (
          <p style={{ color: '#9ca3af' }}>Elige un ticket para ver el detalle</p>
        ) : detail.loading ? (
          <p>Cargando…</p>
        ) : detail.error ? (
          <p style={{ color: '#991b1b' }}>{detail.error}</p>
        ) : detail.ticket ? (
          <div
            style={{
              padding: 16,
              background: '#fff',
              border: '1px solid #e5e7eb',
              borderRadius: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10, gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong>Folio {folio(detail.ticket.id)}</strong>
                {/* XOLOLO 2026-12-15 — PR 16a: badge seller si matcheo con Sharetribe */}
                {detail.ticket.linkedSeller?.userId ? (
                  <a
                    href={`/ops/users?user=${encodeURIComponent(detail.ticket.linkedSeller.userId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Abrir 360 de ${detail.ticket.linkedSeller.displayName || 'este seller'}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '3px 8px',
                      background: detail.ticket.linkedSeller.sellerMode === 'casual_reseller' ? '#fef3c7' : '#dbeafe',
                      color: detail.ticket.linkedSeller.sellerMode === 'casual_reseller' ? '#92400e' : '#1e40af',
                      border: `1px solid ${detail.ticket.linkedSeller.sellerMode === 'casual_reseller' ? '#fcd34d' : '#93c5fd'}`,
                      borderRadius: 4,
                      fontSize: 11,
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: 0.3,
                      textDecoration: 'none',
                    }}
                  >
                    {detail.ticket.linkedSeller.verified ? '✓ ' : ''}
                    {detail.ticket.linkedSeller.sellerMode === 'casual_reseller' ? 'Casual' : 'Seller'}
                    {detail.ticket.linkedSeller.subscription?.tier
                      ? ` · ${detail.ticket.linkedSeller.subscription.tier}`
                      : ''}
                    <span style={{ fontSize: 10, opacity: 0.7 }}>↗</span>
                  </a>
                ) : null}
                {detail.ticket.status === 'resolved' ? (
                  <span
                    style={{
                      padding: '3px 8px',
                      background: '#dcfce7',
                      color: '#166534',
                      border: '1px solid #86efac',
                      borderRadius: 4,
                      fontSize: 11,
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: 0.3,
                    }}
                  >
                    ✓ Resuelto
                    {detail.ticket.resolution?.rating
                      ? ` · ${'★'.repeat(detail.ticket.resolution.rating)}${'☆'.repeat(5 - detail.ticket.resolution.rating)}`
                      : ''}
                  </span>
                ) : null}
              </div>
              <span style={{ fontSize: 12, color: '#6b7280' }}>{timeAgo(detail.ticket.createdAt)}</span>
            </div>
            <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px', fontSize: 13, margin: 0 }}>
              <dt style={{ color: '#6b7280' }}>Nombre</dt>
              <dd style={{ margin: 0 }}>{detail.ticket.requester?.name || '—'}</dd>
              <dt style={{ color: '#6b7280' }}>Email</dt>
              <dd style={{ margin: 0 }}>
                <a href={`mailto:${detail.ticket.requester?.email}?subject=Xololo%20%E2%80%94%20Folio%20${folio(detail.ticket.id)}`}>
                  {detail.ticket.requester?.email}
                </a>
              </dd>
              <dt style={{ color: '#6b7280' }}>Teléfono</dt>
              <dd style={{ margin: 0 }}>{detail.ticket.requester?.phone || '—'}</dd>
              <dt style={{ color: '#6b7280' }}>Estado</dt>
              <dd style={{ margin: 0 }}>{detail.ticket.context?.state || '—'}</dd>
              <dt style={{ color: '#6b7280' }}>Tema</dt>
              <dd style={{ margin: 0 }}>
                {TOPIC_LABELS[detail.ticket.context?.topic] || detail.ticket.context?.topic || 'otro'}
              </dd>
            </dl>
            <div style={{ marginTop: 12, fontSize: 13, whiteSpace: 'pre-wrap', color: '#111827' }}>
              {detail.ticket.message}
            </div>

            {/* XOLOLO 2026-12-11 — PR 10: badge si el prospecto convirtió en seller */}
            {detail.ticket.convertedToSellerId ? (
              <div
                style={{
                  marginTop: 14,
                  padding: 10,
                  background: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  borderRadius: 6,
                  fontSize: 13,
                }}
              >
                <div style={{ fontSize: 11, color: '#047857', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 }}>
                  ✓ Convertido en seller
                </div>
                <div>
                  Seller ID <code style={{ fontSize: 12, color: '#065f46' }}>{detail.ticket.convertedToSellerId}</code>
                </div>
                {detail.ticket.convertedAt ? (
                  <div style={{ fontSize: 11, color: '#6b7280', marginTop: 2 }}>
                    Linkeado {new Date(detail.ticket.convertedAt).toLocaleString('es-MX')}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* XOLOLO 2026-12-11 — PR 6: booking del scheduler Xololo */}
            {detail.ticket.booking?.status === 'confirmed' ? (
              <div
                style={{
                  marginTop: 14,
                  padding: 10,
                  background: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  borderRadius: 6,
                  fontSize: 13,
                }}
              >
                <div style={{ fontSize: 11, color: '#047857', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 }}>
                  Videollamada agendada
                </div>
                <div style={{ fontWeight: 600, color: '#111827' }}>
                  {new Date(detail.ticket.booking.scheduledAtUtc).toLocaleString('es-MX', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: detail.ticket.booking.timezone || 'America/Mexico_City',
                  })} hrs
                </div>
                <div style={{ fontSize: 12, color: '#374151' }}>
                  {detail.ticket.booking.durationMinutes || 30} min · con{' '}
                  {detail.ticket.booking.consultantName || detail.ticket.booking.consultantEmail}
                </div>
              </div>
            ) : detail.ticket.context?.wantsConsultant ? (
              (() => {
                const prefs = Array.isArray(detail.ticket.context?.contactPreferences)
                  ? detail.ticket.context.contactPreferences
                  : [];
                const labels = { call: '📞 Llamada telefónica', video: '🎥 Videollamada', inperson: '🤝 Reunión presencial' };
                const prefsHuman = prefs.length > 0
                  ? prefs.map(p => labels[p] || p).join(' · ')
                  : '🎥 Videollamada (default)';
                const hasVideo = prefs.length === 0 || prefs.includes('video');
                const nonVideo = prefs.filter(p => p !== 'video');
                return (
                  <div
                    style={{
                      marginTop: 14,
                      padding: 10,
                      background: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      borderRadius: 6,
                      fontSize: 13,
                    }}
                  >
                    <div style={{ fontSize: 11, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 }}>
                      Consultoría solicitada
                    </div>
                    <div style={{ fontWeight: 600, color: '#111827', marginBottom: 6 }}>
                      Modalidad(es): {prefsHuman}
                    </div>
                    {hasVideo ? (
                      <div style={{ color: '#374151' }}>
                        → Le enviamos el link del scheduler Xololo. Aún no agenda.
                      </div>
                    ) : null}
                    {nonVideo.length > 0 ? (
                      <div style={{ color: '#374151', marginTop: 4 }}>
                        → Consultor debe contactar directo por {nonVideo.map(p => (labels[p] || p).toLowerCase()).join(' o ')}.
                      </div>
                    ) : null}
                  </div>
                );
              })()
            ) : null}

            {/* XOLOLO 2026-12-11 — PR 4: recurso de Xololo Academy enviado */}
            {detail.ticket.academyVideoSent ? (
              <div
                style={{
                  marginTop: 14,
                  padding: 10,
                  background: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  borderRadius: 6,
                  fontSize: 13,
                }}
              >
                <div style={{ fontSize: 11, color: '#166534', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 }}>
                  Xololo Academy enviado
                </div>
                <div style={{ fontWeight: 600, color: '#111827' }}>
                  {detail.ticket.academyVideoSent.title}
                </div>
                <a
                  href={detail.ticket.academyVideoSent.videoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: 12, color: '#16a34a', wordBreak: 'break-all' }}
                >
                  {detail.ticket.academyVideoSent.videoUrl}
                </a>
                <div style={{ fontSize: 11, color: '#6b7280', marginTop: 4 }}>
                  Enviado {timeAgo(detail.ticket.academyVideoSent.sentAt)}
                </div>
              </div>
            ) : null}

            {/* Asignación del ticket */}
            <div
              style={{
                marginTop: 14,
                padding: 10,
                background: detail.ticket.assignedTo ? '#eef2ff' : '#fef3c7',
                border: `1px solid ${detail.ticket.assignedTo ? '#c7d2fe' : '#fcd34d'}`,
                borderRadius: 6,
                fontSize: 13,
              }}
            >
              {detail.ticket.assignedTo ? (
                <>
                  <div>
                    Asignado a <strong>{detail.ticket.assignedTo.name || detail.ticket.assignedTo.email}</strong>
                    <span style={{ color: '#6b7280', marginLeft: 6 }}>
                      · {ASSIGN_REASON_LABEL[detail.ticket.assignedTo.reason] || detail.ticket.assignedTo.reason}
                    </span>
                  </div>
                  {detail.ticket.assignedTo.email ? (
                    <div style={{ fontSize: 12, color: '#6b7280' }}>{detail.ticket.assignedTo.email}</div>
                  ) : null}
                </>
              ) : (
                <div><strong>Sin asignar.</strong> Usa el selector o corre el motor automático.</div>
              )}
              <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  value={assignPick}
                  onChange={e => setAssignPick(e.target.value)}
                  style={{ padding: '6px 8px', fontSize: 12, borderRadius: 4, border: '1px solid #cbd5e1', minWidth: 180 }}
                >
                  <option value="">— elige consultor —</option>
                  {consultantPool.map(c => (
                    <option key={c.userId} value={c.userId}>
                      {c.displayName || c.email}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={assignManual}
                  disabled={!assignPick || assigning}
                  style={{ padding: '6px 10px', fontSize: 12, cursor: !assignPick || assigning ? 'not-allowed' : 'pointer' }}
                >
                  Asignar manualmente
                </button>
                <button
                  type="button"
                  onClick={runAuto}
                  disabled={assigning}
                  style={{ padding: '6px 10px', fontSize: 12, cursor: assigning ? 'wait' : 'pointer' }}
                >
                  Correr motor
                </button>
              </div>
            </div>

            <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <a
                href={`mailto:${detail.ticket.requester?.email}?subject=Xololo%20%E2%80%94%20Folio%20${folio(detail.ticket.id)}`}
                style={{
                  padding: '8px 14px',
                  background: '#4f46e5',
                  color: '#fff',
                  borderRadius: 6,
                  textDecoration: 'none',
                  fontWeight: 600,
                  fontSize: 13,
                }}
              >
                Responder por email
              </a>
              <button
                type="button"
                onClick={() => setResolveOpen(true)}
                style={{
                  padding: '8px 14px',
                  background: '#16a34a',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                ✓ Marcar como resuelto
              </button>
              <button
                type="button"
                onClick={closeTicket}
                disabled={closing}
                style={{
                  padding: '8px 14px',
                  background: '#fff',
                  border: '1px solid #e5e7eb',
                  borderRadius: 6,
                  cursor: closing ? 'wait' : 'pointer',
                  fontSize: 13,
                }}
              >
                {closing ? 'Cerrando…' : 'Cerrar sin resolución'}
              </button>
            </div>

            {resolveOpen ? (
              <ResolveModal
                folio={folio(detail.ticket.id)}
                onCancel={() => setResolveOpen(false)}
                onConfirm={async ({ rating, notes }) => {
                  const r = await resolveTicket({ rating, notes });
                  if (r.ok) setResolveOpen(false);
                }}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------
// Consultores tab
// ---------------------------------------------------------------------

const emptyConsultant = () => ({
  userId: '',
  email: '',
  displayName: '',
  calendlyUrl: '',
  isActive: true,
  notes: '',
  specialties: { states: [], communities: [], topics: [] },
  // ADR-013 PR A — file fiscal y legal del consultor.
  tipoPersona: '',           // 'PF' | 'PM' | ''
  rfc: '',
  razonSocial: '',
  regimenFiscal: '',
  cpFiscal: '',
  estadoFiscal: '',
  municipioFiscal: '',
  modoPago: '',              // 'factura' | 'honorarios' | 'asimilado' | 'comision'
  operador: { nombre: '', email: '', puesto: '' },
  role: 'CX',                // 'CX' | 'CXL'
  leaderScope: { type: '', value: '' },
  cxlUserId: '',
  status: 'active',          // 'active' | 'inactive' | 'resigned'
  resignedReason: '',
  contratoFirmado: false,
});

// ADR-013 PR A — opciones de régimen SAT para dropdown del consultor
// (reusables con el catálogo CFDI del seller).
const CONSULTANT_REGIMEN_OPTIONS = [
  { code: '612', label: '612 — Actividades Empresariales y Profesionales' },
  { code: '621', label: '621 — Incorporación Fiscal (RIF)' },
  { code: '626', label: '626 — RESICO (recomendado para PF consultor)' },
  { code: '601', label: '601 — General de Ley Personas Morales' },
  { code: '603', label: '603 — PM con Fines no Lucrativos' },
];
const CONSULTANT_PAY_MODE_OPTIONS = [
  { value: 'factura', label: 'Factura CFDI (ideal — Xololo autofactura con Gigstack)' },
  { value: 'honorarios', label: 'Honorarios (sin factura — Xololo retiene ISR + IVA)' },
  { value: 'asimilado', label: 'Asimilado a salarios' },
  { value: 'comision', label: 'Comisión mercantil' },
];
const CONSULTANT_FILE_KINDS_UI = [
  { value: 'csf', label: 'CSF (Constancia de Situación Fiscal SAT)' },
  { value: 'contrato', label: 'Contrato Xololo firmado' },
  { value: 'acta', label: 'Acta constitutiva (solo PM)' },
  { value: 'ine_consultor', label: 'INE del consultor (PF)' },
  { value: 'ine_operador', label: 'INE del operador (si PM)' },
  { value: 'comprobante_dom', label: 'Comprobante de domicilio ≤ 3 meses' },
  { value: 'rfc', label: 'Cédula del RFC' },
  { value: 'otro', label: 'Otro documento' },
];
const CONSULTANT_LEADER_SCOPE_TYPES = [
  { value: 'community', label: 'Comunidad (ej. OPF)' },
  { value: 'state', label: 'Estado' },
  { value: 'region', label: 'Región (varios estados)' },
];

// XOLOLO 2026-12-11 — PR 6: editor de horarios del scheduler Xololo.
const DAYS_UI = [
  { key: 'mon', label: 'Lun' },
  { key: 'tue', label: 'Mar' },
  { key: 'wed', label: 'Mié' },
  { key: 'thu', label: 'Jue' },
  { key: 'fri', label: 'Vie' },
  { key: 'sat', label: 'Sáb' },
  { key: 'sun', label: 'Dom' },
];

const emptyAvailability = () => ({
  timezone: 'America/Mexico_City',
  slotDurationMinutes: 30,
  leadTimeMinutes: 120,
  windowDays: 14,
  weeklySlots: { sun: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] },
});

// XOLOLO 2026-12-14: AvailabilityEditor acepta apiBasePath para que
// tanto el admin (/api/admin/consultants/:userId) como el consultor
// (/api/ops/consultor/me) puedan editar horarios. Si viene userId pero
// no apiBasePath, usa el admin flow por compat.
export const AvailabilityEditor = ({ userId, apiBasePath, onClose }) => {
  const path = apiBasePath || `/api/admin/consultants/${userId}`;
  const [loading, setLoading] = useState(true);
  const [avail, setAvail] = useState(emptyAvailability());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLoading(true);
    api(`${path}/availability`).then(r => {
      if (r.ok && r.data?.availability) {
        setAvail({ ...emptyAvailability(), ...r.data.availability });
      }
      setLoading(false);
    });
  }, [path]);

  const addRange = day => {
    setAvail(prev => ({
      ...prev,
      weeklySlots: {
        ...prev.weeklySlots,
        [day]: [...(prev.weeklySlots[day] || []), { start: '09:00', end: '13:00' }],
      },
    }));
  };
  const updateRange = (day, idx, field, value) => {
    setAvail(prev => ({
      ...prev,
      weeklySlots: {
        ...prev.weeklySlots,
        [day]: prev.weeklySlots[day].map((r, i) => (i === idx ? { ...r, [field]: value } : r)),
      },
    }));
  };
  const removeRange = (day, idx) => {
    setAvail(prev => ({
      ...prev,
      weeklySlots: {
        ...prev.weeklySlots,
        [day]: prev.weeklySlots[day].filter((_, i) => i !== idx),
      },
    }));
  };

  const save = async () => {
    setSaving(true);
    const r = await api(`${path}/availability`, {
      method: 'PUT',
      body: avail,
    });
    setSaving(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos guardar los horarios.');
      return;
    }
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.5)',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'flex-start',
        padding: '48px 16px',
        zIndex: 60,
        overflowY: 'auto',
      }}
    >
      <div style={{ background: '#fff', borderRadius: 10, padding: 28, maxWidth: 900, width: '100%' }}>
        <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>Horarios de scheduler Xololo</h2>
        <p style={{ margin: '0 0 16px', fontSize: 12, color: '#6b7280' }}>
          Define tus horarios recurrentes por día de la semana. Los prospectos verán slots libres
          en /contacto/agendar/:token.
        </p>
        {loading ? (
          <p>Cargando…</p>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 14 }}>
              <label style={{ fontSize: 11, color: '#6b7280' }}>
                Duración del slot
                <select
                  value={avail.slotDurationMinutes}
                  onChange={e => setAvail({ ...avail, slotDurationMinutes: Number(e.target.value) })}
                  style={{ width: '100%', padding: 6, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 4 }}
                >
                  {[15, 30, 45, 60].map(v => <option key={v} value={v}>{v} min</option>)}
                </select>
              </label>
              <label style={{ fontSize: 11, color: '#6b7280' }}>
                Aviso previo mínimo (min)
                <input
                  type="number"
                  min="0"
                  max="10080"
                  value={avail.leadTimeMinutes}
                  onChange={e => setAvail({ ...avail, leadTimeMinutes: Number(e.target.value) })}
                  style={{ width: '100%', padding: 6, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 4 }}
                />
                <span style={{ display: 'block', fontSize: 10, color: '#9ca3af', marginTop: 2 }}>
                  Mínimo entre ahora y el primer slot que un prospecto puede agendar. 120 = 2 horas.
                </span>
              </label>
              <label style={{ fontSize: 11, color: '#6b7280' }}>
                Ventana (días)
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={avail.windowDays}
                  onChange={e => setAvail({ ...avail, windowDays: Number(e.target.value) })}
                  style={{ width: '100%', padding: 6, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 4 }}
                />
                <span style={{ display: 'block', fontSize: 10, color: '#9ca3af', marginTop: 2 }}>
                  Cuántos días hacia adelante se muestran slots. 14 = próximas 2 semanas.
                </span>
              </label>
            </div>
            <label style={{ fontSize: 11, color: '#6b7280', display: 'block', marginBottom: 14 }}>
              Zona horaria
              <input
                type="text"
                value={avail.timezone}
                onChange={e => setAvail({ ...avail, timezone: e.target.value })}
                placeholder="America/Mexico_City"
                style={{ width: '100%', padding: 6, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 4 }}
              />
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {DAYS_UI.map(({ key, label }) => (
                <div key={key} style={{ padding: 10, border: '1px solid #e5e7eb', borderRadius: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <strong style={{ fontSize: 13 }}>{label}</strong>
                    <button
                      type="button"
                      onClick={() => addRange(key)}
                      style={{ fontSize: 11, padding: '3px 8px', background: '#f3f4f6', border: '1px solid #e5e7eb', borderRadius: 4, cursor: 'pointer' }}
                    >
                      + rango
                    </button>
                  </div>
                  {(avail.weeklySlots[key] || []).length === 0 ? (
                    <div style={{ fontSize: 11, color: '#9ca3af' }}>Sin horario este día.</div>
                  ) : (
                    (avail.weeklySlots[key] || []).map((r, i) => (
                      <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
                        <input
                          type="time"
                          value={r.start}
                          onChange={e => updateRange(key, i, 'start', e.target.value)}
                          style={{ padding: 4, border: '1px solid #e5e7eb', borderRadius: 4, fontSize: 12 }}
                        />
                        <span style={{ fontSize: 11, color: '#6b7280' }}>a</span>
                        <input
                          type="time"
                          value={r.end}
                          onChange={e => updateRange(key, i, 'end', e.target.value)}
                          style={{ padding: 4, border: '1px solid #e5e7eb', borderRadius: 4, fontSize: 12 }}
                        />
                        <button
                          type="button"
                          onClick={() => removeRange(key, i)}
                          style={{ fontSize: 11, color: '#991b1b', background: 'transparent', border: 'none', cursor: 'pointer' }}
                        >
                          borrar
                        </button>
                      </div>
                    ))
                  )}
                </div>
              ))}
            </div>
            <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={onClose} style={{ padding: '8px 14px' }}>Cerrar</button>
              <button type="button" className={css.primaryBtn} onClick={save} disabled={saving}>
                {saving ? 'Guardando…' : 'Guardar horarios'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const ConsultantsTab = () => {
  const [state, setState] = useState({ loading: true, items: [], error: null });
  const [editing, setEditing] = useState(null); // null | emptyConsultant | existing
  const [saving, setSaving] = useState(false);
  const [availabilityOf, setAvailabilityOf] = useState(null); // userId

  const load = useCallback(() => {
    setState({ loading: true, items: [], error: null });
    api('/api/admin/consultants').then(
      r => {
        if (!r.ok) {
          setState({ loading: false, items: [], error: r.data?.error || 'load_failed' });
          return;
        }
        setState({ loading: false, items: r.data.items || [], error: null });
      },
      e => setState({ loading: false, items: [], error: e.message })
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleArrayValue = (arr, value) =>
    arr.includes(value) ? arr.filter(v => v !== value) : [...arr, value];

  const save = async () => {
    if (!editing.userId || !editing.email) {
      alert('userId y email son requeridos');
      return;
    }
    setSaving(true);
    const r = await api('/api/admin/consultants/upsert', {
      method: 'POST',
      body: editing,
    });
    setSaving(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos guardar');
      return;
    }
    setEditing(null);
    load();
  };

  const removeOne = async c => {
    if (!window.confirm(`¿Eliminar a ${c.displayName || c.email} de consultores?`)) return;
    const r = await api(`/api/admin/consultants/${c.userId}/remove`, { method: 'POST', body: {} });
    if (!r.ok) {
      alert('No pudimos eliminar');
      return;
    }
    load();
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
        <p style={{ margin: 0, fontSize: 13, color: '#6b7280' }}>
          Users Xololo marcados como consultor. PR 3 usa estas especialidades para rutear
          leads automáticamente (estado → comunidad → tema → historial).
        </p>
        <button
          type="button"
          className={css.primaryBtn}
          onClick={() => setEditing(emptyConsultant())}
        >
          + Agregar consultor
        </button>
      </div>

      {state.loading ? (
        <p>Cargando…</p>
      ) : state.error ? (
        <p style={{ color: '#991b1b' }}>{state.error}</p>
      ) : !state.items.length ? (
        <p style={{ color: '#9ca3af' }}>Aún no hay consultores registrados.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {state.items.map(c => (
            <div
              key={c.userId}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                padding: 12,
                background: '#fff',
                border: '1px solid #e5e7eb',
                borderRadius: 8,
                gap: 12,
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong>{c.displayName || '(sin nombre)'}</strong>
                  <span style={{ fontSize: 11, color: '#6b7280' }}>{c.email}</span>
                  {!c.isActive && (
                    <span style={{ fontSize: 10, background: '#fee2e2', color: '#991b1b', padding: '1px 6px', borderRadius: 999 }}>
                      inactivo
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: '#374151', marginTop: 4 }}>
                  <strong>Estados:</strong> {c.specialties?.states?.join(', ') || '—'}
                  <br />
                  <strong>Comunidades:</strong> {c.specialties?.communities?.join(', ') || '—'}
                  <br />
                  <strong>Temas:</strong> {c.specialties?.topics?.join(', ') || '—'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => setAvailabilityOf(c.userId)}
                  style={{ padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}
                >
                  Horarios
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditing({
                      // ADR-013 PR A — mergea defaults para que los campos
                      // nuevos (fiscal/legal) aparezcan controlados aunque
                      // el record viejo no los traiga.
                      ...emptyConsultant(),
                      ...c,
                      operador: { ...emptyConsultant().operador, ...(c.operador || {}) },
                      leaderScope: {
                        ...emptyConsultant().leaderScope,
                        ...(c.leaderScope || {}),
                      },
                      specialties: {
                        states: c.specialties?.states || [],
                        communities: c.specialties?.communities || [],
                        topics: c.specialties?.topics || [],
                      },
                    })
                  }
                  style={{ padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}
                >
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => removeOne(c)}
                  style={{ padding: '4px 10px', fontSize: 12, cursor: 'pointer', color: '#991b1b' }}
                >
                  Borrar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {availabilityOf ? (
        <AvailabilityEditor
          userId={availabilityOf}
          onClose={() => setAvailabilityOf(null)}
        />
      ) : null}

      {editing ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'flex-start',
            padding: '48px 16px',
            zIndex: 50,
            overflowY: 'auto',
          }}
        >
          <div style={{ background: '#fff', borderRadius: 10, padding: 28, maxWidth: 1200, width: '100%' }}>
            <h2 style={{ margin: '0 0 16px', fontSize: 18 }}>
              {editing.createdAt ? 'Editar consultor' : 'Nuevo consultor'}
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'block', fontSize: 12, color: '#6b7280' }}>
                userId (Sharetribe UUID)
                <input
                  type="text"
                  value={editing.userId}
                  onChange={e => setEditing({ ...editing, userId: e.target.value.trim() })}
                  disabled={!!editing.createdAt}
                  style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
                />
              </label>
              <label style={{ display: 'block', fontSize: 12, color: '#6b7280' }}>
                Email
                <input
                  type="email"
                  value={editing.email}
                  onChange={e => setEditing({ ...editing, email: e.target.value.trim() })}
                  style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
                />
              </label>
              <label style={{ display: 'block', fontSize: 12, color: '#6b7280' }}>
                Nombre
                <input
                  type="text"
                  value={editing.displayName}
                  onChange={e => setEditing({ ...editing, displayName: e.target.value })}
                  style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
                />
              </label>

              {/* XOLOLO 2026-12-14: Calendly removido del UI. El canal de
                 agenda es el scheduler Xololo propio (ver botón "Horarios"
                 en la lista). El campo sigue en el schema para compat con
                 consultores antiguos. */}

              <fieldset style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: 10 }}>
                <legend style={{ fontSize: 12, color: '#6b7280' }}>Estados que atiende</legend>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                    gap: '4px 10px',
                  }}
                >
                  {MX_STATES.map(s => (
                    <label
                      key={s}
                      style={{
                        fontSize: 12,
                        display: 'flex',
                        gap: 6,
                        alignItems: 'center',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={editing.specialties.states.includes(s)}
                        onChange={() =>
                          setEditing({
                            ...editing,
                            specialties: {
                              ...editing.specialties,
                              states: toggleArrayValue(editing.specialties.states, s),
                            },
                          })
                        }
                      />
                      {s}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: 10 }}>
                <legend style={{ fontSize: 12, color: '#6b7280' }}>Comunidades</legend>
                {COMMUNITIES.map(c => (
                  <label key={c.value} style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      type="checkbox"
                      checked={editing.specialties.communities.includes(c.value)}
                      onChange={() =>
                        setEditing({
                          ...editing,
                          specialties: {
                            ...editing.specialties,
                            communities: toggleArrayValue(editing.specialties.communities, c.value),
                          },
                        })
                      }
                    />
                    {c.label}
                  </label>
                ))}
              </fieldset>

              <fieldset style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: 10 }}>
                <legend style={{ fontSize: 12, color: '#6b7280' }}>Temas especializados</legend>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {TOPICS_FOR_SPEC.map(t => (
                    <label key={t.value} style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}>
                      <input
                        type="checkbox"
                        checked={editing.specialties.topics.includes(t.value)}
                        onChange={() =>
                          setEditing({
                            ...editing,
                            specialties: {
                              ...editing.specialties,
                              topics: toggleArrayValue(editing.specialties.topics, t.value),
                            },
                          })
                        }
                      />
                      {t.label}
                    </label>
                  ))}
                </div>
              </fieldset>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={editing.isActive}
                  onChange={e => setEditing({ ...editing, isActive: e.target.checked })}
                />
                Activo (recibe asignaciones)
              </label>

              {/* ADR-013 PR A — Datos fiscales del consultor */}
              <fieldset style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: 10 }}>
                <legend style={{ fontSize: 12, color: '#6b7280' }}>Datos fiscales</legend>
                <div style={{ display: 'grid', gap: 8, gridTemplateColumns: '1fr 1fr' }}>
                  <label style={{ fontSize: 12 }}>
                    Tipo de persona
                    <select
                      value={editing.tipoPersona || ''}
                      onChange={e => setEditing({ ...editing, tipoPersona: e.target.value })}
                      style={{ width: '100%', padding: 6, marginTop: 2 }}
                    >
                      <option value="">— Elige —</option>
                      <option value="PF">Persona Física</option>
                      <option value="PM">Persona Moral</option>
                    </select>
                  </label>
                  <label style={{ fontSize: 12 }}>
                    Modo de pago Xololo → consultor
                    <select
                      value={editing.modoPago || ''}
                      onChange={e => setEditing({ ...editing, modoPago: e.target.value })}
                      style={{ width: '100%', padding: 6, marginTop: 2 }}
                    >
                      <option value="">— Elige —</option>
                      {CONSULTANT_PAY_MODE_OPTIONS.map(o => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ fontSize: 12 }}>
                    RFC
                    <input
                      type="text"
                      value={editing.rfc || ''}
                      maxLength={13}
                      onChange={e =>
                        setEditing({ ...editing, rfc: e.target.value.toUpperCase().replace(/\s+/g, '') })
                      }
                      placeholder={editing.tipoPersona === 'PM' ? 'XXX010101XX0' : 'XXXX010101XX0'}
                      style={{ width: '100%', padding: 6, marginTop: 2 }}
                    />
                  </label>
                  <label style={{ fontSize: 12 }}>
                    Razón social / Nombre fiscal
                    <input
                      type="text"
                      value={editing.razonSocial || ''}
                      onChange={e => setEditing({ ...editing, razonSocial: e.target.value })}
                      placeholder={editing.tipoPersona === 'PM' ? 'MI EMPRESA SA DE CV' : 'NOMBRE APELLIDO1 APELLIDO2'}
                      style={{ width: '100%', padding: 6, marginTop: 2 }}
                    />
                  </label>
                  <label style={{ fontSize: 12 }}>
                    Régimen fiscal SAT
                    <select
                      value={editing.regimenFiscal || ''}
                      onChange={e => setEditing({ ...editing, regimenFiscal: e.target.value })}
                      style={{ width: '100%', padding: 6, marginTop: 2 }}
                    >
                      <option value="">— Elige —</option>
                      {CONSULTANT_REGIMEN_OPTIONS.map(o => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ fontSize: 12 }}>
                    CP del domicilio fiscal
                    <input
                      type="text"
                      maxLength={5}
                      value={editing.cpFiscal || ''}
                      onChange={e => setEditing({ ...editing, cpFiscal: e.target.value.replace(/\D/g, '') })}
                      placeholder="04000"
                      style={{ width: '100%', padding: 6, marginTop: 2 }}
                    />
                  </label>
                  <label style={{ fontSize: 12 }}>
                    Estado del domicilio fiscal
                    <input
                      type="text"
                      value={editing.estadoFiscal || ''}
                      onChange={e => setEditing({ ...editing, estadoFiscal: e.target.value })}
                      placeholder="Querétaro"
                      style={{ width: '100%', padding: 6, marginTop: 2 }}
                    />
                  </label>
                  <label style={{ fontSize: 12 }}>
                    Municipio del domicilio fiscal
                    <input
                      type="text"
                      value={editing.municipioFiscal || ''}
                      onChange={e => setEditing({ ...editing, municipioFiscal: e.target.value })}
                      placeholder="Querétaro"
                      style={{ width: '100%', padding: 6, marginTop: 2 }}
                    />
                  </label>
                </div>
                <p style={{ fontSize: 11, color: '#6b7280', margin: '8px 0 0' }}>
                  Municipio se usa para asignación geográfica por proximidad (regla #6 de
                  comisiones). Cuando llegue Gigstack, estos datos se validan automáticamente
                  contra la CSF del SAT.
                </p>
              </fieldset>

              {/* ADR-013 PR A — Operador (solo si PM) */}
              {editing.tipoPersona === 'PM' ? (
                <fieldset style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: 10 }}>
                  <legend style={{ fontSize: 12, color: '#6b7280' }}>
                    Operador responsable (persona física que atiende en nombre de la PM)
                  </legend>
                  <div style={{ display: 'grid', gap: 8, gridTemplateColumns: '1fr 1fr 1fr' }}>
                    <label style={{ fontSize: 12 }}>
                      Nombre completo
                      <input
                        type="text"
                        value={editing.operador?.nombre || ''}
                        onChange={e =>
                          setEditing({
                            ...editing,
                            operador: { ...editing.operador, nombre: e.target.value },
                          })
                        }
                        style={{ width: '100%', padding: 6, marginTop: 2 }}
                      />
                    </label>
                    <label style={{ fontSize: 12 }}>
                      Email
                      <input
                        type="email"
                        value={editing.operador?.email || ''}
                        onChange={e =>
                          setEditing({
                            ...editing,
                            operador: { ...editing.operador, email: e.target.value.toLowerCase() },
                          })
                        }
                        style={{ width: '100%', padding: 6, marginTop: 2 }}
                      />
                    </label>
                    <label style={{ fontSize: 12 }}>
                      Puesto
                      <input
                        type="text"
                        value={editing.operador?.puesto || ''}
                        onChange={e =>
                          setEditing({
                            ...editing,
                            operador: { ...editing.operador, puesto: e.target.value },
                          })
                        }
                        placeholder="Representante legal"
                        style={{ width: '100%', padding: 6, marginTop: 2 }}
                      />
                    </label>
                  </div>
                </fieldset>
              ) : null}

              {/* ADR-013 PR A — Rol y jerarquía (CX / CXL) */}
              <fieldset style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: 10 }}>
                <legend style={{ fontSize: 12, color: '#6b7280' }}>Rol y jerarquía</legend>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  <label style={{ fontSize: 13 }}>
                    <input
                      type="radio"
                      name="consultantRole"
                      checked={editing.role === 'CX'}
                      onChange={() => setEditing({ ...editing, role: 'CX' })}
                    />{' '}
                    CX — Consultor Xololo (comisión 20%)
                  </label>
                  <label style={{ fontSize: 13 }}>
                    <input
                      type="radio"
                      name="consultantRole"
                      checked={editing.role === 'CXL'}
                      onChange={() => setEditing({ ...editing, role: 'CXL' })}
                    />{' '}
                    CXL — Consultor Xololo Líder (+5% sobre su cadena)
                  </label>
                </div>
                {editing.role === 'CXL' ? (
                  <div style={{ display: 'grid', gap: 8, gridTemplateColumns: '1fr 1fr', marginTop: 8 }}>
                    <label style={{ fontSize: 12 }}>
                      Lidera por
                      <select
                        value={editing.leaderScope?.type || ''}
                        onChange={e =>
                          setEditing({
                            ...editing,
                            leaderScope: { ...editing.leaderScope, type: e.target.value },
                          })
                        }
                        style={{ width: '100%', padding: 6, marginTop: 2 }}
                      >
                        <option value="">— Elige —</option>
                        {CONSULTANT_LEADER_SCOPE_TYPES.map(o => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label style={{ fontSize: 12 }}>
                      Valor del ámbito
                      <input
                        type="text"
                        value={editing.leaderScope?.value || ''}
                        onChange={e =>
                          setEditing({
                            ...editing,
                            leaderScope: { ...editing.leaderScope, value: e.target.value },
                          })
                        }
                        placeholder={editing.leaderScope?.type === 'community' ? 'opf' : 'Querétaro'}
                        style={{ width: '100%', padding: 6, marginTop: 2 }}
                      />
                    </label>
                  </div>
                ) : (
                  <label style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
                    Líder (CXL) de este CX — opcional
                    <input
                      type="text"
                      value={editing.cxlUserId || ''}
                      onChange={e => setEditing({ ...editing, cxlUserId: e.target.value.trim() })}
                      placeholder="userId del CXL"
                      style={{ width: '100%', padding: 6, marginTop: 2 }}
                    />
                  </label>
                )}
              </fieldset>

              {/* ADR-013 PR A — Status + contrato */}
              <fieldset style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: 10 }}>
                <legend style={{ fontSize: 12, color: '#6b7280' }}>Status</legend>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 13 }}>
                  <label>
                    <input
                      type="radio"
                      name="consultantStatus"
                      checked={editing.status === 'active'}
                      onChange={() => setEditing({ ...editing, status: 'active', isActive: true })}
                    />{' '}
                    Activo
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="consultantStatus"
                      checked={editing.status === 'inactive'}
                      onChange={() => setEditing({ ...editing, status: 'inactive', isActive: false })}
                    />{' '}
                    Inactivo (pausa)
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="consultantStatus"
                      checked={editing.status === 'resigned'}
                      onChange={() => setEditing({ ...editing, status: 'resigned', isActive: false })}
                    />{' '}
                    Renunció / salió de Xololo
                  </label>
                </div>
                {editing.status === 'resigned' ? (
                  <label style={{ display: 'block', fontSize: 12, marginTop: 8 }}>
                    Motivo de la renuncia
                    <input
                      type="text"
                      value={editing.resignedReason || ''}
                      onChange={e => setEditing({ ...editing, resignedReason: e.target.value })}
                      style={{ width: '100%', padding: 6, marginTop: 2 }}
                    />
                  </label>
                ) : null}
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, marginTop: 8 }}>
                  <input
                    type="checkbox"
                    checked={!!editing.contratoFirmado}
                    onChange={e =>
                      setEditing({
                        ...editing,
                        contratoFirmado: e.target.checked,
                        contratoFirmadoAt: e.target.checked
                          ? new Date().toISOString()
                          : null,
                      })
                    }
                  />
                  Contrato Xololo firmado
                </label>
              </fieldset>

              <label style={{ display: 'block', fontSize: 12, color: '#6b7280' }}>
                Notas internas
                <textarea
                  value={editing.notes || ''}
                  onChange={e => setEditing({ ...editing, notes: e.target.value })}
                  rows={2}
                  style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
                />
              </label>

              {/* ADR-013 PR A — File legal del consultor */}
              {editing.userId ? <ConsultantFilesPanel userId={editing.userId} /> : (
                <p style={{ fontSize: 12, color: '#6b7280' }}>
                  Guarda el consultor primero para poder subirle documentos.
                </p>
              )}

              {/* ADR-013 PR B.5 — Dashboard de comisiones del consultor */}
              {editing.userId ? (
                <details
                  style={{
                    border: '1px solid #e5e7eb',
                    borderRadius: 6,
                    padding: 10,
                    background: '#fafafa',
                  }}
                >
                  <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
                    💰 Ver comisiones proyectadas y crecimiento
                  </summary>
                  <div style={{ marginTop: 10 }}>
                    <CommissionsPanel
                      apiPath={`/api/admin/consultants/${editing.userId}/commissions`}
                    />
                  </div>
                </details>
              ) : null}

              {/* ADR-013 PR E — historial de transferencias de cartera */}
              {editing.userId ? (
                <details
                  style={{
                    border: '1px solid #e5e7eb',
                    borderRadius: 6,
                    padding: 10,
                    background: '#fafafa',
                  }}
                >
                  <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
                    🔁 Movimientos de cartera (sellers recibidos y cedidos)
                  </summary>
                  <div style={{ marginTop: 10 }}>
                    <PortfolioTransferHistoryPanel
                      scope="consultant"
                      userId={editing.userId}
                    />
                  </div>
                </details>
              ) : null}
            </div>
            <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setEditing(null)} style={{ padding: '8px 14px' }}>
                Cancelar
              </button>
              <button type="button" className={css.primaryBtn} onClick={save} disabled={saving}>
                {saving ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

// ---------------------------------------------------------------------
// ADR-013 PR A — Panel de documentos legales del consultor
// ---------------------------------------------------------------------

const ConsultantFilesPanel = ({ userId }) => {
  const [items, setItems] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [uploading, setUploading] = React.useState(false);
  const [kind, setKind] = React.useState('csf');

  const refresh = React.useCallback(async () => {
    setLoading(true);
    const r = await api(`/api/admin/consultants/${userId}/files`);
    setItems(r.ok && Array.isArray(r.data?.items) ? r.data.items : []);
    setLoading(false);
  }, [userId]);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  const onFileChange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      alert('Archivo demasiado grande (máximo 15 MB).');
      e.target.value = '';
      return;
    }
    setUploading(true);
    try {
      const buf = await file.arrayBuffer();
      const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
      const r = await api(`/api/admin/consultants/${userId}/files`, {
        method: 'POST',
        body: {
          kind,
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          dataBase64: b64,
        },
      });
      if (!r.ok) {
        alert(r.data?.error || 'No pudimos subir el archivo.');
      } else {
        await refresh();
      }
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const onDelete = async fileId => {
    if (!window.confirm('¿Borrar este documento?')) return;
    const r = await api(`/api/admin/consultants/${userId}/files/${fileId}`, {
      method: 'DELETE',
    });
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos borrar.');
      return;
    }
    await refresh();
  };

  return (
    <fieldset style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: 10 }}>
      <legend style={{ fontSize: 12, color: '#6b7280' }}>File legal del consultor</legend>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <select
          value={kind}
          onChange={e => setKind(e.target.value)}
          style={{ padding: 6, fontSize: 12 }}
        >
          {CONSULTANT_FILE_KINDS_UI.map(k => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
        <input
          type="file"
          onChange={onFileChange}
          disabled={uploading}
          accept="application/pdf,image/jpeg,image/png,image/heic,image/webp"
          style={{ fontSize: 12 }}
        />
        {uploading ? <span style={{ fontSize: 12 }}>Subiendo…</span> : null}
      </div>
      {loading ? (
        <p style={{ fontSize: 12, color: '#6b7280', marginTop: 8 }}>Cargando…</p>
      ) : items.length === 0 ? (
        <p style={{ fontSize: 12, color: '#6b7280', marginTop: 8 }}>
          Sin documentos. Sube CSF, contrato firmado y IDs para completar el file.
        </p>
      ) : (
        <table style={{ width: '100%', marginTop: 8, fontSize: 12 }}>
          <thead>
            <tr style={{ textAlign: 'left', borderBottom: '1px solid #e5e7eb' }}>
              <th>Tipo</th>
              <th>Nombre</th>
              <th>Subido</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map(f => (
              <tr key={f.fileId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                <td style={{ padding: '6px 4px' }}>
                  {CONSULTANT_FILE_KINDS_UI.find(k => k.value === f.kind)?.label || f.kind}
                </td>
                <td style={{ padding: '6px 4px' }}>{f.filename}</td>
                <td style={{ padding: '6px 4px', color: '#6b7280' }}>
                  {new Date(f.uploadedAt).toLocaleDateString('es-MX')}
                </td>
                <td style={{ padding: '6px 4px', textAlign: 'right' }}>
                  <a
                    href={`/api/admin/consultants/${userId}/files/${f.fileId}/download`}
                    style={{ marginRight: 8 }}
                  >
                    Descargar
                  </a>
                  <button
                    type="button"
                    onClick={() => onDelete(f.fileId)}
                    style={{ color: '#991b1b', background: 'none', border: 'none', cursor: 'pointer' }}
                  >
                    Borrar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </fieldset>
  );
};

// ---------------------------------------------------------------------
// Root
// ---------------------------------------------------------------------

const ContactView = ({ onBack }) => {
  const [tab, setTab] = useState('tickets');

  return (
    <div className={css.cardFull}>
      <button type="button" className={css.backBtn} onClick={onBack}>
        ← Volver
      </button>
      <h1 className={css.title}>Contacto · CRM</h1>
      <p className={css.subtitle}>
        Inbox de leads entrantes de /contacto + roster de consultores Xololo.
      </p>

      <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid #e5e7eb', marginBottom: 20 }}>
        {[
          { key: 'tickets', label: 'Tickets abiertos' },
          { key: 'consultants', label: 'Consultores' },
          { key: 'cycle', label: '💰 Ciclo de pagos' },
        ].map(t => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            style={{
              padding: '8px 16px',
              background: 'transparent',
              border: 'none',
              borderBottom: tab === t.key ? '2px solid #4f46e5' : '2px solid transparent',
              color: tab === t.key ? '#4f46e5' : '#6b7280',
              fontWeight: tab === t.key ? 600 : 400,
              cursor: 'pointer',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'tickets' ? (
        <TicketsTab />
      ) : tab === 'cycle' ? (
        <CommissionsCyclePanel />
      ) : (
        <ConsultantsTab />
      )}
    </div>
  );
};

// XOLOLO 2026-12-15 — PR 16a: modal de resolución con rating 1-5★ + notas.
const ResolveModal = ({ folio: f, onCancel, onConfirm }) => {
  const [rating, setRating] = useState(0);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const stars = [1, 2, 3, 4, 5];
  const handleConfirm = async () => {
    if (!rating) {
      alert('Elige una calificación de 1 a 5 estrellas.');
      return;
    }
    setSaving(true);
    await onConfirm({ rating, notes });
    setSaving(false);
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.4)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: 16,
      }}
      onClick={e => {
        if (e.target === e.currentTarget && !saving) onCancel();
      }}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: 12,
          padding: 24,
          maxWidth: 480,
          width: '100%',
          boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
        }}
      >
        <h3 style={{ margin: '0 0 8px', fontSize: 18, color: '#111827' }}>
          Marcar ticket {f} como resuelto
        </h3>
        <p style={{ margin: '0 0 16px', fontSize: 13, color: '#6b7280' }}>
          Califica la interacción con el prospecto/seller. Sirve para
          identificar sellers listos para pre-renovación.
        </p>
        <div style={{ marginBottom: 16 }}>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#374151', marginBottom: 6 }}>
            Calificación *
          </label>
          <div style={{ display: 'flex', gap: 4 }}>
            {stars.map(n => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                disabled={saving}
                aria-label={`${n} estrellas`}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: saving ? 'wait' : 'pointer',
                  fontSize: 32,
                  padding: 0,
                  color: n <= rating ? '#f59e0b' : '#d1d5db',
                  lineHeight: 1,
                }}
              >
                ★
              </button>
            ))}
            <span style={{ marginLeft: 10, alignSelf: 'center', fontSize: 13, color: '#6b7280' }}>
              {rating ? `${rating}/5` : '—'}
            </span>
          </div>
        </div>
        <div style={{ marginBottom: 20 }}>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#374151', marginBottom: 6 }}>
            Notas internas (opcional)
          </label>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value.slice(0, 2000))}
            disabled={saving}
            placeholder="¿Qué pasó? ¿Qué sigue? ¿Es oportunidad de renovación?"
            style={{
              width: '100%',
              minHeight: 80,
              padding: 10,
              fontSize: 13,
              border: '1px solid #d1d5db',
              borderRadius: 6,
              resize: 'vertical',
              fontFamily: 'inherit',
            }}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            style={{
              padding: '8px 14px',
              background: '#fff',
              border: '1px solid #e5e7eb',
              borderRadius: 6,
              cursor: saving ? 'wait' : 'pointer',
              fontSize: 13,
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={saving || !rating}
            style={{
              padding: '8px 14px',
              background: rating ? '#16a34a' : '#9ca3af',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              cursor: saving ? 'wait' : rating ? 'pointer' : 'not-allowed',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {saving ? 'Resolviendo…' : 'Marcar resuelto'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ContactView;
