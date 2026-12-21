import React, { useEffect, useMemo, useState } from 'react';
import { apiBaseUrl } from '../../util/api';

// XOLOLO ADR-013 PR E — Historial de transferencias de cartera.
//
// Reusable:
//   <PortfolioTransferHistoryPanel scope="consultant" userId={cxUserId} />
//   <PortfolioTransferHistoryPanel scope="seller" userId={sellerUserId} />
//
// Opcionalmente ofrece diálogo para crear transferencia nueva cuando
// el scope es "seller" (admin reasigna desde el drawer 360 del seller).

const api = async (path, opts = {}) => {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method: opts.method || 'GET',
    credentials: 'include',
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
};

const formatDate = iso => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('es-MX', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch (_) {
    return iso;
  }
};

const DIRECTION_LABEL = {
  received: '⬇ Recibido',
  released: '⬆ Cedido',
};
const DIRECTION_COLOR = {
  received: '#047857',
  released: '#991b1b',
};

const PortfolioTransferHistoryPanel = ({ scope, userId }) => {
  const [items, setItems] = useState([]);
  const [labels, setLabels] = useState({ reasons: {}, subreasons: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const endpoint =
    scope === 'seller'
      ? `/api/admin/portfolio/history/seller/${userId}`
      : `/api/admin/portfolio/history/consultant/${userId}`;

  const load = async () => {
    setLoading(true);
    const [h, r] = await Promise.all([
      api(endpoint),
      api('/api/admin/portfolio/reasons'),
    ]);
    if (h.ok) {
      setItems(Array.isArray(h.data?.items) ? h.data.items : []);
      setError(null);
    } else {
      setError(h.data?.error || 'error');
    }
    if (r.ok) setLabels(r.data?.labels || { reasons: {}, subreasons: {} });
    setLoading(false);
  };

  useEffect(() => {
    if (userId) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, userId]);

  if (!userId) return null;
  if (loading) return <p style={{ color: '#6b7280' }}>Cargando historial…</p>;
  if (error) return <p style={{ color: '#991b1b' }}>Error: {String(error)}</p>;

  return (
    <div>
      {items.length === 0 ? (
        <p style={{ color: '#6b7280', fontSize: 13 }}>
          Sin movimientos registrados en el historial.
        </p>
      ) : (
        <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left', borderBottom: '1px solid #e5e7eb', color: '#6b7280' }}>
              <th style={{ padding: '6px 4px' }}>Fecha</th>
              {scope === 'consultant' ? (
                <th style={{ padding: '6px 4px' }}>Dir.</th>
              ) : null}
              <th style={{ padding: '6px 4px' }}>De</th>
              <th style={{ padding: '6px 4px' }}>A</th>
              {scope === 'consultant' ? (
                <th style={{ padding: '6px 4px' }}>Seller</th>
              ) : null}
              <th style={{ padding: '6px 4px' }}>Razón</th>
              <th style={{ padding: '6px 4px' }}>Nota</th>
              <th style={{ padding: '6px 4px' }}>Por</th>
            </tr>
          </thead>
          <tbody>
            {items.map(t => {
              const reasonLabel = labels.reasons?.[t.reason] || t.reason || '—';
              const subLabel = t.subreason ? labels.subreasons?.[t.subreason] || t.subreason : null;
              return (
                <tr key={t.transferId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '6px 4px', whiteSpace: 'nowrap' }}>
                    {formatDate(t.createdAt)}
                  </td>
                  {scope === 'consultant' ? (
                    <td
                      style={{
                        padding: '6px 4px',
                        color: DIRECTION_COLOR[t.direction] || '#111827',
                        fontWeight: 600,
                      }}
                    >
                      {DIRECTION_LABEL[t.direction] || t.direction}
                    </td>
                  ) : null}
                  <td style={{ padding: '6px 4px' }}>
                    {t.fromConsultantSnapshot?.displayName || t.fromConsultantUserId || '— (sin consultor)'}
                  </td>
                  <td style={{ padding: '6px 4px' }}>
                    {t.toConsultantSnapshot?.displayName ||
                      t.toConsultantUserId ||
                      '— (unassign)'}
                  </td>
                  {scope === 'consultant' ? (
                    <td style={{ padding: '6px 4px' }}>
                      {t.sellerSnapshot?.displayName || t.sellerUserId}
                    </td>
                  ) : null}
                  <td style={{ padding: '6px 4px' }}>
                    {reasonLabel}
                    {subLabel ? (
                      <div style={{ color: '#6b7280', fontSize: 11 }}>↳ {subLabel}</div>
                    ) : null}
                  </td>
                  <td style={{ padding: '6px 4px', maxWidth: 240 }}>
                    {t.note ? (
                      <span title={t.note}>
                        {t.note.length > 60 ? `${t.note.slice(0, 60)}…` : t.note}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td style={{ padding: '6px 4px', color: '#6b7280' }}>{t.by || 'sistema'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
};

/**
 * Diálogo OPS para crear una transferencia nueva (reasignar el seller
 * a otro consultor o unassign) con razón obligatoria.
 *
 * Props:
 *   sellerUserId: seller a reasignar.
 *   currentConsultantUserId?: consultor actual (si hay).
 *   consultants: lista {userId, displayName, email} para el picker (OPS
 *     la obtiene vía /api/admin/consultants).
 *   onClose(): cierra el diálogo.
 *   onDone(result): al completar con éxito.
 */
export const PortfolioTransferDialog = ({
  sellerUserId,
  currentConsultantUserId,
  consultants = [],
  onClose,
  onDone,
}) => {
  const [toUserId, setToUserId] = useState('');
  const [reason, setReason] = useState('');
  const [subreason, setSubreason] = useState('');
  const [note, setNote] = useState('');
  const [labels, setLabels] = useState({ reasons: {}, subreasons: {} });
  const [reasonList, setReasonList] = useState([]);
  const [subReasonList, setSubReasonList] = useState([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState(null);

  useEffect(() => {
    api('/api/admin/portfolio/reasons').then(r => {
      if (!r.ok) return;
      const asManualReasons = (r.data?.reasons || []).filter(
        x => !['initial_assignment', 'unassignment'].includes(x)
      );
      setReasonList(asManualReasons);
      setSubReasonList(r.data?.subreasons?.bad_rating || []);
      setLabels(r.data?.labels || { reasons: {}, subreasons: {} });
    });
  }, []);

  const needsSubreason = reason === 'bad_rating';
  const needsNote = needsSubreason && subreason === 'other';
  const isUnassign = toUserId === '__UNASSIGN__';
  const canSubmit =
    !saving &&
    !!reason &&
    (!needsSubreason || !!subreason) &&
    (!needsNote || !!note.trim()) &&
    (isUnassign || !!toUserId);

  const handleSave = async () => {
    setSaving(true);
    setErr(null);
    const r = await api('/api/admin/portfolio/transfer', {
      method: 'POST',
      body: {
        sellerUserId,
        toConsultantUserId: isUnassign ? null : toUserId,
        reason,
        subreason: needsSubreason ? subreason : null,
        note: note.trim() || null,
      },
    });
    setSaving(false);
    if (!r.ok) {
      setErr(r.data?.error || 'error');
      return;
    }
    onDone && onDone(r.data);
    onClose && onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 999,
      }}
    >
      <div
        style={{
          background: '#fff',
          padding: 20,
          borderRadius: 10,
          width: 'min(520px, 92vw)',
          maxHeight: '90vh',
          overflow: 'auto',
        }}
      >
        <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>
          Transferir cartera del seller
        </h3>
        <p style={{ fontSize: 12, color: '#6b7280', margin: '0 0 14px' }}>
          Las comisiones <strong>ya pagadas</strong> quedan con el consultor que las cobró.{' '}
          <strong>La próxima renovación</strong> va al nuevo consultor (ADR-013 §5).
        </p>

        <label style={{ display: 'block', fontSize: 12, marginBottom: 8 }}>
          Consultor destino
          <select
            value={toUserId}
            onChange={e => setToUserId(e.target.value)}
            style={{ width: '100%', padding: 6, marginTop: 2 }}
          >
            <option value="">— Elige consultor —</option>
            <option value="__UNASSIGN__">— Quitar consultor (seller sin asignar) —</option>
            {consultants
              .filter(c => c.userId !== currentConsultantUserId)
              .map(c => (
                <option key={c.userId} value={c.userId}>
                  {c.displayName || c.email || c.userId}
                  {c.role === 'CXL' ? ' · CXL' : ''}
                </option>
              ))}
          </select>
        </label>

        <label style={{ display: 'block', fontSize: 12, marginBottom: 8 }}>
          Razón del cambio
          <select
            value={reason}
            onChange={e => {
              setReason(e.target.value);
              setSubreason('');
            }}
            style={{ width: '100%', padding: 6, marginTop: 2 }}
          >
            <option value="">— Elige razón —</option>
            {reasonList.map(r => (
              <option key={r} value={r}>
                {labels.reasons?.[r] || r}
              </option>
            ))}
          </select>
        </label>

        {needsSubreason ? (
          <label style={{ display: 'block', fontSize: 12, marginBottom: 8 }}>
            Subrazón (mala calificación)
            <select
              value={subreason}
              onChange={e => setSubreason(e.target.value)}
              style={{ width: '100%', padding: 6, marginTop: 2 }}
            >
              <option value="">— Elige subrazón —</option>
              {subReasonList.map(s => (
                <option key={s} value={s}>
                  {labels.subreasons?.[s] || s}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label style={{ display: 'block', fontSize: 12, marginBottom: 12 }}>
          Nota {needsNote ? '(requerida)' : '(opcional)'}
          <textarea
            value={note}
            onChange={e => setNote(e.target.value)}
            rows={3}
            style={{ width: '100%', padding: 6, marginTop: 2 }}
            placeholder={
              needsNote
                ? 'Describe el motivo específico'
                : 'Detalle adicional para auditoría OPS'
            }
          />
        </label>

        {err ? (
          <div
            style={{
              background: '#fee2e2',
              color: '#991b1b',
              padding: 8,
              borderRadius: 6,
              fontSize: 12,
              marginBottom: 10,
            }}
          >
            Error: {String(err)}
          </div>
        ) : null}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 14px' }}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!canSubmit}
            style={{
              padding: '8px 14px',
              background: canSubmit ? '#4f46e5' : '#c7d2fe',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              cursor: canSubmit ? 'pointer' : 'not-allowed',
            }}
          >
            {saving ? 'Guardando…' : 'Confirmar transferencia'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PortfolioTransferHistoryPanel;
