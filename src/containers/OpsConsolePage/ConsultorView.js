import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { apiBaseUrl } from '../../util/api';
import { AvailabilityEditor } from './ContactView';
import CommissionsPanel from './CommissionsPanel';

import css from './OpsConsolePage.module.css';

// XOLOLO 2026-12-11 — Xololo CRM PR 8 — vista /ops/consultor.
//
// Dashboard personal del consultor Xololo. El operator logueado se
// resuelve en el server por email; si no está registrado como
// consultor, mostramos un state "no autorizado".
//
// 3 tabs:
//   · Prospectos — todos sus tickets (inbound asignados + outbound
//     registrados por él).
//   · Sellers — prospectos que convirtieron en seller Xololo
//     (placeholder, llenará en PR 9 con el auto-link).
//   · Mi perfil — datos del consultor + promoVideoUrl + calendlyUrl.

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

const SOURCE_LABELS = {
  web_form: 'Vino por /contacto',
  consultant_outbound: 'Registrado por mí',
};

const folio = id => (id || '').slice(0, 8).toUpperCase();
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
const fmtWhen = iso => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('es-MX', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

// ---------------------------------------------------------------------
// Prospects tab
// ---------------------------------------------------------------------

const emptyProspect = () => ({
  name: '',
  businessName: '',
  email: '',
  phone: '',
  whatsapp: '',
  topic: 'publicar_producto',
  message: '',
});

const ProspectModal = ({ onClose, onCreated }) => {
  const [form, setForm] = useState(emptyProspect());
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!form.name.trim()) {
      alert('Nombre del prospecto es requerido.');
      return;
    }
    if (!form.email && !form.phone && !form.whatsapp) {
      alert('Captura al menos un contacto: email, teléfono o WhatsApp.');
      return;
    }
    setSaving(true);
    const r = await api('/api/ops/consultor/prospects', { method: 'POST', body: form });
    setSaving(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos registrar al prospecto.');
      return;
    }
    onCreated(r.data.ticket);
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
        zIndex: 50,
        overflowY: 'auto',
      }}
    >
      <div style={{ background: '#fff', borderRadius: 10, padding: 24, maxWidth: 520, width: '100%' }}>
        <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>Registrar prospecto</h2>
        <p style={{ margin: '0 0 16px', fontSize: 12, color: '#6b7280' }}>
          Al guardar queda asignado a ti. Después puedes mandarle outreach por email o WhatsApp.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label style={{ fontSize: 12, color: '#6b7280' }}>
            Nombre *
            <input
              type="text"
              value={form.name}
              onChange={e => setForm({ ...form, name: e.target.value })}
              style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
            />
          </label>
          <label style={{ fontSize: 12, color: '#6b7280' }}>
            Nombre del negocio
            <input
              type="text"
              value={form.businessName}
              onChange={e => setForm({ ...form, businessName: e.target.value })}
              style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
            />
          </label>
          <label style={{ fontSize: 12, color: '#6b7280' }}>
            Email
            <input
              type="email"
              value={form.email}
              onChange={e => setForm({ ...form, email: e.target.value.trim() })}
              style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
            />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ fontSize: 12, color: '#6b7280' }}>
              Teléfono
              <input
                type="tel"
                value={form.phone}
                onChange={e => setForm({ ...form, phone: e.target.value })}
                style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
              />
            </label>
            <label style={{ fontSize: 12, color: '#6b7280' }}>
              WhatsApp (con lada)
              <input
                type="tel"
                value={form.whatsapp}
                placeholder="52155..."
                onChange={e => setForm({ ...form, whatsapp: e.target.value })}
                style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
              />
            </label>
          </div>
          <label style={{ fontSize: 12, color: '#6b7280' }}>
            Tema
            <select
              value={form.topic}
              onChange={e => setForm({ ...form, topic: e.target.value })}
              style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
            >
              {Object.entries(TOPIC_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: 12, color: '#6b7280' }}>
            Nota interna (opcional)
            <textarea
              value={form.message}
              onChange={e => setForm({ ...form, message: e.target.value })}
              rows={3}
              style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
            />
          </label>
        </div>
        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 14px' }}>Cancelar</button>
          <button type="button" className={css.primaryBtn} onClick={save} disabled={saving}>
            {saving ? 'Guardando…' : 'Registrar prospecto'}
          </button>
        </div>
      </div>
    </div>
  );
};

const OutreachModal = ({ ticket, consultant, onClose, onSent }) => {
  const [personalMessage, setPersonalMessage] = useState('');
  const [videoUrl, setVideoUrl] = useState(consultant?.promoVideoUrl || '');
  const [includeAcademy, setIncludeAcademy] = useState(true);
  const [includeScheduler, setIncludeScheduler] = useState(true);
  const [sending, setSending] = useState(false);

  const send = async () => {
    setSending(true);
    const r = await api(`/api/ops/consultor/prospects/${ticket.id}/outreach`, {
      method: 'POST',
      body: { personalMessage, videoUrl, includeAcademy, includeScheduler },
    });
    setSending(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos mandar el email.');
      return;
    }
    onSent();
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
        zIndex: 55,
        overflowY: 'auto',
      }}
    >
      <div style={{ background: '#fff', borderRadius: 10, padding: 24, maxWidth: 520, width: '100%' }}>
        <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>Enviar outreach por email</h2>
        <p style={{ margin: '0 0 12px', fontSize: 12, color: '#6b7280' }}>
          A <strong>{ticket.requester?.email}</strong>. El email sale con reply-to tuyo, así las respuestas te llegan directo.
        </p>
        <label style={{ fontSize: 12, color: '#6b7280', display: 'block' }}>
          Mensaje personalizado (opcional)
          <textarea
            value={personalMessage}
            onChange={e => setPersonalMessage(e.target.value)}
            rows={4}
            placeholder="Si lo dejas vacío, mandamos un texto genérico presentando Xololo."
            style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
          />
        </label>
        <label style={{ fontSize: 12, color: '#6b7280', display: 'block', marginTop: 10 }}>
          Video promocional (opcional)
          <input
            type="url"
            value={videoUrl}
            onChange={e => setVideoUrl(e.target.value.trim())}
            placeholder="https://youtube.com/..."
            style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
          />
          <span style={{ fontSize: 11, color: '#6b7280', display: 'block', marginTop: 2 }}>
            Default: el video que tienes en tu perfil. Déjalo vacío para no incluir video en este envío.
          </span>
        </label>
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label style={{ fontSize: 13 }}>
            <input
              type="checkbox"
              checked={includeAcademy}
              onChange={e => setIncludeAcademy(e.target.checked)}
            />{' '}
            Incluir CTA a Xololo Academy
          </label>
          <label style={{ fontSize: 13 }}>
            <input
              type="checkbox"
              checked={includeScheduler}
              onChange={e => setIncludeScheduler(e.target.checked)}
            />{' '}
            Incluir CTA para agendar videollamada contigo
          </label>
        </div>
        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 14px' }}>Cancelar</button>
          <button type="button" className={css.primaryBtn} onClick={send} disabled={sending}>
            {sending ? 'Enviando…' : 'Mandar email'}
          </button>
        </div>
      </div>
    </div>
  );
};

