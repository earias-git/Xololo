import React, { useEffect, useState, useCallback } from 'react';

import { apiBaseUrl } from '../../util/api';

import css from './OpsConsolePage.module.css';

// XOLOLO Fase 1C.5b — UI de gestión de operators. Solo super_admin
// puede llegar aquí (gate server-side en /api/admin/operators). Esta
// vista permite:
//   - Listar operators (con rol, MFA status, suspensión).
//   - Crear operator nuevo (email xololo.mx + nombre + rol).
//   - Asignar/resetear password.
//   - Suspender / reactivar.
//   - Cambiar rol (excepto propio rol, para evitar lockout).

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

const OperatorsView = ({ currentOperator, onBack }) => {
  const [state, setState] = useState({ loading: true, operators: [], roles: [], error: null });
  const [showCreate, setShowCreate] = useState(false);
  const [actionTarget, setActionTarget] = useState(null); // {op, action: 'setPassword'|'suspend'|'edit'}

  const load = useCallback(async () => {
    setState(s => ({ ...s, loading: true }));
    const r = await api('/api/admin/operators');
    if (r.ok) {
      setState({ loading: false, operators: r.data.operators, roles: r.data.roles, error: null });
    } else {
      setState({ loading: false, operators: [], roles: [], error: r.data?.error || 'load_failed' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className={css.dashboard}>
      <header className={css.topBar}>
        <div>
          <button type="button" className={css.linkBtn} onClick={onBack}>
            ← Volver al dashboard
          </button>
          <h1 className={css.dashTitle}>Operadores</h1>
          <p className={css.greeting}>Gestión de cuentas Xololo con acceso al panel /ops.</p>
        </div>
        <button type="button" className={css.primaryBtnInline} onClick={() => setShowCreate(true)}>
          + Nuevo operador
        </button>
      </header>

      {state.loading ? <p>Cargando…</p> : null}
      {state.error ? <p className={css.error}>Error: {state.error}</p> : null}

      {!state.loading && !state.error ? (
        <div className={css.tableWrap}>
          <table className={css.table}>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Email</th>
                <th>Rol</th>
                <th>Estado</th>
                <th>MFA</th>
                <th>Último login</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {state.operators.map(op => {
                const roleLabel = state.roles.find(r => r.key === op.role)?.label || op.role;
                const isMe = op.id === currentOperator.id;
                return (
                  <tr key={op.id} className={op.suspendedAt ? css.rowMuted : ''}>
                    <td>
                      <strong>{op.name}</strong>
                      {isMe ? <span className={css.youBadge}>tú</span> : null}
                    </td>
                    <td className={css.monoCell}>{op.email}</td>
                    <td>{roleLabel}</td>
                    <td>
                      {op.suspendedAt ? (
                        <span className={css.badgeRed}>Suspendido</span>
                      ) : op.isPendingConfirmation ? (
                        <span className={css.badgeYellow}>Sin confirmar</span>
                      ) : op.hasPassword ? (
                        <span className={css.badgeGreen}>Activo</span>
                      ) : (
                        <span className={css.badgeYellow}>Sin password</span>
                      )}
                    </td>
                    <td>
                      {op.mfaEnabled ? (
                        <span className={css.badgeGreen}>✓</span>
                      ) : (
                        <span className={css.badgeYellow}>—</span>
                      )}
                      {op.mfaEnabled && op.recoveryCodesRemaining > 0 ? (
                        <small className={css.monoSmall}> ({op.recoveryCodesRemaining}/8)</small>
                      ) : null}
                    </td>
                    <td className={css.monoSmall}>
                      {op.lastLoginAt ? new Date(op.lastLoginAt).toLocaleString('es-MX') : '—'}
                    </td>
                    <td className={css.actionsCell}>
                      <button
                        type="button"
                        className={css.secondaryBtnSmall}
                        onClick={() => setActionTarget({ op, action: 'setPassword' })}
                      >
                        Password
                      </button>
                      {op.isPendingConfirmation && op.hasPassword ? (
                        <button
                          type="button"
                          className={css.secondaryBtnSmall}
                          onClick={async () => {
                            const r = await api(
                              `/api/admin/operators/${op.id}/resend-confirmation`,
                              { method: 'POST', body: {} }
                            );
                            if (r.ok) {
                              alert(
                                r.data?.confirmationEmail?.sent
                                  ? 'Email de confirmación reenviado.'
                                  : 'Token regenerado (modo log_only — revisa que RESEND_API_KEY esté en Render).'
                              );
                            } else {
                              alert('No pudimos reenviar: ' + (r.data?.error || 'error'));
                            }
                          }}
                        >
                          Reenviar
                        </button>
                      ) : null}
                      {!isMe ? (
                        <button
                          type="button"
                          className={css.secondaryBtnSmall}
                          onClick={() =>
                            setActionTarget({
                              op,
                              action: op.suspendedAt ? 'reinstate' : 'suspend',
                            })
                          }
                        >
                          {op.suspendedAt ? 'Reactivar' : 'Suspender'}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {state.operators.length === 0 ? (
                <tr>
                  <td colSpan={7} className={css.emptyRow}>
                    No hay otros operadores. Usa "+ Nuevo operador" para crear uno.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}

      {showCreate ? (
        <CreateOperatorModal
          roles={state.roles}
          onClose={() => setShowCreate(false)}
          onCreated={async () => {
            setShowCreate(false);
            await load();
          }}
        />
      ) : null}

      {actionTarget ? (
        <ActionModal
          target={actionTarget}
          onClose={() => setActionTarget(null)}
          onDone={async () => {
            setActionTarget(null);
            await load();
          }}
        />
      ) : null}
    </div>
  );
};

// ============================================================
// Modal: Crear operator
// ============================================================
const CreateOperatorModal = ({ roles, onClose, onCreated }) => {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('readonly');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async e => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const r = await api('/api/admin/operators', {
      method: 'POST',
      body: { email: email.trim(), name: name.trim(), role },
    });
    setSaving(false);
    if (!r.ok) {
      setError(
        r.data?.error === 'email_already_exists'
          ? 'Ya existe un operador con ese email.'
          : r.data?.error === 'validation_failed'
          ? `Validación: ${(r.data.details || []).join(', ')}`
          : `Error: ${r.data?.error || 'desconocido'}`
      );
      return;
    }
    onCreated(r.data.operator);
  };

  return (
    <div className={css.modalBackdrop} onClick={onClose}>
      <form className={css.modal} onClick={e => e.stopPropagation()} onSubmit={handleSubmit}>
        <h2 className={css.modalTitle}>Nuevo operador</h2>

        <label className={css.label}>
          Email corporativo (@xololo.mx)
          <input
            type="email"
            autoFocus
            required
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="nombre@xololo.mx"
            className={css.input}
          />
        </label>

        <label className={css.label}>
          Nombre completo
          <input
            type="text"
            required
            value={name}
            onChange={e => setName(e.target.value)}
            className={css.input}
          />
        </label>

        <label className={css.label}>
          Rol
          <select value={role} onChange={e => setRole(e.target.value)} className={css.input}>
            {roles.map(r => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
        </label>

        <p className={css.helperText}>
          Al crear la cuenta, el nuevo operador podrá entrar sólo cuando le asignes una contraseña
          desde la lista.
        </p>

        {error ? <p className={css.error}>{error}</p> : null}

        <div className={css.modalActions}>
          <button type="button" className={css.secondaryBtn} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" disabled={saving} className={css.primaryBtn}>
            {saving ? 'Creando…' : 'Crear operador'}
          </button>
        </div>
      </form>
    </div>
  );
};

// ============================================================
// Modal: acciones (setPassword / suspend / reinstate)
// ============================================================
// XOLOLO 2026-12-14: generador de passwords fuertes. 16 caracteres,
// mezcla lower+upper+dígitos+símbolos seguros (sin ambigüedad visual
// como I/l/1 o O/0). Usa crypto.getRandomValues para rand criptográfico.
const generateStrongPassword = (length = 16) => {
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const upper = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const digits = '23456789';
  const symbols = '!@#$%*?_-';
  const all = lower + upper + digits + symbols;
  const pick = chars => {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    return chars[buf[0] % chars.length];
  };
  // Garantiza al menos 1 de cada tipo + fill con random.
  const required = [pick(lower), pick(upper), pick(digits), pick(symbols)];
  const rest = Array.from({ length: length - required.length }, () => pick(all));
  const arr = [...required, ...rest];
  // Fisher–Yates shuffle con rand criptográfico.
  for (let i = arr.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.join('');
};

const ActionModal = ({ target, onClose, onDone }) => {
  const { op, action } = target;
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [savedPassword, setSavedPassword] = useState(null); // tras éxito
  const [copied, setCopied] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const copyToClipboard = async text => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (_) {
      // Fallback: selecciona el input para que el admin copie manual.
      const el = document.getElementById('xlo-pwd-reveal');
      if (el) {
        el.focus();
        el.select();
      }
    }
  };

  const handleSubmit = async e => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    let r;
    if (action === 'setPassword') {
      if (password.length < 12) {
        setError('La contraseña debe tener mínimo 12 caracteres.');
        setSaving(false);
        return;
      }
      r = await api(`/api/admin/operators/${op.id}/set-password`, {
        method: 'POST',
        body: { password },
      });
    } else if (action === 'suspend') {
      r = await api(`/api/admin/operators/${op.id}/suspend`, {
        method: 'POST',
        body: { reason: reason.trim() || null },
      });
    } else if (action === 'reinstate') {
      r = await api(`/api/admin/operators/${op.id}/reinstate`, { method: 'POST' });
    }
    setSaving(false);
    if (!r || !r.ok) {
      setError(r?.data?.error || 'error');
      return;
    }
    // XOLOLO 2026-12-14: al guardar password, en vez de cerrar inmediatamente
    // mostramos la password en claro para que el admin la comparta. El modal
    // se cierra cuando el admin presiona "Listo".
    if (action === 'setPassword') {
      setSavedPassword(password);
      return;
    }
    onDone();
  };

  const title =
    action === 'setPassword'
      ? `Asignar password a ${op.name}`
      : action === 'suspend'
      ? `Suspender a ${op.name}`
      : `Reactivar a ${op.name}`;

  // XOLOLO 2026-12-14: pantalla post-guardado cuando acabamos de setear
  // una password. Mostramos la password en claro con botón copiar para
  // que el admin la comparta con la persona. Se muestra UNA sola vez
  // (ya está hasheada en R2, no se puede recuperar después).
  if (savedPassword) {
    return (
      <div className={css.modalBackdrop} onClick={onClose}>
        <div className={css.modal} onClick={e => e.stopPropagation()}>
          <h2 className={css.modalTitle}>Password asignada</h2>
          <p className={css.helperText} style={{ marginBottom: 14 }}>
            Cópiala y compártela con <strong>{op.name}</strong> por un canal seguro
            (WhatsApp personal, iMessage, 1Password compartido).
            <br />
            <strong>No se volverá a mostrar</strong> — ya se guardó encriptada.
          </p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'stretch', marginBottom: 10 }}>
            <input
              id="xlo-pwd-reveal"
              type="text"
              readOnly
              value={savedPassword}
              className={css.input}
              style={{
                fontFamily: 'ui-monospace, Menlo, Monaco, monospace',
                fontSize: 15,
                background: '#f3f4f6',
                flex: 1,
              }}
              onFocus={e => e.target.select()}
            />
            <button
              type="button"
              onClick={() => copyToClipboard(savedPassword)}
              className={css.secondaryBtn}
              style={{ whiteSpace: 'nowrap' }}
            >
              {copied ? '✓ Copiada' : 'Copiar'}
            </button>
          </div>
          <div className={css.modalActions}>
            <button type="button" className={css.primaryBtn} onClick={onDone}>
              Listo
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={css.modalBackdrop} onClick={onClose}>
      <form className={css.modal} onClick={e => e.stopPropagation()} onSubmit={handleSubmit}>
        <h2 className={css.modalTitle}>{title}</h2>

        {action === 'setPassword' ? (
          <>
            <label className={css.label}>
              Nueva contraseña (mínimo 12 caracteres)
              <div style={{ display: 'flex', gap: 8, alignItems: 'stretch', marginTop: 6 }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  required
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className={css.input}
                  style={{
                    flex: 1,
                    fontFamily: showPassword
                      ? 'ui-monospace, Menlo, Monaco, monospace'
                      : undefined,
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  className={css.secondaryBtn}
                  title={showPassword ? 'Ocultar' : 'Mostrar'}
                  style={{ padding: '0 14px' }}
                >
                  {showPassword ? '🙈' : '👁️'}
                </button>
              </div>
            </label>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
              <button
                type="button"
                className={css.secondaryBtn}
                onClick={() => {
                  setPassword(generateStrongPassword(16));
                  setShowPassword(true);
                }}
              >
                🎲 Generar password fuerte
              </button>
              <span className={css.helperText} style={{ fontSize: 11 }}>
                16 caracteres, cripto-aleatorio
              </span>
            </div>
          </>
        ) : null}

        {action === 'suspend' ? (
          <label className={css.label}>
            Razón (opcional, para audit log)
            <input
              type="text"
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="Ej: Renuncia, política violada, etc."
              className={css.input}
            />
          </label>
        ) : null}

        {action === 'reinstate' ? (
          <p className={css.helperText}>
            El operador recuperará su acceso con las mismas credenciales que tenía antes.
          </p>
        ) : null}

        {error ? <p className={css.error}>{error}</p> : null}

        <div className={css.modalActions}>
          <button type="button" className={css.secondaryBtn} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" disabled={saving} className={css.primaryBtn}>
            {saving ? 'Guardando…' : 'Confirmar'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default OperatorsView;
