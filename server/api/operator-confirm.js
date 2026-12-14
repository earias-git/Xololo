// XOLOLO 2026-12-14 — confirmación de cuenta operator por magic link.
//
// POST /api/public/operator-confirm  body: { token }
//
// Público (sin auth). Valida el token contra operatorDirectory. Si
// vigente, marca confirmedAt=now y devuelve email para que la UI
// muestre bienvenida.

const {
  getOperatorByConfirmationToken,
  markOperatorConfirmed,
} = require('../api-util/operatorDirectory');

const confirm = async (req, res) => {
  try {
    const token = String(req.body?.token || '').trim();
    if (!token) return res.status(400).json({ error: 'token_required' });
    const op = await getOperatorByConfirmationToken(token);
    if (!op) {
      // Puede ser expirado o inexistente; no distinguimos para no
      // facilitar enumeration attacks.
      return res.status(404).json({ error: 'invalid_or_expired' });
    }
    if (op.confirmedAt) {
      // Ya confirmada antes: idempotente, devuelve ok igual.
      return res.json({ ok: true, email: op.email, alreadyConfirmed: true });
    }
    await markOperatorConfirmed(op.id);
    return res.json({ ok: true, email: op.email, alreadyConfirmed: false });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[operator-confirm]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  confirm,
};