const LinkUserModal = ({ ticket, onClose, onSaved }) => {
  const [userId, setUserId] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const trimmed = userId.trim();
    if (!trimmed) {
      alert('Pega el userId del seller en Sharetribe.');
      return;
    }
    setSaving(true);
    const r = await api(`/api/ops/consultor/prospects/${ticket.id}/link-user`, {
      method: 'POST',
      body: { userId: trimmed },
    });
    setSaving(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos linkear.');
      return;
    }
    onSaved(r.data.ticket);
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
        zIndex: 55,
        overflowY: 'auto',
      }}
    >
      <div style={{ background: '#fff', borderRadius: 10, padding: 24, maxWidth: 480, width: '100%' }}>
        <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>Marcar prospecto como seller</h2>
        <p style={{ margin: '0 0 12px', fontSize: 12, color: '#6b7280' }}>
          Si el prospecto ya creó su cuenta en Xololo y sabes su userId, pégalo aquí para enlazarlo.
          Si se registra con el mismo email que capturaste, el enlace es automático al primer login.
        </p>
        <label style={{ fontSize: 12, color: '#6b7280', display: 'block' }}>
          userId Sharetribe
          <input
            type="text"
            value={userId}
            onChange={e => setUserId(e.target.value.trim())}
            placeholder="UUID del user en Sharetribe"
            style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6, fontFamily: 'monospace' }}
          />
        </label>
        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 14px' }}>Cancelar</button>
          <button type="button" className={css.primaryBtn} onClick={save} disabled={saving}>
            {saving ? 'Guardando…' : 'Enlazar'}
          </button>
        </div>
      </div>
    </div>
  );
};

