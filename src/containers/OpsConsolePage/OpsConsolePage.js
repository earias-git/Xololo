import React, { useEffect, useState, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { useLocation, useHistory } from 'react-router-dom';

import { apiBaseUrl } from '../../util/api';
import { isScrollingDisabled } from '../../ducks/ui.duck';
import { getCurrentWorkspace } from '../../util/xololoTeam';
import { Page } from '../../components';

import MfaEnrollView from './MfaEnrollView';
import OperatorsView from './OperatorsView';
import TaxReviewsView from './TaxReviewsView';
import NotificationsView from './NotificationsView';
import CommunitiesView from './CommunitiesView';
import PayoutQueueView from './PayoutQueueView';
import LegalModerationView from './LegalModerationView';
import BackfillVerifiedView from './BackfillVerifiedView';
import UsersView from './UsersView';
import AuditLogView from './AuditLogView';
// XOLOLO 2026-12-10 — Xololo CRM PR 2: inbox /ops/contact + consultores.
import ContactView from './ContactView';
// XOLOLO 2026-12-11 — Xololo CRM PR 8: dashboard /ops/consultor.
import ConsultorView from './ConsultorView';

import css from './OpsConsolePage.module.css';

// XOLOLO Fase 1C.5 — Panel /ops (operators Xololo).
//
// SEPARADO del /admin legacy (que usa auth del user marketplace). Este
// panel usa autenticación propia (operatorAuth) con dominio corporativo
// xololo.mx + MFA TOTP. Los operators NO son users del marketplace.
//
// Este archivo contiene el flow completo: Login → MFA Verify →
// Dashboard. Los sub-componentes viven inline para keep todo en un
// solo archivo (son pequeños y el estado es compartido). Páginas
// específicas (operators CRUD, penalty queue, etc.) viven en archivos
// separados y se montan dentro del Dashboard en sub-commits futuros.

// ============================================================
// API client helpers
// ============================================================

const api = async (path, { method = 'GET', body = null } = {}) => {
  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
};

// ============================================================
// Hook: sesión del operator
// ============================================================

const useOperatorSession = () => {
  const [state, setState] = useState({
    loading: true,
    operator: null,
    error: null,
  });

  const refresh = useCallback(async () => {
    setState(s => ({ ...s, loading: true }));
    const r = await api('/api/admin/auth/me');
    if (r.ok) {
      setState({ loading: false, operator: r.data.operator, error: null });
    } else {
      setState({ loading: false, operator: null, error: r.data?.error || null });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    await api('/api/admin/auth/logout', { method: 'POST' });
    setState({ loading: false, operator: null, error: null });
  }, []);

  return { ...state, refresh, logout };
};

// ============================================================
// Sub-componente: Login form
// ============================================================

const LoginForm = ({ onSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async e => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const r = await api('/api/admin/auth/login', {
      method: 'POST',
      body: { email: email.trim(), password },
    });
    setLoading(false);
    if (!r.ok) {
      setError(
        r.data?.error === 'invalid_credentials'
          ? 'Email o contraseña incorrectos.'
          : r.data?.error === 'operator_suspended'
          ? 'Esta cuenta está suspendida. Contacta al super admin.'
          : r.data?.error === 'password_not_set'
          ? 'La contraseña no ha sido configurada para esta cuenta.'
          : r.data?.error === 'account_not_confirmed'
          ? 'Tu cuenta aún no se confirma. Revisa tu correo de bienvenida y clickea el link "Confirmar mi cuenta". Si no lo encuentras, pide reenvío al super admin.'
          : `Error: ${r.data?.error || 'desconocido'}`
      );
      return;
    }
    onSuccess(r.data.operator);
  };

  return (
    <form className={css.card} onSubmit={handleSubmit}>
      <h1 className={css.title}>Xololo Ops</h1>
      <p className={css.subtitle}>Acceso restringido a operadores Xololo.</p>

      <label className={css.label}>
        Email corporativo
        <input
          type="email"
          autoFocus
          autoComplete="username"
          value={email}
          onChange={e => setEmail(e.target.value)}
          placeholder="tu-nombre@xololo.mx"
          required
          className={css.input}
        />
      </label>

      <label className={css.label}>
        Contraseña
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          required
          className={css.input}
        />
      </label>

      {error ? <p className={css.error}>{error}</p> : null}

      <button type="submit" disabled={loading} className={css.primaryBtn}>
        {loading ? 'Verificando…' : 'Entrar'}
      </button>
    </form>
  );
};

// ============================================================
// Sub-componente: MFA Verify form
// ============================================================

const MfaVerifyForm = ({ onSuccess, onCancel }) => {
  const [mode, setMode] = useState('totp'); // 'totp' | 'recovery'
  const [token, setToken] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async e => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const body = mode === 'totp' ? { token: token.trim() } : { recoveryCode: recoveryCode.trim() };
    const r = await api('/api/admin/auth/mfa/verify', { method: 'POST', body });
    setLoading(false);
    if (!r.ok) {
      setError(
        r.data?.error === 'invalid_token'
          ? 'Código inválido. Verifica el reloj de tu app Authenticator.'
          : `Error: ${r.data?.error || 'desconocido'}`
      );
      return;
    }
    onSuccess();
  };

  return (
    <form className={css.card} onSubmit={handleSubmit}>
      <h1 className={css.title}>Verificación 2FA</h1>
      <p className={css.subtitle}>
        Ingresa el código de 6 dígitos de tu app Authenticator (Google Authenticator, Authy,
        1Password).
      </p>

      {mode === 'totp' ? (
        <label className={css.label}>
          Código TOTP (6 dígitos)
          <input
            type="text"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            autoFocus
            value={token}
            onChange={e => setToken(e.target.value.replace(/\D/g, ''))}
            placeholder="123456"
            required
            className={`${css.input} ${css.codeInput}`}
          />
        </label>
      ) : (
        <label className={css.label}>
          Código de recuperación
          <input
            type="text"
            autoFocus
            value={recoveryCode}
            onChange={e => setRecoveryCode(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX"
            required
            className={`${css.input} ${css.codeInput}`}
          />
        </label>
      )}

      {error ? <p className={css.error}>{error}</p> : null}

      <button type="submit" disabled={loading} className={css.primaryBtn}>
        {loading ? 'Verificando…' : 'Verificar'}
      </button>

      <div className={css.linkRow}>
        <button
          type="button"
          className={css.linkBtn}
          onClick={() => {
            setMode(m => (m === 'totp' ? 'recovery' : 'totp'));
            setError(null);
          }}
        >
          {mode === 'totp' ? 'Usar código de recuperación' : 'Usar código TOTP'}
        </button>
        <button type="button" className={css.linkBtn} onClick={onCancel}>
          Salir
        </button>
      </div>
    </form>
  );
};

// ============================================================
// Sub-componente: Dashboard
// ============================================================

const ROLE_LABELS = {
  super_admin: 'Super Admin (CEO)',
  operator_penalties: 'Operador de Penalidades',
  operator_logistics: 'Operador de Logística',
  accounting: 'Contabilidad',
  readonly: 'Solo Lectura',
  consultor_xololo: 'Consultor Xololo',
};

const MODULE_CARDS = [
  {
    key: 'penalties',
    label: 'Cola de penalidades',
    emoji: '⚖️',
    hint: 'Aprueba/rechaza penalidades propuestas por el sistema',
    route: null,
  },
  {
    key: 'disputes',
    label: 'Disputes',
    emoji: '🤝',
    hint: 'Mediación de disputas entre cliente y negocio',
    route: null,
  },
  {
    key: 'appeals',
    label: 'Apelaciones',
    emoji: '📩',
    hint: 'Apelaciones de sellers a penalidades aplicadas',
    route: null,
  },
  {
    key: 'logistics',
    label: 'Logística',
    emoji: '📦',
    hint: 'Guías, fletes, entregas',
    route: null,
  },
  {
    key: 'accounting',
    label: 'Contabilidad',
    emoji: '🧾',
    hint: 'Facturama, Stripe balance, CxC/CxP',
    route: null,
  },
  {
    key: 'users',
    label: 'Usuarios 360',
    emoji: '👤',
    hint:
      'Vista maestra de todos los users: membresía, anuncios, verified, última actividad, ubicación. Con drilldown 360.',
    route: '/ops/users',
  },
  {
    key: 'operators',
    label: 'Operadores',
    emoji: '🔐',
    hint: 'CRUD de operadores (super admin)',
    route: '/ops/operators',
    roles: ['super_admin'],
  },
  {
    key: 'tax_reviews',
    label: 'Revisión fiscal',
    emoji: '🧾',
    hint: 'Clasificaciones fiscales declaradas por sellers (exento, tasa 0%, actividad distinta)',
    route: '/ops/tax-reviews',
  },
  {
    key: 'payout_queue',
    label: 'Payouts retenidos',
    emoji: '💰',
    hint: 'Negocios con ventas cerradas sin depósito liberado (Stripe + docs pendientes)',
    route: '/ops/payout-queue',
  },
  {
    key: 'legal_moderation',
    label: 'Moderación legal',
    emoji: '🛑',
    hint:
      'Listings bloqueados por IA (ilícitos) o flagueados como dual-use. Revisa falsos positivos.',
    route: '/ops/legal-moderation',
  },
  {
    key: 'backfill_verified',
    label: 'Backfill Verified',
    emoji: '✅',
    hint: 'Re-evalúa a todos los sellers y sincroniza el badge Xololo Verified. Idempotente.',
    route: '/ops/backfill-verified',
  },
  {
    key: 'audit_log',
    label: 'Audit log',
    emoji: '📋',
    hint: 'Registro cronológico de todas las acciones ops cross-user (suspend, impersonate, resync, notas…) con filtros por operator / acción / rango.',
    route: '/ops/audit-log',
  },
  {
    key: 'notifications',
    label: 'Notificaciones',
    emoji: '📨',
    hint:
      'Envía emails ad-hoc a sellers/users desde plantillas o parte de cero. Historial de envíos. Útil para avisos de resincronización, nuevas funciones, recordatorios.',
    route: '/ops/notifications',
  },
  // XOLOLO 2026-11-18 — ADR-006 PR-4: admin de comunidades.
  {
    key: 'communities',
    label: 'Comunidades',
    emoji: '🌳',
    hint:
      'Lista de comunidades (sectoriales / regionales / programas). Publicar/despublicar, recuento de sellers. OPF – Sector Verde es la primera.',
    route: '/ops/communities',
  },
  // XOLOLO 2026-12-10 — Xololo CRM PR 2: inbox de contacto + consultores.
  {
    key: 'contact',
    label: 'Contacto · CRM',
    emoji: '📬',
    hint:
      'Tickets entrantes de /contacto + roster de consultores Xololo. Marca users como consultor y define sus especialidades (estado, comunidad, tema).',
    route: '/ops/contact',
  },
  // XOLOLO 2026-12-11 — Xololo CRM PR 8: dashboard del consultor logueado.
  // XOLOLO 2026-12-14: roles restringe quién ve la card. El consultor
  // solo ve ESTA card; el super admin la ve junto a todo lo demás.
  {
    key: 'consultor',
    label: 'Mi dashboard de consultor',
    emoji: '🤝',
    hint:
      'Tu dashboard como consultor Xololo: tus prospectos, registrar nuevos, mandar outreach por email y WhatsApp.',
    route: '/ops/consultor',
    roles: ['consultor_xololo', 'super_admin'],
  },
];

// XOLOLO 2026-12-14: filtro de cards por rol.
// - consultor_xololo: SOLO ve cards que lo listan explícitamente en
//   m.roles (la card 'Mi dashboard de consultor' y nada más).
// - otros roles: comportamiento clásico — ven cards sin `roles` + las
//   que los listan.
const visibleCardsForRole = (cards, role) => {
  if (role === 'consultor_xololo') {
    return cards.filter(m => Array.isArray(m.roles) && m.roles.includes(role));
  }
  return cards.filter(m => !m.roles || m.roles.includes(role));
};

const AiMetricsPanel = () => {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [range, setRange] = useState(30);

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, data: null, error: null });
    fetch(`${apiBaseUrl()}/api/admin/ai-metrics?days=${range}`, {
      credentials: 'include',
    })
      .then(r => r.json().then(data => ({ ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok) setState({ loading: false, data: null, error: data?.error || 'error' });
        else setState({ loading: false, data, error: null });
      })
      .catch(err => {
        if (!cancelled) setState({ loading: false, data: null, error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [range]);

  const d = state.data;

  return (
    <section className={css.aiMetricsPanel}>
      <div className={css.aiMetricsHeader}>
        <div>
          <h2 className={css.aiMetricsTitle}>✨ Consumo IA (Claude Haiku)</h2>
          <p className={css.aiMetricsSubtitle}>
            Costo estimado de las llamadas a IA en los últimos {range} días.
          </p>
        </div>
        <select
          className={css.aiMetricsRange}
          value={range}
          onChange={e => setRange(Number(e.target.value))}
        >
          <option value={7}>Últimos 7 días</option>
          <option value={30}>Últimos 30 días</option>
          <option value={90}>Últimos 90 días</option>
        </select>
      </div>

      {state.loading ? <p className={css.aiMetricsLoading}>Cargando…</p> : null}
      {state.error ? <p className={css.error}>Error: {state.error}</p> : null}

      {d ? (
        <>
          <div className={css.aiMetricsGrid}>
            <div className={css.aiMetricCard}>
              <span className={css.aiMetricLabel}>Costo total período</span>
              <span className={css.aiMetricValueBig}>
                ${d.totals.estimatedCostUsd.toFixed(2)} USD
              </span>
              <small className={css.aiMetricHint}>~${d.averages.dailyCost.toFixed(3)} / día</small>
            </div>
            <div className={css.aiMetricCard}>
              <span className={css.aiMetricLabel}>Llamadas totales</span>
              <span className={css.aiMetricValueBig}>
                {d.totals.totalCalls.toLocaleString('es-MX')}
              </span>
              <small className={css.aiMetricHint}>~{d.averages.dailyCalls} / día</small>
            </div>
            <div className={css.aiMetricCard}>
              <span className={css.aiMetricLabel}>Search (query → IA)</span>
              <span className={css.aiMetricValueBig}>
                {(d.totals.calls.search || 0).toLocaleString('es-MX')}
              </span>
              <small className={css.aiMetricHint}>
                in {(d.totals.tokens.search?.in || 0).toLocaleString('es-MX')} / out{' '}
                {(d.totals.tokens.search?.out || 0).toLocaleString('es-MX')}
              </small>
            </div>
            <div className={css.aiMetricCard}>
              <span className={css.aiMetricLabel}>Análisis de imagen</span>
              <span className={css.aiMetricValueBig}>
                {(d.totals.calls.imageAnalysis || 0).toLocaleString('es-MX')}
              </span>
              <small className={css.aiMetricHint}>
                in {(d.totals.tokens.imageAnalysis?.in || 0).toLocaleString('es-MX')} / out{' '}
                {(d.totals.tokens.imageAnalysis?.out || 0).toLocaleString('es-MX')}
              </small>
            </div>
            <div className={css.aiMetricCard}>
              <span className={css.aiMetricLabel}>Sugerencias de texto</span>
              <span className={css.aiMetricValueBig}>
                {(d.totals.calls.textSuggest || 0).toLocaleString('es-MX')}
              </span>
              <small className={css.aiMetricHint}>
                in {(d.totals.tokens.textSuggest?.in || 0).toLocaleString('es-MX')} / out{' '}
                {(d.totals.tokens.textSuggest?.out || 0).toLocaleString('es-MX')}
              </small>
            </div>
          </div>

          <p className={css.aiMetricsFootnote}>
            Precios de referencia: Claude Haiku 5.5 · input ${d.pricingReference.inputUsdPer1M}/1M
            tokens · output ${d.pricingReference.outputUsdPer1M}/1M tokens.
          </p>
        </>
      ) : null}
    </section>
  );
};

const Dashboard = ({ operator, onLogout, onNavigate }) => {
  return (
    <div className={css.dashboard}>
      <header className={css.topBar}>
        <div>
          <h1 className={css.dashTitle}>Xololo Ops</h1>
          <p className={css.greeting}>
            Hola, <strong>{operator.name}</strong> ·{' '}
            <span className={css.rolePill}>{ROLE_LABELS[operator.role] || operator.role}</span>
          </p>
        </div>
        <button type="button" onClick={onLogout} className={css.logoutBtn}>
          Cerrar sesión
        </button>
      </header>

      {/* XOLOLO 2026-12-14: AiMetricsPanel y warning MFA son
         admin-centric; el consultor no los necesita. */}
      {operator.role !== 'consultor_xololo' ? <AiMetricsPanel /> : null}

      {operator.role !== 'consultor_xololo' && !operator.mfaEnabled ? (
        <div className={css.warningBanner}>
          <strong>⚠️ MFA aún no activada.</strong> Es obligatoria para operar.{' '}
          <button
            type="button"
            className={css.inlineLink}
            onClick={() => onNavigate('/ops/mfa-enroll')}
          >
            Activarla ahora →
          </button>
        </div>
      ) : null}

      <div className={css.modulesGrid}>
        {visibleCardsForRole(MODULE_CARDS, operator.role).map(m => {
          const clickable = m.route;
          return (
            <div
              key={m.key}
              className={`${css.moduleCard} ${clickable ? css.moduleCardClickable : ''}`}
              onClick={clickable ? () => onNavigate(m.route) : undefined}
              role={clickable ? 'button' : undefined}
              tabIndex={clickable ? 0 : undefined}
            >
              <span className={css.moduleEmoji} aria-hidden>
                {m.emoji}
              </span>
              <h3 className={css.moduleName}>{m.label}</h3>
              <p className={css.moduleHint}>{m.hint}</p>
              {clickable ? (
                <span className={css.openBadge}>Abrir →</span>
              ) : (
                <span className={css.soonBadge}>Próximamente</span>
              )}
            </div>
          );
        })}
      </div>

      <footer className={css.footer}>
        <small>Sesión expira en 8h. Último login: {operator.lastLoginAt || '—'}</small>
      </footer>
    </div>
  );
};

// ============================================================
// Container principal
// ============================================================

const OpsConsolePage = () => {
  const scrollingDisabled = useSelector(isScrollingDisabled);
  // XOLOLO 2026-11-17 (bug): si el user tiene workspace activo
  // (ribbon "Operando como X"), NO debe acceder a OPS aunque tenga
  // cookie admin válida. Combinar privilegios de operador Xololo con
  // los de "actuar como admin de otro Negocio" es un fallo de
  // separación de rol: lo que haga en OPS afectaría al workspace que
  // está operando, confundiendo contexto y auditoría.
  const currentUser = useSelector(state => state.user?.currentUser);
  const activeWorkspace = getCurrentWorkspace(currentUser);
  const session = useOperatorSession();
  const location = useLocation();
  const history = useHistory();

  const navigate = path => history.push(path);
  const backToDashboard = () => history.push('/ops');

  let content;

  if (activeWorkspace) {
    content = (
      <div className={css.card}>
        <h1 className={css.title}>OPS no disponible en modo colaborador</h1>
        <p className={css.subtitle}>
          Estás operando como colaborador de un Negocio. Para acceder al panel de operaciones de
          Xololo, primero sal del workspace (botón arriba a la derecha) y vuelve a entrar con tu
          cuenta personal.
        </p>
      </div>
    );
  } else if (session.loading) {
    content = (
      <div className={css.card}>
        <p className={css.subtitle}>Cargando…</p>
      </div>
    );
  } else if (!session.operator) {
    content = <LoginForm onSuccess={() => session.refresh()} />;
  } else if (session.operator.mfaEnabled && session.operator.mfaVerified === false) {
    // mfaVerified viene del JWT. Si mfaEnabled=true y no verificado
    // todavía, mostramos el gate 2FA — independiente del path pedido.
    content = <MfaVerifyForm onSuccess={() => session.refresh()} onCancel={session.logout} />;
  } else if (location.pathname === '/ops/mfa-enroll') {
    content = (
      <MfaEnrollView
        onDone={async () => {
          await session.refresh();
          backToDashboard();
        }}
        onCancel={backToDashboard}
      />
    );
  } else if (location.pathname === '/ops/operators') {
    // Gate: solo super_admin.
    if (session.operator.role !== 'super_admin') {
      content = (
        <div className={css.card}>
          <h1 className={css.title}>Acceso denegado</h1>
          <p className={css.subtitle}>Esta sección es exclusiva del super admin.</p>
          <button type="button" className={css.primaryBtn} onClick={backToDashboard}>
            Volver
          </button>
        </div>
      );
    } else {
      content = <OperatorsView currentOperator={session.operator} onBack={backToDashboard} />;
    }
  } else if (location.pathname === '/ops/tax-reviews') {
    content = <TaxReviewsView onBack={backToDashboard} />;
  } else if (location.pathname === '/ops/payout-queue') {
    content = <PayoutQueueView onBack={backToDashboard} />;
  } else if (location.pathname === '/ops/legal-moderation') {
    content = <LegalModerationView onBack={backToDashboard} />;
  } else if (location.pathname === '/ops/backfill-verified') {
    content = <BackfillVerifiedView onBack={backToDashboard} />;
  } else if (location.pathname === '/ops/users') {
    content = <UsersView onBack={backToDashboard} />;
  } else if (location.pathname === '/ops/audit-log') {
    content = <AuditLogView onBack={backToDashboard} />;
  } else if (location.pathname === '/ops/notifications') {
    content = <NotificationsView onBack={backToDashboard} />;
  } else if (location.pathname === '/ops/communities') {
    content = <CommunitiesView onBack={backToDashboard} />;
  } else if (location.pathname === '/ops/contact') {
    content = <ContactView onBack={backToDashboard} />;
  } else if (location.pathname === '/ops/consultor') {
    content = <ConsultorView onBack={backToDashboard} />;
  } else {
    content = (
      <Dashboard operator={session.operator} onLogout={session.logout} onNavigate={navigate} />
    );
  }

  return (
    <Page title="Xololo Ops" scrollingDisabled={scrollingDisabled} noIndex>
      <div className={css.root}>{content}</div>
    </Page>
  );
};

export default OpsConsolePage;
