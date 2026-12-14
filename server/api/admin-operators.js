// XOLOLO Fase 1C.5b — CRUD de operators. Solo super_admin puede
// crear, actualizar y suspender. Los demás roles solo pueden ver
// (si tienen permiso 'view' en módulo 'operators').
//
// Rutas montadas en apiRouter.js:
//   GET  /api/admin/operators
//   POST /api/admin/operators
//   PATCH /api/admin/operators/:id
//   POST /api/admin/operators/:id/suspend
//   POST /api/admin/operators/:id/reinstate
//   POST /api/admin/operators/:id/set-password
//
// Todos requieren middleware requireOperator con rol super_admin.

const {
  listOperators,
  getOperatorById,
  createOperator,
  updateOperator,
  suspendOperator,
  reinstateOperator,
  generateConfirmationToken,
} = require('../api-util/operatorDirectory');
const { hashPassword } = require('../api-util/operatorAuth');
const { ROLES, isValidRole, ROLE_LABELS } = require('../api-util/operatorRoles');
const {
  sendOperatorWelcomeEmail,
} = require('../api-util/operatorConfirmEmail');
const { upsertConsultant } = require('../api-util/consultantsStorage');

// Sanitiza un operator para enviarlo al cliente — nunca enviar
// passwordHash, mfaSecret ni mfaRecoveryCodes.
const sanitize = op => {
  if (!op) return null;
  const { passwordHash, mfaSecret, mfaRecoveryCodes, confirmationToken, ...safe } = op;
  return {
    ...safe,
    hasPassword: !!passwordHash,
    recoveryCodesRemaining: Array.isArray(mfaRecoveryCodes)
      ? mfaRecoveryCodes.filter(c => !c.consumedAt).length
      : 0,
    // XOLOLO 2026-12-14: UI muestra "sin confirmar" cuando aplique.
    // confirmedAt === null significa "pendiente"; undefined (cuentas
    // viejas sin el campo) significa "pre-confirmado".
    isPendingConfirmation: op.confirmedAt === null,
    hasConfirmationToken: !!confirmationToken,
  };
};

const list = async (req, res) => {
  try {
    const operators = await listOperators();
    return res.json({
      operators: operators.map(sanitize),
      roles: Object.values(ROLES).map(r => ({ key: r, label: ROLE_LABELS[r] })),
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[admin-operators.list]', e?.message);
    return res.status(500).json({ error: 'internal' });
  }
};

const create = async (req, res) => {
  try {
    const { email, name, role } = req.body || {};
    if (!email || !name || !role) {
      return res.status(400).json({ error: 'missing_fields' });
    }
    if (!isValidRole(role)) {
      return res.status(400).json({ error: 'role_invalid' });
    }
    const operator = await createOperator({
      email,
      name,
      role,
      createdBy: req.operator.id,
    });

    // XOLOLO 2026-12-14: si es consultor_xololo, auto-crea su registro
    // en el CRM roster para que al entrar a /ops/consultor ya tenga
    // perfil. Especialidades vacías; admin las llena desde /ops/contact.
    if (operator.role === ROLES.CONSULTOR_XOLOLO) {
      try {
        await upsertConsultant(
          {
            userId: operator.id,
            email: operator.email,
            displayName: operator.name,
            isActive: true,
            specialties: { states: [], communities: [], topics: [] },
          },
          { operatorEmail: req.operator?.email || null }
        );
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[admin-operators.create autoConsultant]', e?.message);
      }
    }

    return res.status(201).json({ operator: sanitize(operator) });
  } catch (e) {
    if (e.message === 'email_already_exists') {
      return res.status(409).json({ error: 'email_already_exists' });
    }
    if (e.message === 'validation_failed') {
      return res.status(400).json({ error: 'validation_failed', details: e.details });
    }
    // eslint-disable-next-line no-console
    console.error('[admin-operators.create]', e?.message);
    return res.status(500).json({ error: 'internal' });
  }
};

const update = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, role, permissionsOverrides } = req.body || {};

    // No permitir que super_admin se cambie su propio rol (puede
    // generar lockout). Super admin edita otro operator; para
    // cambiar su propio rol debe hacerlo otro super_admin.
    if (id === req.operator.id && role && role !== req.operator.role) {
      return res.status(400).json({ error: 'cannot_change_own_role' });
    }

    const patch = {};
    if (name !== undefined) patch.name = String(name).trim();
    if (role !== undefined) {
      if (!isValidRole(role)) return res.status(400).json({ error: 'role_invalid' });
      patch.role = role;
    }
    if (permissionsOverrides !== undefined) {
      if (!Array.isArray(permissionsOverrides)) {
        return res.status(400).json({ error: 'permissions_overrides_invalid' });
      }
      patch.permissionsOverrides = permissionsOverrides;
    }

    const operator = await updateOperator(id, patch);
    return res.json({ operator: sanitize(operator) });
  } catch (e) {
    if (e.message === 'operator_not_found') {
      return res.status(404).json({ error: 'operator_not_found' });
    }
    // eslint-disable-next-line no-console
    console.error('[admin-operators.update]', e?.message);
    return res.status(500).json({ error: 'internal' });
  }
};

