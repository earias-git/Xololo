// XOLOLO 2026-12-15 — Xololo CRM PR 16b — secciones nuevas para el 360.
//
// Dos sub-componentes que se montan dentro de UserDrawer.js:
//
//   <ConsultantAssignmentSection userId={sellerUserId} /> — super admin
//     asigna / cambia / quita el consultor Xololo del seller.
//
//   <CrmHistorySection userId={sellerUserId} /> — lista de tickets de
//     contacto / soporte del seller con status, modalidad, rating.

import React, { useCallback, useEffect, useState } from 'react';

import { apiBaseUrl } from '../../util/api';

import css from './UsersView.module.css';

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

const folio = id => (id || '').slice(0, 8).toUpperCase();

const fmtDate = iso =>
  iso ? new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

// ---------------------------------------------------------------------
// ConsultantAssignmentSection
// ---------------------------------------------------------------------

export const ConsultantAssignmentSection = ({ userId }) => {
  const [state, setState] = useState({ loading: true, assignment: null, consultant: null });
  const [consultants, setConsultants] = useState([]);
  const [pick, setPick] = useState('');
  const [saving, setSaving] = useState(false);
  // XOLOLO 2026-12-15 — PR 16d fix: solo super_admin/admin puede editar
  // la asignación (cambia comisiones). Consultor ve read-only.
  const [canEdit, setCanEdit] = useState(false);

  const load = useCallback(() => {
    if (!userId) return;
    setState(s => ({ ...s, loading: true }));
    // El endpoint /active es admin-only; si da 403 significa que no soy
    // admin y ocultamos los controles de edición.
    Promise.all([
      api(`/api/admin/users/${userId}/consultant`),
      api('/api/admin/consultants/active'),
      api('/api/admin/auth/me'),
    ]).then(([a, c, me]) => {
      setState({
        loading: false,
        assignment: a.ok ? a.data?.assignment || null : null,
        consultant: a.ok ? a.data?.consultant || null : null,
      });
      if (c.ok) setConsultants(c.data?.items || []);
      setPick(a.ok ? a.data?.assignment?.userId || '' : '');
      const role = me.ok ? me.data?.operator?.role : null;
      setCanEdit(role === 'super_admin' || role === 'admin');
    });
  }, [userId]);

  useEffect(load, [load]);

  const save = async () => {
    if (!pick) return;
    setSaving(true);
    const r = await api(`/api/admin/users/${userId}/consultant`, {
      method: 'POST',
      body: { consultantUserId: pick },
    });
    setSaving(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos asignar');
      return;
    }
    load();
  };

  const clear = async () => {
    if (!window.confirm('¿Quitar consultor asignado a este seller?')) return;
    setSaving(true);
    const r = await api(`/api/admin/users/${userId}/consultant`, { method: 'DELETE' });
    setSaving(false);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos quitar');
      return;
    }
    load();
  };

  const isAssigned = !!state.assignment?.userId;
  const historyEntries = Array.isArray(state.assignment?.history)
    ? state.assignment.history.slice().reverse().slice(0, 5)
    : [];

  return (
    <section className={css.section}>
      <h3 className={css.sectionTitle}>Consultor Xololo asignado</h3>
      {state.loading ? (
        <p className={css.muted}>Cargando…</p>
      ) : (
        <>
          <div style={{ marginBottom: 12 }}>
            {isAssigned ? (
              <div
                style={{
                  padding: '10px 12px',
                  background: '#eef2ff',
                  border: '1px solid #c7d2fe',
                  borderRadius: 6,
                  fontSize: 13,
                }}
              >
                <div style={{ fontWeight: 600, color: '#3730a3' }}>
                  → {state.consultant?.displayName || state.consultant?.email || state.assignment.userId}
                </div>
                <div style={{ fontSize: 11, color: '#6366f1', marginTop: 2 }}>
                  {state.assignment.assignmentType === 'auto' ? 'Asignación automática' : 'Asignación manual'}
                  {state.assignment.assignedAt ? ` · desde ${fmtDate(state.assignment.assignedAt)}` : ''}
                  {state.assignment.assignedBy ? ` · por ${state.assignment.assignedBy}` : ''}
                </div>
              </div>
            ) : (
              <p className={css.muted}>Sin consultor asignado todavía.</p>
            )}
          </div>

          {canEdit ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                value={pick}
                onChange={e => setPick(e.target.value)}
                disabled={saving}
                style={{
                  padding: '6px 10px',
                  fontSize: 13,
                  border: '1px solid #e5e7eb',
                  borderRadius: 6,
                  minWidth: 220,
                }}
              >
                <option value="">— elige consultor —</option>
                {consultants.map(c => (
                  <option key={c.userId} value={c.userId}>
                    {c.displayName || c.email}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={save}
                disabled={saving || !pick || pick === state.assignment?.userId}
                style={{
                  padding: '6px 14px',
                  background: '#4f46e5',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: saving ? 'wait' : 'pointer',
                  opacity: !pick || pick === state.assignment?.userId ? 0.6 : 1,
                }}
              >
                {isAssigned ? 'Cambiar' : 'Asignar'}
              </button>
              {isAssigned ? (
                <button
                  type="button"
                  onClick={clear}
                  disabled={saving}
                  style={{
                    padding: '6px 14px',
                    background: '#fff',
                    color: '#991b1b',
                    border: '1px solid #fca5a5',
                    borderRadius: 6,
                    fontSize: 13,
                    cursor: saving ? 'wait' : 'pointer',
                  }}
                >
                  Quitar
                </button>
              ) : null}
            </div>
          ) : (
            <p style={{ fontSize: 11, color: '#6b7280', fontStyle: 'italic', margin: 0 }}>
              Solo super admin puede cambiar la asignación del seller (afecta comisiones).
            </p>
          )}

          {historyEntries.length > 0 ? (
            <details style={{ marginTop: 12 }}>
              <summary style={{ fontSize: 12, color: '#6b7280', cursor: 'pointer' }}>
                Historial ({state.assignment.history.length})
              </summary>
              <ul style={{ margin: '8px 0 0', padding: '0 0 0 18px', fontSize: 12, color: '#374151' }}>
                {historyEntries.map((h, i) => (
                  <li key={i} style={{ marginBottom: 2 }}>
                    <strong>{h.action}</strong> {h.at ? `· ${fmtDate(h.at)}` : ''}
                    {h.by ? ` · ${h.by}` : ''}
                    {h.type ? ` · ${h.type}` : ''}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------
// CrmHistorySection
// ---------------------------------------------------------------------

const STATUS_LABEL = {
  open: 'Abierto',
  in_progress: 'En proceso',
  resolved: 'Resuelto',
  closed: 'Cerrado',
};

const STATUS_COLOR = {
  open: '#1d4ed8',
  in_progress: '#a16207',
  resolved: '#16a34a',
  closed: '#6b7280',
};

const PREF_ICON = { call: '📞', video: '🎥', inperson: '🤝' };

export const CrmHistorySection = ({ userId }) => {
  const [state, setState] = useState({ loading: true, items: [] });

  useEffect(() => {
    if (!userId) return;
    setState({ loading: true, items: [] });
    api(`/api/admin/contact/by-seller/${userId}`).then(r => {
      setState({ loading: false, items: r.ok ? r.data?.items || [] : [] });
    });
  }, [userId]);

  return (
    <section className={css.section}>
      <h3 className={css.sectionTitle}>Historial CRM ({state.loading ? '…' : state.items.length})</h3>
      {state.loading ? (
        <p className={css.muted}>Cargando…</p>
      ) : state.items.length === 0 ? (
        <p className={css.muted}>Sin interacciones de soporte / consultoría registradas.</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {state.items.map(t => {
            const prefs = Array.isArray(t.context?.contactPreferences) ? t.context.contactPreferences : [];
            const resolvedStars = t.resolution?.rating
              ? '★'.repeat(t.resolution.rating) + '☆'.repeat(5 - t.resolution.rating)
              : null;
            return (
              <li
                key={t.id}
                style={{
                  padding: '10px 12px',
                  marginBottom: 6,
                  background: '#f9fafb',
                  border: '1px solid #e5e7eb',
                  borderRadius: 6,
                  fontSize: 13,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 13 }}>{folio(t.id)}</strong>
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: 0.4,
                      padding: '2px 7px',
                      borderRadius: 3,
                      color: '#fff',
                      background: STATUS_COLOR[t.status] || '#6b7280',
                    }}
                  >
                    {STATUS_LABEL[t.status] || t.status}
                  </span>
                </div>
                <div style={{ marginTop: 4, color: '#374151' }}>
                  {t.context?.topic ? <span>{t.context.topic} · </span> : null}
                  {prefs.length > 0 ? (
                    <span>{prefs.map(p => PREF_ICON[p] || '').join(' ')} </span>
                  ) : null}
                  {fmtDate(t.createdAt)}
                </div>
                {resolvedStars ? (
                  <div style={{ marginTop: 4, fontSize: 12, color: '#f59e0b' }}>
                    {resolvedStars} <span style={{ color: '#6b7280' }}>· {t.resolution?.resolvedBy || '—'}</span>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default { ConsultantAssignmentSection, CrmHistorySection };
