import React, { useEffect, useMemo, useState } from 'react';
import { apiBaseUrl } from '../../util/api';

// XOLOLO ADR-013 PR B.5 — "Mis comisiones" del consultor + vista admin.
//
// Componente reusable:
//   - Consultor logueado: apiPath="/api/ops/consultor/me/commissions"
//   - Admin: apiPath=`/api/admin/consultants/${userId}/commissions`
//
// Secciones:
//   1. Resumen ejecutivo (totales próximos 12 meses).
//   2. Tabla mes a mes con totales bruto.
//   3. Pagado (histórico — stub hoy; PR C lo llena).
//   4. Desglose por seller (expandible).
//   5. Growth scenarios motivacional (1/3/5 altas).

const formatMxn = subunits => {
  const n = Number(subunits) || 0;
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 2,
  }).format(n / 100);
};

const monthLabel = yearMonth => {
  if (!yearMonth) return '—';
  const [y, m] = yearMonth.split('-');
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
  return date.toLocaleDateString('es-MX', { year: 'numeric', month: 'long' });
};

const PLAN_LABELS = {
  annual: 'Starter anual',
  monthly: 'Starter mensual',
  enterprise_annual: 'Empresarial anual',
  enterprise_monthly: 'Empresarial mensual',
};

const fetchJson = async path => {
  const res = await fetch(`${apiBaseUrl()}${path}`, { credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
};

const Card = ({ children, title, subtitle, accent }) => (
  <div
    style={{
      background: accent || '#fff',
      border: '1px solid #e5e7eb',
      borderRadius: 10,
      padding: 16,
      marginBottom: 16,
    }}
  >
    {title ? (
      <div
        style={{
          fontSize: 12,
          color: '#6b7280',
          textTransform: 'uppercase',
          letterSpacing: 0.4,
          marginBottom: 6,
        }}
      >
        {title}
      </div>
    ) : null}
    {subtitle ? (
      <div style={{ fontSize: 13, color: '#6b7280', marginBottom: 8 }}>{subtitle}</div>
    ) : null}
    {children}
  </div>
);

const SummaryTile = ({ label, value, color = '#111827', bg = '#f9fafb', hint }) => (
  <div
    style={{
      background: bg,
      borderRadius: 10,
      padding: 14,
      flex: '1 1 180px',
      minWidth: 180,
      border: '1px solid #e5e7eb',
    }}
  >
    <div style={{ fontSize: 11, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 0.4 }}>
      {label}
    </div>
    <div style={{ fontSize: 22, fontWeight: 700, color, marginTop: 4 }}>{value}</div>
    {hint ? <div style={{ fontSize: 11, color: '#6b7280', marginTop: 4 }}>{hint}</div> : null}
  </div>
);

const CommissionsPanel = ({ apiPath }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expandedMonth, setExpandedMonth] = useState(null);
  const [growthCount, setGrowthCount] = useState(3);
  const [growthPlan, setGrowthPlan] = useState('annual');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchJson(apiPath).then(r => {
      if (!alive) return;
      if (r.ok) {
        setData(r.data);
        setError(null);
      } else {
        setError(r.data?.error || 'error');
        setData(null);
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [apiPath]);

  const growthPicked = useMemo(() => {
    if (!data?.growthScenarios) return null;
    const bucket = data.growthScenarios.find(g => g.newSellersCount === growthCount);
    if (!bucket) return null;
    return bucket.scenarios[`starter_${growthPlan === 'annual' ? 'annual' : 'monthly'}`] ||
      bucket.scenarios[growthPlan] ||
      null;
  }, [data, growthCount, growthPlan]);

  if (loading) return <p style={{ color: '#6b7280' }}>Cargando comisiones…</p>;
  if (error)
    return (
      <p style={{ color: '#991b1b' }}>
        No pudimos cargar las comisiones ({String(error)}).
      </p>
    );
  if (!data) return null;

  const { meta, forecast, history, growthScenarios } = data;
  const months = forecast?.months || [];
  const totals = forecast?.totals || {};

  return (
    <div>
      {/* Resumen ejecutivo */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
        <SummaryTile
          label="Proyección 12 meses (bruto)"
          value={formatMxn(totals.totalGrossSubunits)}
          color="#047857"
          hint={`${meta.portfolioSize} seller(s) en cartera · sin asumir churn`}
          bg="#ecfdf5"
        />
        <SummaryTile
          label="Comisión CX (20% × ventas)"
          value={formatMxn(totals.cxGrossSubunits)}
          color="#0f172a"
        />
        <SummaryTile
          label="Override CXL (5% × cadena)"
          value={formatMxn(totals.cxlOverrideGrossSubunits)}
          color={totals.cxlOverrideGrossSubunits > 0 ? '#0369a1' : '#9ca3af'}
          hint={
            meta.role === 'CXL'
              ? `Líder de ${meta.cxlSubordinatesCount} CX`
              : 'No eres CXL — no aplica'
          }
          bg={totals.cxlOverrideGrossSubunits > 0 ? '#eff6ff' : '#f9fafb'}
        />
        <SummaryTile
          label="Pagado en el historial"
          value={formatMxn(history?.totals?.paidGrossSubunits || 0)}
          hint={
            history?.totals?.entriesCount
              ? `${history.totals.entriesCount} línea(s) · pending ${formatMxn(
                  history?.totals?.pendingGrossSubunits || 0
                )}`
              : 'Sin pagos registrados aún'
          }
        />
      </div>

      {/* Asunciones y disclaimer */}
      <Card
        title="Supuestos"
        subtitle={`Horizonte ${new Date(meta.fromDate).toLocaleDateString('es-MX')} – ${new Date(meta.toDate).toLocaleDateString('es-MX')}. Cifras en BRUTO (antes de retenciones).`}
      >
        <ul style={{ fontSize: 12, color: '#6b7280', margin: 0, paddingLeft: 18 }}>
          <li>Sin churn: todas las suscripciones activas renuevan al vencimiento.</li>
          <li>
            Anuales: la comisión se contabiliza en el mes de renovación (no se amortiza).
          </li>
          <li>Mensuales: la comisión se contabiliza cada mes de cobro.</li>
          <li>Onboarding ($499) NO entra al forecast de cartera — solo al escenario de crecimiento.</li>
          <li>
            El neto después de retenciones depende de tu modo de pago (factura / honorarios /
            asimilado); se muestra en el ciclo de pago real.
          </li>
        </ul>
      </Card>

      {/* Tabla mes a mes */}
      <Card title="Proyección mes a mes">
        {months.length === 0 ? (
          <p style={{ fontSize: 13, color: '#6b7280' }}>
            Sin renovaciones en el horizonte. Agrega sellers a tu cartera para ver proyecciones.
          </p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '2px solid #e5e7eb' }}>
                <th style={{ padding: '8px 4px' }}>Mes</th>
                <th style={{ padding: '8px 4px', textAlign: 'right' }}>CX (20%)</th>
                <th style={{ padding: '8px 4px', textAlign: 'right' }}>CXL (5%)</th>
                <th style={{ padding: '8px 4px', textAlign: 'right' }}>Total bruto</th>
                <th style={{ padding: '8px 4px' }} />
              </tr>
            </thead>
            <tbody>
              {months.map(m => (
                <React.Fragment key={m.yearMonth}>
                  <tr style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '8px 4px', textTransform: 'capitalize' }}>
                      {monthLabel(m.yearMonth)}
                    </td>
                    <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                      {formatMxn(m.cxGrossSubunits)}
                    </td>
                    <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                      {m.cxlOverrideGrossSubunits > 0 ? (
                        <span style={{ color: '#0369a1' }}>
                          {formatMxn(m.cxlOverrideGrossSubunits)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td
                      style={{
                        padding: '8px 4px',
                        textAlign: 'right',
                        fontWeight: 600,
                        color: '#047857',
                      }}
                    >
                      {formatMxn(m.totalGrossSubunits)}
                    </td>
                    <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedMonth(expandedMonth === m.yearMonth ? null : m.yearMonth)
                        }
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#4f46e5',
                          cursor: 'pointer',
                          fontSize: 12,
                        }}
                      >
                        {expandedMonth === m.yearMonth ? 'Ocultar' : 'Detalle'}
                      </button>
                    </td>
                  </tr>
                  {expandedMonth === m.yearMonth ? (
                    <tr>
                      <td colSpan={5} style={{ background: '#f9fafb', padding: '8px 12px' }}>
                        <table style={{ width: '100%', fontSize: 12 }}>
                          <thead>
                            <tr style={{ color: '#6b7280' }}>
                              <th style={{ textAlign: 'left', padding: '4px 0' }}>Seller</th>
                              <th style={{ textAlign: 'left', padding: '4px 0' }}>Plan</th>
                              <th style={{ textAlign: 'right', padding: '4px 0' }}>
                                Cobro al seller
                              </th>
                              <th style={{ textAlign: 'right', padding: '4px 0' }}>
                                Mi comisión
                              </th>
                              <th style={{ textAlign: 'left', padding: '4px 0' }}>Concepto</th>
                            </tr>
                          </thead>
                          <tbody>
                            {m.sellers.map((s, i) => (
                              <tr key={`${s.sellerUserId}-${i}`}>
                                <td style={{ padding: '2px 0' }}>
                                  {s.sellerDisplayName || s.sellerUserId}
                                </td>
                                <td style={{ padding: '2px 0' }}>
                                  {PLAN_LABELS[s.plan] || s.plan || '—'}
                                </td>
                                <td style={{ padding: '2px 0', textAlign: 'right' }}>
                                  {formatMxn(s.amountSubunits)}
                                </td>
                                <td style={{ padding: '2px 0', textAlign: 'right', color: '#047857' }}>
                                  {formatMxn(s.commissionSubunits)}
                                </td>
                                <td style={{ padding: '2px 0' }}>
                                  {s.concept === 'cxl_override'
                                    ? `CXL · vía ${s.viaConsultantDisplayName || s.viaConsultantUserId}`
                                    : 'Mi cartera (CX)'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  ) : null}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* Growth estimate */}
      {growthScenarios?.length ? (
        <Card
          title="Escenario de crecimiento"
          subtitle="Si en este mes cierras altas nuevas, ganarás además lo siguiente (incluye onboarding $499 + 20% de la primera suscripción):"
          accent="#fef9c3"
        >
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
            <label style={{ fontSize: 12 }}>
              Altas en el mes:{' '}
              <select
                value={growthCount}
                onChange={e => setGrowthCount(Number(e.target.value))}
                style={{ padding: 4, fontSize: 13 }}
              >
                {growthScenarios.map(g => (
                  <option key={g.newSellersCount} value={g.newSellersCount}>
                    {g.newSellersCount}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 12 }}>
              Plan:{' '}
              <select
                value={growthPlan}
                onChange={e => setGrowthPlan(e.target.value)}
                style={{ padding: 4, fontSize: 13 }}
              >
                <option value="annual">Starter anual ($2,028)</option>
                <option value="monthly">Starter mensual ($229)</option>
                <option value="enterprise_annual">Empresarial anual ($3,588)</option>
                <option value="enterprise_monthly">Empresarial mensual ($499)</option>
              </select>
            </label>
          </div>
          {(() => {
            const bucket = growthScenarios.find(g => g.newSellersCount === growthCount);
            const pick = bucket?.scenarios?.[growthPlan];
            if (!pick) return null;
            return (
              <div
                style={{
                  display: 'flex',
                  gap: 10,
                  flexWrap: 'wrap',
                  background: '#fff',
                  padding: 12,
                  borderRadius: 8,
                }}
              >
                <div style={{ flex: '1 1 150px' }}>
                  <div style={{ fontSize: 11, color: '#6b7280' }}>Onboarding</div>
                  <div style={{ fontSize: 18, fontWeight: 600 }}>
                    {formatMxn(pick.onboardingGrossSubunits)}
                  </div>
                </div>
                <div style={{ flex: '1 1 150px' }}>
                  <div style={{ fontSize: 11, color: '#6b7280' }}>1ra suscripción (20%)</div>
                  <div style={{ fontSize: 18, fontWeight: 600 }}>
                    {formatMxn(pick.firstSubGrossSubunits)}
                  </div>
                </div>
                <div style={{ flex: '1 1 150px' }}>
                  <div style={{ fontSize: 11, color: '#92400e' }}>Total bono</div>
                  <div style={{ fontSize: 22, fontWeight: 700, color: '#92400e' }}>
                    {formatMxn(pick.totalGrossSubunits)}
                  </div>
                </div>
              </div>
            );
          })()}
        </Card>
      ) : null}
    </div>
  );
};

export default CommissionsPanel;