const suspend = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};
    if (id === req.operator.id) {
      return res.status(400).json({ error: 'cannot_suspend_self' });
    }
    const target = await getOperatorById(id);
    if (!target) return res.status(404).json({ error: 'operator_not_found' });
    // No permitir suspender al único super admin activo.
    if (target.role === ROLES.SUPER_ADMIN) {
      const all = await listOperators();
      const activeSuperAdmins = all.filter(
        o => o.role === ROLES.SUPER_ADMIN && !o.suspendedAt && o.id !== id
      );
      if (activeSuperAdmins.length === 0) {
        return res.status(400).json({ error: 'cannot_suspend_last_super_admin' });
      }
    }
    const operator = await suspendOperator(id, {
      suspendedBy: req.operator.id,
      reason,
    });
    return res.json({ operator: sanitize(operator) });
  } catch (e) {
    if (e.message === 'operator_not_found') {
      return res.status(404).json({ error: 'operator_not_found' });
    }
    // eslint-disable-next-line no-console
    console.error('[admin-operators.suspend]', e?.message);
    return res.status(500).json({ error: 'internal' });
  }
};

const reinstate = async (req, res) => {
  try {
    const { id } = req.params;
    const operator = await reinstateOperator(id);
    return res.json({ operator: sanitize(operator) });
  } catch (e) {
    if (e.message === 'operator_not_found') {
      return res.status(404).json({ error: 'operator_not_found' });
    }
    // eslint-disable-next-line no-console
    console.error('[admin-operators.reinstate]', e?.message);
    return res.status(500).json({ error: 'internal' });
  }
};

/**
 * Setea password al operator. Usado por super_admin para asignar la
 * contraseña inicial a un operator recién creado (hoy no les llega
 * email; en el futuro mandar email con link reset).
 *
 * Validaciones: mínimo 12 chars. El operator target puede ser
 * cualquiera, incluyendo el super_admin que está invocando.
 */
const setPassword = async (req, res) => {
  try {
    const { id } = req.params;
    const { password } = req.body || {};
    if (!password || typeof password !== 'string' || password.length < 12) {
      return res.status(400).json({ error: 'password_too_short', requiredMinLength: 12 });
    }
    const hash = await hashPassword(password);
    let operator = await updateOperator(id, { passwordHash: hash });

    // XOLOLO 2026-12-14: si el operator es consultor_xololo y aún no
    // se confirma, generamos token y disparamos email de bienvenida.
    // Fire-and-forget: si falla el email, la password ya quedó seteada
    // y el admin puede reintentar con el botón Reenviar.
    let emailResult = { sent: false, reason: 'not_applicable' };
    if (operator.role === ROLES.CONSULTOR_XOLOLO && operator.confirmedAt === null) {
      try {
        const { token } = await generateConfirmationToken(id);
        operator = await getOperatorById(id);
        emailResult = await sendOperatorWelcomeEmail({ operator, token });
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[admin-operators.setPassword confirmation]', e?.message);
        emailResult = { sent: false, reason: 'confirmation_failed' };
      }
    }

    return res.json({
      operator: sanitize(operator),
      confirmationEmail: emailResult,
    });
  } catch (e) {
    if (e.message === 'operator_not_found') {
      return res.status(404).json({ error: 'operator_not_found' });
    }
    // eslint-disable-next-line no-console
    console.error('[admin-operators.setPassword]', e?.message);
    return res.status(500).json({ error: 'internal' });
  }
};

// XOLOLO 2026-12-14: reenviar magic link. Útil cuando el operator
// perdió el email original o le expiró el token.
const resendConfirmation = async (req, res) => {
  try {
    const { id } = req.params;
    const operator = await getOperatorById(id);
    if (!operator) return res.status(404).json({ error: 'operator_not_found' });
    if (operator.role !== ROLES.CONSULTOR_XOLOLO) {
      return res.status(400).json({ error: 'role_does_not_need_confirmation' });
    }
    if (operator.confirmedAt) {
      return res.status(400).json({ error: 'already_confirmed' });
    }
    const { token } = await generateConfirmationToken(id);
    const fresh = await getOperatorById(id);
    const emailResult = await sendOperatorWelcomeEmail({ operator: fresh, token });
    return res.json({ ok: true, confirmationEmail: emailResult });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[admin-operators.resendConfirmation]', e?.message);
    return res.status(500).json({ error: 'internal' });
  }
};

module.exports = {
  list,
  create,
  update,
  suspend,
  reinstate,
  setPassword,
  resendConfirmation,
};