const NoteModal = ({ ticket, onClose, onSaved }) => {
  const [note, setNote] = useState('');
  const [nextMode, setNextMode] = useState('none');
  const [nextWhen, setNextWhen] = useState('');
  const [nextLocation, setNextLocation] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!note.trim() && nextMode === 'none') {
      alert('Agrega una nota o una reunión siguiente.');
      return;
    }
    setSaving(true);
    const body = { note };
    if (nextMode !== 'none') {
      body.nextMeeting = { mode: nextMode, when: nextWhen, location: nextLocation };
    }
    const r = await api(`/api/ops/consultor/prospects/${ticket.id}/note`, {
      method: 'POST',
      body,
    });
    setSaving(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos guardar la nota.');
      return;
    }
    onSaved(r.data.ticket);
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
        zIndex: 55,
        overflowY: 'auto',
      }}
    >
      <div style={{ background: '#fff', borderRadius: 10, padding: 24, maxWidth: 520, width: '100%' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>Agregar nota / siguiente reunión</h2>
        <label style={{ fontSize: 12, color: '#6b7280', display: 'block' }}>
          Nota (visible solo en el historial del ticket)
          <textarea
            value={note}
            onChange={e => setNote(e.target.value)}
            rows={3}
            style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
          />
        </label>
        <label style={{ fontSize: 12, color: '#6b7280', display: 'block', marginTop: 12 }}>
          Siguiente reunión
          <select
            value={nextMode}
            onChange={e => setNextMode(e.target.value)}
            style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
          >
            <option value="none">Ninguna / no registrar</option>
            <option value="in_person">Presencial</option>
            <option value="virtual">Virtual (ya agendó o va a agendar)</option>
          </select>
        </label>
        {nextMode !== 'none' ? (
          <>
            <label style={{ fontSize: 12, color: '#6b7280', display: 'block', marginTop: 10 }}>
              Fecha / hora (formato libre)
              <input
                type="text"
                value={nextWhen}
                onChange={e => setNextWhen(e.target.value)}
                placeholder="Ej: Vie 19 dic 10:00am"
                style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
              />
            </label>
            {nextMode === 'in_person' ? (
              <label style={{ fontSize: 12, color: '#6b7280', display: 'block', marginTop: 10 }}>
                Lugar
                <input
                  type="text"
                  value={nextLocation}
                  onChange={e => setNextLocation(e.target.value)}
                  placeholder="Dirección o referencia"
                  style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
                />
              </label>
            ) : null}
          </>
        ) : null}
        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 14px' }}>Cancelar</button>
          <button type="button" className={css.primaryBtn} onClick={save} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
};

const ProspectsTab = ({ consultant, tickets, staleThresholdDays, reload }) => {
  const [selectedId, setSelectedId] = useState(null);
  const [modal, setModal] = useState(null); // null | 'new' | 'outreach' | 'note' | 'link'
  // PR 11: filtros rápidos
  const [filter, setFilter] = useState('all'); // all | stale | scheduled | converted

  const now = Date.now();
  const staleCutoffMs = now - (staleThresholdDays || 14) * 86400000;
  const isStale = t => {
    if (t.convertedToSellerId) return false;
    if (t.status === 'closed') return false;
    const la = t.lastActivityAt || t.updatedAt || t.createdAt;
    if (!la) return true;
    return new Date(la).getTime() < staleCutoffMs;
  };

  const filtered = useMemo(() => {
    switch (filter) {
      case 'stale':
        return tickets.filter(isStale);
      case 'scheduled':
        return tickets.filter(t => t.booking?.status === 'confirmed');
      case 'converted':
        return tickets.filter(t => t.convertedToSellerId);
      default:
        return tickets;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, tickets, staleThresholdDays]);

  const selected = useMemo(
    () => tickets.find(t => t.id === selectedId) || null,
    [tickets, selectedId]
  );

  const openWhatsApp = async t => {
    const r = await api(`/api/ops/consultor/prospects/${t.id}/wa-link`);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos armar el link de WhatsApp.');
      return;
    }
    window.open(r.data.url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      style={{
        display: 'grid',
        // XOLOLO 2026-12-14: auto-fit colapsa a 1 columna en mobile.
        gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
        gap: 20,
      }}
    >
      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 10,
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ fontSize: 12, color: '#6b7280' }}>
            {filtered.length} / {tickets.length} prospecto{tickets.length === 1 ? '' : 's'}
          </div>
          <button type="button" className={css.primaryBtn} onClick={() => setModal('new')}>
            + Registrar prospecto
          </button>
        </div>
        {/* PR 11: filtros rápidos */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: `Todos (${tickets.length})` },
            { key: 'stale', label: `Pendientes >${staleThresholdDays || 14}d (${tickets.filter(isStale).length})` },
            { key: 'scheduled', label: `Con cita (${tickets.filter(t => t.booking?.status === 'confirmed').length})` },
            { key: 'converted', label: `Convertidos (${tickets.filter(t => t.convertedToSellerId).length})` },
          ].map(f => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              style={{
                padding: '4px 10px',
                background: filter === f.key ? '#4f46e5' : '#fff',
                color: filter === f.key ? '#fff' : '#374151',
                border: `1px solid ${filter === f.key ? '#4f46e5' : '#e5e7eb'}`,
                borderRadius: 999,
                cursor: 'pointer',
                fontSize: 11,
                fontWeight: filter === f.key ? 600 : 400,
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {filtered.length === 0 ? (
            <p style={{ color: '#9ca3af', fontSize: 13 }}>No hay prospectos en este filtro.</p>
          ) : null}
          {filtered.map(t => (
            <button
              key={t.id}
              type="button"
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
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 14 }}>{t.requester?.name || '—'}</strong>
                <span style={{ fontSize: 11, color: '#6b7280' }}>{timeAgo(t.createdAt)}</span>
              </div>
              {t.requester?.businessName ? (
                <div style={{ fontSize: 12, color: '#374151', marginTop: 2 }}>{t.requester.businessName}</div>
              ) : null}
              <div style={{ fontSize: 11, color: '#6b7280', marginTop: 4, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ padding: '1px 6px', background: t.source === 'consultant_outbound' ? '#eef2ff' : '#f0fdf4', borderRadius: 999 }}>
                  {SOURCE_LABELS[t.source] || t.source}
                </span>
                <span>{TOPIC_LABELS[t.context?.topic] || t.context?.topic || '-'}</span>
                {t.booking?.status === 'confirmed' ? (
                  <span style={{ color: '#047857' }}>· agendó</span>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      </div>

      <div>
        {!selected ? (
          <p style={{ color: '#9ca3af' }}>Elige un prospecto para ver detalle y acciones.</p>
        ) : (
          <div style={{ padding: 16, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
              <strong>Folio {folio(selected.id)}</strong>
              <span style={{ fontSize: 12, color: '#6b7280' }}>{timeAgo(selected.createdAt)}</span>
            </div>
            <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px', fontSize: 13, margin: 0 }}>
              <dt style={{ color: '#6b7280' }}>Nombre</dt>
              <dd style={{ margin: 0 }}>{selected.requester?.name || '—'}</dd>
              {selected.requester?.businessName ? (
                <>
                  <dt style={{ color: '#6b7280' }}>Negocio</dt>
                  <dd style={{ margin: 0 }}>{selected.requester.businessName}</dd>
                </>
              ) : null}
              {selected.requester?.email ? (
                <>
                  <dt style={{ color: '#6b7280' }}>Email</dt>
                  <dd style={{ margin: 0 }}>
                    <a href={`mailto:${selected.requester.email}`}>{selected.requester.email}</a>
                  </dd>
                </>
              ) : null}
              {selected.requester?.phone ? (
                <>
                  <dt style={{ color: '#6b7280' }}>Teléfono</dt>
                  <dd style={{ margin: 0 }}>{selected.requester.phone}</dd>
                </>
              ) : null}
              {selected.requester?.whatsapp ? (
                <>
                  <dt style={{ color: '#6b7280' }}>WhatsApp</dt>
                  <dd style={{ margin: 0 }}>{selected.requester.whatsapp}</dd>
                </>
              ) : null}
              <dt style={{ color: '#6b7280' }}>Tema</dt>
              <dd style={{ margin: 0 }}>{TOPIC_LABELS[selected.context?.topic] || selected.context?.topic || '-'}</dd>
              <dt style={{ color: '#6b7280' }}>Origen</dt>
              <dd style={{ margin: 0 }}>{SOURCE_LABELS[selected.source] || selected.source}</dd>
            </dl>

            {selected.booking?.status === 'confirmed' ? (
              <div style={{ marginTop: 12, padding: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 6, fontSize: 13 }}>
                <div style={{ fontSize: 11, color: '#047857', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 }}>
                  Videollamada agendada
                </div>
                <div style={{ fontWeight: 600 }}>{fmtWhen(selected.booking.scheduledAtUtc)}</div>
                {selected.booking.meetingUrl ? (
                  <a href={selected.booking.meetingUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: '#047857' }}>
                    {selected.booking.meetingUrl}
                  </a>
                ) : null}
              </div>
            ) : null}

            {selected.nextMeeting ? (
              <div style={{ marginTop: 12, padding: 10, background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 6, fontSize: 13 }}>
                <div style={{ fontSize: 11, color: '#92400e', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 }}>
                  Siguiente reunión ({selected.nextMeeting.mode === 'in_person' ? 'presencial' : 'virtual'})
                </div>
                <div>{selected.nextMeeting.when || '—'}</div>
                {selected.nextMeeting.location ? <div>📍 {selected.nextMeeting.location}</div> : null}
              </div>
            ) : null}

            <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {selected.requester?.email ? (
                <button type="button" onClick={() => setModal('outreach')} style={{ padding: '8px 14px', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
                  Mandar email outreach
                </button>
              ) : null}
              {(selected.requester?.whatsapp || selected.requester?.phone) ? (
                <button type="button" onClick={() => openWhatsApp(selected)} style={{ padding: '8px 14px', background: '#25D366', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
                  WhatsApp
                </button>
              ) : null}
              <button type="button" onClick={() => setModal('note')} style={{ padding: '8px 14px', background: '#fff', border: '1px solid #e5e7eb', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}>
                + Nota / siguiente reunión
              </button>
              {!selected.convertedToSellerId ? (
                <button type="button" onClick={() => setModal('link')} style={{ padding: '8px 14px', background: '#fff', border: '1px solid #047857', color: '#047857', borderRadius: 6, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
                  Marcar como seller
                </button>
              ) : (
                <span style={{ padding: '8px 14px', background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', borderRadius: 6, fontSize: 12, fontWeight: 600 }}>
                  ✓ Seller · <code>{selected.convertedToSellerId.slice(0, 8)}</code>
                </span>
              )}
            </div>

            {Array.isArray(selected.history) && selected.history.length ? (
              <>
                <h3 style={{ marginTop: 20, marginBottom: 8, fontSize: 13, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 0.5 }}>Historial</h3>
                <ul style={{ margin: 0, padding: 0, listStyle: 'none', borderLeft: '2px solid #e5e7eb', paddingLeft: 10 }}>
                  {[...selected.history].reverse().map((h, i) => (
                    <li key={i} style={{ marginBottom: 8, fontSize: 12 }}>
                      <div style={{ color: '#374151' }}>
                        <code style={{ fontSize: 11, color: '#6366f1' }}>{h.type}</code>
                        {h.note ? <> — {h.note}</> : null}
                      </div>
                      <div style={{ color: '#9ca3af', fontSize: 11 }}>
                        {h.by} · {new Date(h.at).toLocaleString('es-MX')}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        )}
      </div>

      {modal === 'new' ? (
        <ProspectModal
          onClose={() => setModal(null)}
          onCreated={t => {
            setModal(null);
            setSelectedId(t.id);
            reload();
          }}
        />
      ) : null}
      {modal === 'outreach' && selected ? (
        <OutreachModal
          ticket={selected}
          consultant={consultant}
          onClose={() => setModal(null)}
          onSent={() => {
            setModal(null);
            reload();
          }}
        />
      ) : null}
      {modal === 'note' && selected ? (
        <NoteModal
          ticket={selected}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            reload();
          }}
        />
      ) : null}
      {modal === 'link' && selected ? (
        <LinkUserModal
          ticket={selected}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            reload();
          }}
        />
      ) : null}
    </div>
  );
};

// ---------------------------------------------------------------------
// Perfil tab
// ---------------------------------------------------------------------

const PerfilTab = ({ consultant, reload }) => {
  const [promo, setPromo] = useState(consultant?.promoVideoUrl || '');
  const [saving, setSaving] = useState(false);
  const [editingHours, setEditingHours] = useState(false);
  const [google, setGoogle] = useState({ loading: true, connected: false, email: null });

  useEffect(() => {
    api('/api/ops/consultor/google/status').then(r => {
      if (r.ok) setGoogle({ loading: false, connected: !!r.data?.connected, email: r.data?.email || null });
      else setGoogle({ loading: false, connected: false, email: null });
    });
    // Si volvemos de callback con ?google=connected|error, mostramos feedback.
    try {
      const qs = new URLSearchParams(window.location.search);
      const g = qs.get('google');
      if (g === 'connected') {
        setTimeout(() => alert('¡Listo! Tu Google Calendar quedó conectado. Las próximas videollamadas se crearán allá con link Meet.'), 200);
      } else if (g === 'error') {
        setTimeout(() => alert('No pudimos completar la conexión con Google. Intenta de nuevo o pide ayuda al admin.'), 200);
      }
      if (g) {
        qs.delete('google');
        qs.delete('reason');
        const clean = window.location.pathname + (qs.toString() ? '?' + qs.toString() : '');
        window.history.replaceState({}, '', clean);
      }
    } catch (_) {
      /* no-op */
    }
  }, []);

  const disconnectGoogle = async () => {
    if (!window.confirm('¿Desconectar Google Calendar? Tus próximas videollamadas usarán Jitsi en vez de Meet.')) return;
    const r = await api('/api/ops/consultor/google/disconnect', { method: 'POST', body: {} });
    if (r.ok) setGoogle({ loading: false, connected: false, email: null });
    else alert('No pudimos desconectar. Intenta de nuevo.');
  };
  const save = async () => {
    setSaving(true);
    const r = await api('/api/ops/consultor/me', {
      method: 'PUT',
      body: { promoVideoUrl: promo },
    });
    setSaving(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos guardar.');
      return;
    }
    reload();
  };
  return (
    <div style={{ maxWidth: 560 }}>
      <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Datos</h3>
      <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px', fontSize: 13 }}>
        <dt style={{ color: '#6b7280' }}>Nombre</dt>
        <dd style={{ margin: 0 }}>{consultant?.displayName || '—'}</dd>
        <dt style={{ color: '#6b7280' }}>Email</dt>
        <dd style={{ margin: 0 }}>{consultant?.email || '—'}</dd>
        <dt style={{ color: '#6b7280' }}>Activo</dt>
        <dd style={{ margin: 0 }}>{consultant?.isActive ? 'Sí' : 'No'}</dd>
        <dt style={{ color: '#6b7280' }}>Estados</dt>
        <dd style={{ margin: 0 }}>{consultant?.specialties?.states?.join(', ') || '—'}</dd>
        <dt style={{ color: '#6b7280' }}>Comunidades</dt>
        <dd style={{ margin: 0 }}>{consultant?.specialties?.communities?.join(', ') || '—'}</dd>
        <dt style={{ color: '#6b7280' }}>Temas</dt>
        <dd style={{ margin: 0 }}>{consultant?.specialties?.topics?.join(', ') || '—'}</dd>
      </dl>
      <p style={{ fontSize: 12, color: '#6b7280', marginTop: 10 }}>
        Para cambiar estos datos pídele a un admin que los edite en <code>/ops/contact → Consultores</code>.
      </p>

      <h3 style={{ margin: '24px 0 6px', fontSize: 16 }}>Video promocional</h3>
      <label style={{ fontSize: 12, color: '#6b7280', display: 'block' }}>
        URL (YouTube, Loom, Vimeo, etc.)
        <input
          type="url"
          value={promo}
          onChange={e => setPromo(e.target.value.trim())}
          placeholder="https://youtube.com/..."
          style={{ width: '100%', padding: 8, marginTop: 4, border: '1px solid #e5e7eb', borderRadius: 6 }}
        />
      </label>
      <span style={{ fontSize: 11, color: '#6b7280' }}>
        Se usa como default al mandar outreach. Puedes sobreescribirlo por envío.
      </span>

      <h3 style={{ margin: '24px 0 6px', fontSize: 16 }}>Horarios de videollamada</h3>
      <p style={{ fontSize: 13, color: '#374151', margin: 0, lineHeight: 1.5 }}>
        Define tus horarios recurrentes por día. Los prospectos de seller eligen un slot libre y reciben un invite de calendario con link de videollamada (Google Meet si conectaste tu Google Calendar abajo; si no, Jitsi).
      </p>
      <button
        type="button"
        onClick={() => setEditingHours(true)}
        style={{
          marginTop: 10,
          padding: '8px 16px',
          background: '#4f46e5',
          color: '#fff',
          border: 'none',
          borderRadius: 6,
          cursor: 'pointer',
          fontSize: 13,
          fontWeight: 600,
        }}
      >
        Configurar mis horarios
      </button>
      {editingHours ? (
        <AvailabilityEditor
          apiBasePath="/api/ops/consultor/me"
          onClose={() => setEditingHours(false)}
        />
      ) : null}

      <h3 style={{ margin: '28px 0 6px', fontSize: 16 }}>Google Calendar + Meet</h3>
      <p style={{ fontSize: 13, color: '#374151', margin: '0 0 10px', lineHeight: 1.5 }}>
        Si conectas tu Google Calendar, las videollamadas agendadas se crearán allá con link Meet nativo (en lugar de Jitsi) y aparecerán automático en tu agenda de Gmail.
      </p>
      {google.loading ? (
        <p style={{ fontSize: 13, color: '#6b7280' }}>Cargando estado…</p>
      ) : google.connected ? (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span
            style={{
              padding: '6px 12px',
              background: '#ecfdf5',
              border: '1px solid #a7f3d0',
              color: '#065f46',
              borderRadius: 6,
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            ✓ Conectado{google.email ? ` como ${google.email}` : ''}
          </span>
          <button
            type="button"
            onClick={disconnectGoogle}
            style={{
              padding: '8px 14px',
              background: '#fff',
              border: '1px solid #b91c1c',
              color: '#b91c1c',
              borderRadius: 6,
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            Desconectar
          </button>
        </div>
      ) : (
        <a
          href={`${apiBaseUrl()}/api/ops/consultor/google/authorize`}
          style={{
            display: 'inline-block',
            padding: '10px 18px',
            background: '#4285F4',
            color: '#fff',
            textDecoration: 'none',
            borderRadius: 6,
            fontSize: 14,
            fontWeight: 600,
          }}
        >
          Conectar Google Calendar
        </a>
      )}

      <div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end' }}>
        <button type="button" className={css.primaryBtn} onClick={save} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------
// Sellers activity tab (PR 13)
// ---------------------------------------------------------------------

const fmtMoney = cents => {
  if (!Number.isFinite(cents)) return '—';
  const pesos = cents / 100;
  return pesos.toLocaleString('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 0,
  });
};

const daysSince = iso => {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  return Math.floor(ms / 86400000);
};

const SellersActivityTab = ({ sellerTickets }) => {
  const [state, setState] = useState({ loading: true, items: [], totals: null, error: null });

  useEffect(() => {
    if (!sellerTickets.length) {
      setState({ loading: false, items: [], totals: null, error: null });
      return;
    }
    setState(s => ({ ...s, loading: true }));
    api('/api/ops/consultor/sellers-activity').then(r => {
      if (!r.ok) {
        setState({ loading: false, items: [], totals: null, error: r.data?.error || 'load_failed' });
        return;
      }
      setState({
        loading: false,
        items: r.data.items || [],
        totals: r.data.totals || null,
        error: null,
      });
    });
  }, [sellerTickets.length]);

  if (!sellerTickets.length) {
    return (
      <p style={{ color: '#9ca3af' }}>
        Aún no tienes prospectos convertidos en sellers Xololo. Cuando un prospecto se registra con
        el mismo email con que lo captaste, aparecerá aquí.
      </p>
    );
  }

  if (state.loading) {
    return <p style={{ color: '#6b7280' }}>Cargando actividad…</p>;
  }

  if (state.error) {
    return <p style={{ color: '#991b1b' }}>Error: {state.error}</p>;
  }

  const totals = state.totals || {};

  return (
    <div>
      {/* Totales agregados */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: 10,
          marginBottom: 20,
        }}
      >
        <div style={{ padding: 10, background: '#f3f4f6', borderRadius: 8 }}>
          <div style={{ fontSize: 11, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 0.4 }}>
            Mis sellers
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#111827' }}>{state.items.length}</div>
        </div>
        <div style={{ padding: 10, background: '#f3f4f6', borderRadius: 8 }}>
          <div style={{ fontSize: 11, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 0.4 }}>
            Listings activos
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#111827' }}>{totals.activeListings || 0}</div>
        </div>
        <div style={{ padding: 10, background: '#f0fdf4', borderRadius: 8 }}>
          <div style={{ fontSize: 11, color: '#047857', textTransform: 'uppercase', letterSpacing: 0.4 }}>
            Ventas (lifetime)
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#047857' }}>{totals.ordersTotal || 0}</div>
          <div style={{ fontSize: 11, color: '#6b7280' }}>
            GMV {fmtMoney(totals.gmvLifetimeCents || 0)}
          </div>
        </div>
        <div style={{ padding: 10, background: '#eff6ff', borderRadius: 8 }}>
          <div style={{ fontSize: 11, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: 0.4 }}>
            Mes en curso
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#1d4ed8' }}>{totals.ordersMTD || 0}</div>
          <div style={{ fontSize: 11, color: '#6b7280' }}>
            GMV {fmtMoney(totals.gmvMTDCents || 0)}
          </div>
        </div>
      </div>

      {/* Lista por seller */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {state.items.map(it => {
          const a = it.activity || {};
          const daysIdle = daysSince(a.lastSaleAt);
          const stale = daysIdle != null && daysIdle > 30;
          return (
            <div
              key={it.sellerUserId}
              style={{
                padding: 12,
                background: '#fff',
                border: '1px solid #e5e7eb',
                borderRadius: 8,
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) auto',
                gap: 12,
                alignItems: 'start',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <strong>{it.ticket?.requester?.name || '—'}</strong>
                  {it.ticket?.requester?.businessName ? (
                    <span style={{ fontSize: 12, color: '#6b7280' }}>· {it.ticket.requester.businessName}</span>
                  ) : null}
                </div>
                <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>
                  Folio {it.ticket?.folio} · Convertido {it.ticket?.convertedAt ? new Date(it.ticket.convertedAt).toLocaleDateString('es-MX') : '—'}
                </div>
                <div style={{ fontSize: 12, color: '#374151', marginTop: 6, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <span>{a.activeListings || 0} listings</span>
                  <span>{a.ordersTotal || 0} ventas · {fmtMoney(a.gmvLifetimeCents || 0)}</span>
                  <span style={{ color: '#1d4ed8' }}>
                    MTD: {a.ordersMTD || 0} · {fmtMoney(a.gmvMTDCents || 0)}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: '#6b7280', marginTop: 4 }}>
                  {a.lastSaleAt ? (
                    <>
                      Última venta: {new Date(a.lastSaleAt).toLocaleDateString('es-MX')}
                      {daysIdle != null && ` (hace ${daysIdle}d)`}
                    </>
                  ) : (
                    'Sin ventas aún'
                  )}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                {stale ? (
                  <span style={{ padding: '2px 8px', background: '#fef3c7', color: '#92400e', fontSize: 11, borderRadius: 999, fontWeight: 600 }}>
                    Dormido {daysIdle}d
                  </span>
                ) : (a.ordersMTD || 0) > 0 ? (
                  <span style={{ padding: '2px 8px', background: '#ecfdf5', color: '#047857', fontSize: 11, borderRadius: 999, fontWeight: 600 }}>
                    Activo
                  </span>
                ) : (
                  <span style={{ padding: '2px 8px', background: '#f3f4f6', color: '#6b7280', fontSize: 11, borderRadius: 999 }}>
                    Nuevo
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------
// Root
// ---------------------------------------------------------------------

const ConsultorView = ({ onBack }) => {
  const [state, setState] = useState({ loading: true, consultant: null, stats: null, error: null });
  const [tickets, setTickets] = useState([]);
  const [staleThresholdDays, setStaleThresholdDays] = useState(14);
  const [tab, setTab] = useState('prospects');

  const load = useCallback(() => {
    setState(s => ({ ...s, loading: true }));
    Promise.all([
      api('/api/ops/consultor/me'),
      api('/api/ops/consultor/tickets'),
    ]).then(([meRes, ticketsRes]) => {
      if (!meRes.ok) {
        setState({
          loading: false,
          consultant: null,
          stats: null,
          error: meRes.data?.error || 'load_failed',
        });
        return;
      }
      setState({
        loading: false,
        consultant: meRes.data.consultant,
        stats: meRes.data.stats,
        error: null,
      });
      setTickets(ticketsRes.ok ? ticketsRes.data.items || [] : []);
      if (ticketsRes.ok && ticketsRes.data.staleThresholdDays) {
        setStaleThresholdDays(ticketsRes.data.staleThresholdDays);
      }
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state.loading) return <div className={css.cardFull}><p>Cargando…</p></div>;

  if (state.error === 'consultant_not_found') {
    return (
      <div className={css.cardFull}>
        <button type="button" className={css.backBtn} onClick={onBack}>← Volver</button>
        <h1 className={css.title}>Mi dashboard de consultor</h1>
        <p className={css.subtitle} style={{ color: '#991b1b' }}>
          No estás registrado como consultor Xololo. Pide a un admin que te agregue en <code>/ops/contact → Consultores</code> usando tu email <strong>{state.error}</strong>.
        </p>
      </div>
    );
  }

  if (state.error) {
    return (
      <div className={css.cardFull}>
        <button type="button" className={css.backBtn} onClick={onBack}>← Volver</button>
        <p style={{ color: '#991b1b' }}>Error: {state.error}</p>
      </div>
    );
  }

  const stats = state.stats || { total: 0, open: 0, scheduled: 0, converted: 0 };
  const sellerTickets = tickets.filter(t => t.convertedToSellerId);

  const StatCard = ({ label, value, sub, bg, color }) => (
    <div
      style={{
        padding: 12,
        background: bg || '#fff',
        border: '1px solid #e5e7eb',
        borderRadius: 10,
        minWidth: 0,
      }}
    >
      <div style={{ fontSize: 11, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 }}>
        {label}
      </div>
      <div style={{ fontSize: 24, fontWeight: 700, color: color || '#111827' }}>{value}</div>
      {sub ? <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>{sub}</div> : null}
    </div>
  );

  return (
    <div className={css.cardFull}>
      <button type="button" className={css.backBtn} onClick={onBack}>← Volver</button>
      <h1 className={css.title}>Mi dashboard · {state.consultant?.displayName || state.consultant?.email}</h1>
      <p className={css.subtitle}>
        {stats.total} prospecto{stats.total === 1 ? '' : 's'} en total · {stats.createdThisMonth} este mes
      </p>

      {/* PR 11: stat cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, marginBottom: 24 }}>
        <StatCard
          label="Abiertos"
          value={stats.open}
          sub={`${stats.scheduled} con cita`}
        />
        <StatCard
          label="Conversión"
          value={`${stats.conversionRatePct || 0}%`}
          sub={`${stats.converted} de ${stats.total}`}
          bg="#f0fdf4"
          color="#047857"
        />
        <StatCard
          label="Días a convertir"
          value={stats.avgDaysToConvert != null ? `${stats.avgDaysToConvert}d` : '—'}
          sub={stats.converted ? `promedio de ${stats.converted}` : 'aún sin conversiones'}
        />
        <StatCard
          label={`Pendientes >${stats.staleThresholdDays || 14}d`}
          value={stats.staleCount || 0}
          sub="sin actividad reciente"
          bg={stats.staleCount ? '#fef3c7' : '#fff'}
          color={stats.staleCount ? '#92400e' : '#111827'}
        />
      </div>

      <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid #e5e7eb', marginBottom: 20, flexWrap: 'wrap' }}>
        {[
          { key: 'prospects', label: `Prospectos (${tickets.length})` },
          { key: 'portfolio', label: 'Mi cartera' },
          { key: 'comisiones', label: '💰 Mis comisiones' },
          { key: 'sellers', label: `Actividad sellers (${sellerTickets.length})` },
          { key: 'perfil', label: 'Mi perfil' },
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

      {tab === 'prospects' ? (
        <ProspectsTab
          consultant={state.consultant}
          tickets={tickets}
          staleThresholdDays={staleThresholdDays}
          reload={load}
        />
      ) : tab === 'portfolio' ? (
        <PortfolioTab />
      ) : tab === 'comisiones' ? (
        <CommissionsPanel apiPath="/api/ops/consultor/me/commissions" />
      ) : tab === 'sellers' ? (
        <SellersActivityTab sellerTickets={sellerTickets} />
      ) : (
        <PerfilTab consultant={state.consultant} reload={load} />
      )}
    </div>
  );
};

// XOLOLO 2026-12-15 — PR 16b + 16c: Mi cartera (sellers asignados +
// convertidos) con badge de pre-renovación y upsell.
const RENEWAL_BAND = {
  past_due: { label: 'Vencido · atrasado', bg: '#fee2e2', fg: '#991b1b', border: '#fca5a5' },
  expired: { label: 'Plan vencido', bg: '#fef3c7', fg: '#92400e', border: '#fcd34d' },
  due_soon: { label: 'Vence < 14 días', bg: '#fed7aa', fg: '#9a3412', border: '#fdba74' },
  upcoming: { label: 'Vence 15–30 días', bg: '#fef3c7', fg: '#854d0e', border: '#fde68a' },
  healthy: { label: 'Al día', bg: '#dcfce7', fg: '#166534', border: '#86efac' },
};

// Etiquetas de upsell transversales (pueden coexistir con renovación).
const OPPORTUNITY_TAG = {
  casual_to_plan: {
    label: 'SM ocasional',
    hint: 'Casual reseller — oportunidad de subir a plan Starter si vende volumen',
    // "crema" pedida por earias
    bg: '#fdf6e3',
    fg: '#78350f',
    border: '#fde68a',
  },
  monthly_to_annual: {
    label: 'Pasar a anual',
    hint: 'Paga mensual — oportunidad de convertir a plan anual',
    bg: '#dbeafe',
    fg: '#1e3a8a',
    border: '#93c5fd',
  },
  starter_to_enterprise: {
    label: 'Pasar a Empresarial',
    hint: 'Starter activo — oportunidad de upgrade a Empresarial',
    bg: '#ede9fe',
    fg: '#5b21b6',
    border: '#c4b5fd',
  },
};

const PortfolioTab = () => {
  const [state, setState] = useState({ loading: true, items: [], opportunities: 0, totalsByBand: {} });
  const [filter, setFilter] = useState('all'); // 'all' | 'opportunities' | band

  useEffect(() => {
    setState({ loading: true, items: [], opportunities: 0, totalsByBand: {} });
    fetch(`${apiBaseUrl()}/api/ops/consultor/portfolio`, { credentials: 'include' })
      .then(r => r.json().catch(() => ({})))
      .then(d =>
        setState({
          loading: false,
          items: d?.items || [],
          opportunities: d?.opportunities || 0,
          totalsByBand: d?.totalsByBand || {},
        })
      );
  }, []);

  if (state.loading) return <p>Cargando cartera…</p>;
  if (!state.items.length) {
    return (
      <div style={{ padding: 24, background: '#f9fafb', borderRadius: 8, textAlign: 'center' }}>
        <p style={{ margin: 0, color: '#6b7280' }}>
          Aún no tienes sellers en tu cartera. Los sellers aparecen aquí cuando:
        </p>
        <ul style={{ margin: '12px auto', textAlign: 'left', maxWidth: 440, color: '#6b7280', fontSize: 13 }}>
          <li>Un super admin te los asigna desde /ops/users</li>
          <li>Un prospecto tuyo convierte en seller (auto-link)</li>
        </ul>
      </div>
    );
  }

  const sourceLabel = sources => {
    if (sources.includes('explicit') && sources.includes('converted')) return 'Asignado + convertido';
    if (sources.includes('explicit')) return 'Asignado';
    return 'Convertido';
  };

  const visible = state.items.filter(r => {
    if (filter === 'all') return true;
    if (filter === 'opportunities') return r.renewal?.isOpportunity;
    if (filter.startsWith('tag:')) {
      const tag = filter.slice(4);
      return (r.renewal?.opportunityTags || []).includes(tag);
    }
    return r.renewal?.band === filter;
  });

  // Totales por etiqueta de upsell (derivado en cliente para no
  // sobrecargar la respuesta server).
  const tagCounts = state.items.reduce((acc, r) => {
    (r.renewal?.opportunityTags || []).forEach(t => {
      acc[t] = (acc[t] || 0) + 1;
    });
    return acc;
  }, {});

  return (
    <div>
      {/* Banner oportunidades */}
      {state.opportunities > 0 ? (
        <div
          style={{
            padding: '12px 14px',
            marginBottom: 14,
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 8,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontSize: 13, color: '#7f1d1d' }}>
            <strong>🔔 {state.opportunities}</strong>{' '}
            seller{state.opportunities === 1 ? '' : 's'} con plan por vencer y sin contacto reciente.
            Buen momento para llamar y renovar.
          </div>
          <button
            type="button"
            onClick={() => setFilter(filter === 'opportunities' ? 'all' : 'opportunities')}
            style={{
              padding: '6px 12px',
              background: filter === 'opportunities' ? '#991b1b' : '#fff',
              color: filter === 'opportunities' ? '#fff' : '#991b1b',
              border: '1px solid #fca5a5',
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {filter === 'opportunities' ? 'Ver todos' : 'Ver oportunidades'}
          </button>
        </div>
      ) : null}

      {/* Barra de filtros por banda */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        {[
          { key: 'all', label: `Todos (${state.items.length})` },
          { key: 'past_due', label: `Vencidos (${state.totalsByBand.past_due || 0})`, hideIfZero: true },
          { key: 'due_soon', label: `<14 días (${state.totalsByBand.due_soon || 0})`, hideIfZero: true },
          { key: 'upcoming', label: `15–30 días (${state.totalsByBand.upcoming || 0})`, hideIfZero: true },
          { key: 'healthy', label: `Al día (${state.totalsByBand.healthy || 0})`, hideIfZero: true },
        ]
          .filter(f => !f.hideIfZero || (state.totalsByBand[f.key] || 0) > 0)
          .map(f => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              style={{
                padding: '4px 10px',
                background: filter === f.key ? '#4f46e5' : '#f3f4f6',
                color: filter === f.key ? '#fff' : '#374151',
                border: `1px solid ${filter === f.key ? '#4f46e5' : '#e5e7eb'}`,
                borderRadius: 999,
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              {f.label}
            </button>
          ))}
      </div>

      {/* Barra de filtros por etiqueta de upsell */}
      {Object.keys(tagCounts).length > 0 ? (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          <span style={{ fontSize: 11, color: '#6b7280', alignSelf: 'center' }}>Upsell:</span>
          {Object.entries(tagCounts).map(([tag, count]) => {
            const cfg = OPPORTUNITY_TAG[tag];
            if (!cfg) return null;
            const key = `tag:${tag}`;
            const active = filter === key;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setFilter(active ? 'all' : key)}
                title={cfg.hint}
                style={{
                  padding: '4px 10px',
                  background: active ? cfg.fg : cfg.bg,
                  color: active ? '#fff' : cfg.fg,
                  border: `1px solid ${cfg.border}`,
                  borderRadius: 999,
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                {cfg.label} ({count})
              </button>
            );
          })}
        </div>
      ) : null}

      <div style={{ marginBottom: 12, fontSize: 13, color: '#6b7280' }}>
        {visible.length} seller{visible.length === 1 ? '' : 's'}
        {filter !== 'all' ? ' filtrado' + (visible.length === 1 ? '' : 's') : ''} / {state.items.length} en tu cartera
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
              <th style={{ textAlign: 'left', padding: '8px 10px' }}>Seller</th>
              <th style={{ textAlign: 'left', padding: '8px 10px' }}>Tipo</th>
              <th style={{ textAlign: 'left', padding: '8px 10px' }}>Plan</th>
              <th style={{ textAlign: 'left', padding: '8px 10px' }}>Renovación</th>
              <th style={{ textAlign: 'left', padding: '8px 10px' }}>Oportunidad</th>
              <th style={{ textAlign: 'left', padding: '8px 10px' }}>Último contacto</th>
              <th style={{ textAlign: 'left', padding: '8px 10px' }}></th>
            </tr>
          </thead>
          <tbody>
            {visible.map(row => {
              const s = row.snapshot || {};
              const r = row.renewal || {};
              const bandCfg = RENEWAL_BAND[r.band] || RENEWAL_BAND.healthy;
              return (
                <tr
                  key={row.sellerUserId}
                  style={{
                    borderBottom: '1px solid #f3f4f6',
                    background: r.isOpportunity ? '#fffbf0' : undefined,
                  }}
                >
                  <td style={{ padding: '8px 10px' }}>
                    <strong>{s.displayName || row.sellerUserId}</strong>
                    {s.email ? (
                      <div style={{ fontSize: 11, color: '#6b7280' }}>{s.email}</div>
                    ) : null}
                  </td>
                  <td style={{ padding: '8px 10px' }}>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: 0.3,
                        padding: '2px 7px',
                        borderRadius: 3,
                        background: s.sellerMode === 'casual_reseller' ? '#fef3c7' : '#dbeafe',
                        color: s.sellerMode === 'casual_reseller' ? '#92400e' : '#1e40af',
                      }}
                    >
                      {s.sellerMode === 'casual_reseller' ? 'Casual' : 'Seller'}
                    </span>
                    {s.verified ? (
                      <span style={{ marginLeft: 6, fontSize: 11, color: '#16a34a' }}>✓</span>
                    ) : null}
                  </td>
                  <td style={{ padding: '8px 10px' }}>
                    {s.subscription?.tier || s.subscription?.status || '—'}
                  </td>
                  <td style={{ padding: '8px 10px' }}>
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 3,
                        background: bandCfg.bg,
                        color: bandCfg.fg,
                        border: `1px solid ${bandCfg.border}`,
                        fontSize: 11,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {bandCfg.label}
                    </span>
                    {r.daysToRenewal != null && r.band !== 'healthy' ? (
                      <div style={{ fontSize: 10, color: '#6b7280', marginTop: 2 }}>
                        {r.daysToRenewal >= 0
                          ? `${r.daysToRenewal}d restantes`
                          : `${Math.abs(r.daysToRenewal)}d atrasado`}
                      </div>
                    ) : null}
                  </td>
                  <td style={{ padding: '8px 10px' }}>
                    {(r.opportunityTags || []).length === 0 ? (
                      <span style={{ fontSize: 11, color: '#9ca3af' }}>—</span>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {r.opportunityTags.map(tag => {
                          const cfg = OPPORTUNITY_TAG[tag];
                          if (!cfg) return null;
                          return (
                            <span
                              key={tag}
                              title={cfg.hint}
                              style={{
                                padding: '2px 8px',
                                borderRadius: 3,
                                background: cfg.bg,
                                color: cfg.fg,
                                border: `1px solid ${cfg.border}`,
                                fontSize: 10,
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                                width: 'fit-content',
                              }}
                            >
                              {cfg.label}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '8px 10px', fontSize: 11, color: '#6b7280' }}>
                    {r.daysSinceLastTicket == null
                      ? 'Sin contacto'
                      : r.daysSinceLastTicket === 0
                      ? 'Hoy'
                      : `hace ${r.daysSinceLastTicket}d`}
                    <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 2 }}>
                      {sourceLabel(row.source || [])}
                    </div>
                  </td>
                  <td style={{ padding: '8px 10px' }}>
                    <a
                      href={`/ops/users?user=${encodeURIComponent(row.sellerUserId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-block',
                        padding: '4px 10px',
                        background: '#4f46e5',
                        color: '#fff',
                        borderRadius: 4,
                        fontSize: 11,
                        fontWeight: 600,
                        textDecoration: 'none',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Ver 360 ↗
                    </a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default ConsultorView;
