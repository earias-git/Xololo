import React, { useEffect, useMemo, useState } from 'react';
import { apiBaseUrl } from '../../util/api';

// XOLOLO ADR-013 PR D — Vista admin "Ciclo de pagos a consultores".
//
// Admin elige cycleId (día 15 o 30 del mes), ve resumen agregado por
// consultor con totales de bruto, IVA, retenciones y neto a pagar.
// Puede marcar como pagado por consultor (bulk) con referencia opcional
// y disparar autofactura Gigstack (stub hoy) para modoPago=factura.

const formatMxn = subunits => {
  const n = Number(subunits) || 0;
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 2,
  }).format(n / 100);
};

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

// Local helpers de navegación (mantiene UI sin pegar al server).
const pad2 = n => String(n).padStart(2, '0');
const currentCycleIdLocal = () => {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = pad2(now.getUTCMonth() + 1);
  const day = now.getUTCDate();
  return `${y}-${m}-${day <= 15 ? '15' : '30'}`;
};
const nextCycleIdLocal = cycleId => {
  const [y, m, h] = cycleId.split('-');
  const Y = Number(y);
  const M = Number(m);
  if (h === '15') return `${Y}-${pad2(M)}-30`;
  const nM = M === 12 ? 1 : M + 1;
  const nY = M === 12 ? Y + 1 : Y;
  return `${nY}-${pad2(nM)}-15`;
};
const prevCycleIdLocal = cycleId => {
  const [y, m, h] = cycleId.split('-');
  const Y = Number(y);
  const M = Number(m);
  if (h === '30') return `${Y}-${pad2(M)}-15`;
  const pM = M === 1 ? 12 : M - 1;
  const pY = M === 1 ? Y - 1 : Y;
  return `${pY}-${pad2(pM)}-30`;
};

const MODO_LABEL = {
  factura: '🧾 Factura (autofactura Gigstack)',
  honorarios: 'Honorarios (ret 10% ISR + 2/3 IVA)',
  asimilado: 'Asimilado (tabla LISR 96 pendiente)',
  comision: 'Comisión mercantil',
};

const ROW_BG_BY_MODO = {
  factura: '#ecfeff',
  honorarios: '#fef3c7',
  asimilado: '#fee2e2',
  comision: '#fef3c7',
};

const CommissionsCyclePanel = () => {
  const [cycleId, setCycleId] = useState(currentCycleIdLocal());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [workingConsultant, setWorkingConsultant] = useState(null);
  const [lastAction, setLastAction] = useState(null);

  const load = async id => {
    setLoading(true);
    setError(null);
    const r = await api(`/api/admin/commissions/cycle?cycle=${id}`);
    if (r.ok) setData(r.data);
    else setError(r.data?.error || 'error');
    setLoading(false);
  };

  useEffect(() => {
    load(cycleId);
  }, [cycleId]);

  const markConsultantPaid = async row => {
    const ref = window.prompt(
      `Referencia de pago para ${row.consultantDisplayName} (${formatMxn(
        row.netPayableSubunits
      )})?\n\nEj. SPEI 'XOL-15-MAR Fernanda', transferencia, folio…`,
      ''
    );
    if (ref === null) return;
    setWorkingConsultant(row.consultantUserId);
    const r = await api('/api/admin/commissions/mark-paid', {
      method: 'POST',
      body: { entryIds: row.entryIds, paymentRef: ref || null },
    });
    setWorkingConsultant(null);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos marcar como pagado.');
      return;
    }
    setLastAction({
      kind: 'paid',
      consultant: row.consultantDisplayName,
      updated: r.data?.updatedCount || 0,
      autoinvoice: r.data?.autoinvoice || null,
    });
    await load(cycleId);
  };

  const voidConsultant = async row => {
    const reason = window.prompt(
      `Anular las ${row.entriesCount} línea(s) de ${row.consultantDisplayName}?\n\nMotivo (ej. "duplicado", "error de cálculo"):`,
      ''
    );
    if (reason === null) return;
    if (!reason.trim()) {
      alert('El motivo es requerido para anular.');
      return;
    }
    setWorkingConsultant(row.consultantUserId);
    const r = await api('/api/admin/commissions/void', {
      method: 'POST',
      body: { entryIds: row.entryIds, reason: reason.trim() },
    });
    setWorkingConsultant(null);
    if (!r.ok) {
      alert(r.data?.error || 'No pudimos anular.');
      return;
    }
    setLastAction({
      kind: 'voided',
      consultant: row.consultantDisplayName,
      updated: r.data?.updatedCount || 0,
    });
    await load(cycleId);
  };

  const totals = data?.totals || {
    consultantsCount: 0,
    entriesCount: 0,
    grossCommissionSubunits: 0,
    retentionIsrSubunits: 0,
    retentionIvaSubunits: 0,
    netPayableSubunits: 0,
  };

  return (
    <div>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          marginBottom: 16,
        }}
      >
        <button
          type="button"
          onClick={() => setCycleId(prevCycleIdLocal(cycleId))}
          style={{ padding: '6px 10px' }}
        >
          ← Ciclo anterior
        </button>
        <div style={{ fontSize: 16, fontWeight: 600 }}>
          Ciclo {cycleId}{' '}
          <span style={{ color: '#6b7280', fontWeight: 400, fontSize: 13 }}>
            {data?.window
              ? `· cobros del ${new Date(data.window.start).toLocaleDateString(
                  'es-MX'
                )} al ${new Date(data.window.end).toLocaleDateString('es-MX')}`
              : null}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setCycleId(nextCycleIdLocal(cycleId))}
          style={{ padding: '6px 10px' }}
        >
          Ciclo siguiente →
        </button>
        <button
          type="button"
          onClick={() => setCycleId(currentCycleIdLocal())}
          style={{ padding: '6px 10px', marginLeft: 'auto' }}
        >
          Hoy
        </button>
      </div>

      {/* Totales */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        {[
          { label: 'Consultores', val: totals.consultantsCount },
          { label: 'Líneas pendientes', val: totals.entriesCount },
          { label: 'Bruto a pagar', val: formatMxn(totals.grossCommissionSubunits), accent: true },
          { label: 'Ret ISR', val: formatMxn(totals.retentionIsrSubunits) },
          { label: 'Ret IVA', val: formatMxn(totals.retentionIvaSubunits) },
          {
            label: 'NETO a transferir',
            val: formatMxn(totals.netPayableSubunits),
            accent: true,
            big: true,
          },
        ].map(t => (
          <div
            key={t.label}
            style={{
              flex: '1 1 150px',
              minWidth: 150,
              padding: 12,
              background: t.accent ? '#ecfdf5' : '#f9fafb',
              border: '1px solid #e5e7eb',
              borderRadius: 8,
            }}
          >
            <div
              style={{
                fontSize: 11,
                color: '#6b7280',
                textTransform: 'uppercase',
                letterSpacing: 0.4,
              }}
            >
              {t.label}
            </div>
            <div
              style={{
                fontSize: t.big ? 22 : 16,
                fontWeight: t.accent ? 700 : 500,
                color: t.accent ? '#047857' : '#111827',
              }}
            >
              {t.val}
            </div>
          </div>
        ))}
      </div>

      {lastAction ? (
        <div
          style={{
            marginBottom: 12,
            padding: 10,
            background: lastAction.kind === 'paid' ? '#d1fae5' : '#fee2e2',
            borderRadius: 6,
            fontSize: 12,
            color: '#111827',
          }}
        >
          {lastAction.kind === 'paid'
            ? `✅ ${lastAction.updated} línea(s) marcada(s) como pagadas a ${lastAction.consultant}. `
            : `❎ ${lastAction.updated} línea(s) anuladas de ${lastAction.consultant}.`}
          {lastAction.autoinvoice?.stub ? (
            <span>
              {' '}
              Gigstack autofactura en modo STUB — {lastAction.autoinvoice.attempted} entrada(s) sin
              CFDI aún.
            </span>
          ) : null}
        </div>
      ) : null}

      {loading ? (
        <p style={{ color: '#6b7280' }}>Cargando ciclo…</p>
      ) : error ? (
        <p style={{ color: '#991b1b' }}>Error: {String(error)}</p>
      ) : (data?.byConsultant || []).length === 0 ? (
        <p style={{ color: '#6b7280' }}>
          Sin líneas pendientes en este ciclo. Cuando el webhook de Stripe registre cobros
          nuevos aparecerán aquí.
        </p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', borderBottom: '2px solid #e5e7eb' }}>
              <th style={{ padding: '8px 4px' }}>Consultor</th>
              <th style={{ padding: '8px 4px' }}>Modo</th>
              <th style={{ padding: '8px 4px', textAlign: 'right' }}>Líneas</th>
              <th style={{ padding: '8px 4px', textAlign: 'right' }}>Bruto</th>
              <th style={{ padding: '8px 4px', textAlign: 'right' }}>Ret ISR</th>
              <th style={{ padding: '8px 4px', textAlign: 'right' }}>Ret IVA</th>
              <th style={{ padding: '8px 4px', textAlign: 'right' }}>Neto a pagar</th>
              <th style={{ padding: '8px 4px' }} />
            </tr>
          </thead>
          <tbody>
            {data.byConsultant.map(row => (
              <tr
                key={row.consultantUserId}
                style={{
                  borderBottom: '1px solid #f1f5f9',
                  background: ROW_BG_BY_MODO[row.modoPago] || '#fff',
                }}
              >
                <td style={{ padding: '8px 4px' }}>
                  <div style={{ fontWeight: 600 }}>{row.consultantDisplayName}</div>
                  <div style={{ fontSize: 11, color: '#6b7280' }}>{row.consultantEmail}</div>
                  <div style={{ fontSize: 11, color: '#6b7280' }}>
                    {row.consultantRole === 'CXL' ? '👑 CXL' : 'CX'}
                  </div>
                </td>
                <td style={{ padding: '8px 4px', fontSize: 11 }}>
                  {MODO_LABEL[row.modoPago] || row.modoPago}
                  {row.refineLater ? (
                    <div style={{ color: '#dc2626', fontSize: 11 }}>
                      ⚠ Retenciones asimilado pendientes de refinar (PR D tabla LISR 96).
                    </div>
                  ) : null}
                </td>
                <td style={{ padding: '8px 4px', textAlign: 'right' }}>{row.entriesCount}</td>
                <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                  {formatMxn(row.grossCommissionSubunits)}
                </td>
                <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                  {formatMxn(row.retentionIsrSubunits)}
                </td>
                <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                  {formatMxn(row.retentionIvaSubunits)}
                </td>
                <td
                  style={{
                    padding: '8px 4px',
                    textAlign: 'right',
                    fontWeight: 700,
                    color: '#047857',
                  }}
                >
                  {formatMxn(row.netPayableSubunits)}
                </td>
                <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                  <div style={{ display: 'inline-flex', gap: 4 }}>
                    <button
                      type="button"
                      disabled={workingConsultant === row.consultantUserId}
                      onClick={() => markConsultantPaid(row)}
                      style={{
                        padding: '6px 10px',
                        background: '#047857',
                        color: '#fff',
                        border: 'none',
                        borderRadius: 4,
                        cursor: 'pointer',
                        fontSize: 12,
                      }}
                    >
                      {workingConsultant === row.consultantUserId ? '…' : 'Marcar pagado'}
                    </button>
                    <button
                      type="button"
                      disabled={workingConsultant === row.consultantUserId}
                      onClick={() => voidConsultant(row)}
                      style={{
                        padding: '6px 10px',
                        background: '#fee2e2',
                        color: '#991b1b',
                        border: 'none',
                        borderRadius: 4,
                        cursor: 'pointer',
                        fontSize: 12,
                      }}
                    >
                      Anular
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <p style={{ marginTop: 20, fontSize: 11, color: '#6b7280' }}>
        Pago quincenal 15 / 30 (ADR-013 §2). "Marcar pagado" sin CFDI actualizado todavía — en
        modo <code>factura</code> dispara autofactura Gigstack (stub hasta cierre del spike). Para
        honorarios / asimilado / comisión el CFDI lo emite el consultor o el pagador según
        corresponda.
      </p>
    </div>
  );
};

export default CommissionsCyclePanel;
