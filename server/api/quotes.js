// XOLOLO 2026-12-07 — Feature "Enviar Presupuesto" PR 1 backbone.
//
// Endpoints:
//   POST  /api/quotes/create            seller crea
//   GET   /api/quotes/mine               seller lista propias
//   POST  /api/quotes/revoke             seller revoca
//   GET   /api/quotes/public/:token      público (marca viewed)
//   POST  /api/quotes/accept/:token      buyer acepta (requiere auth)
//   POST  /api/quotes/send-email         seller dispara email
//
// La capa de cobro (construir tx Sharetribe con lineItems + descuento
// de la quote) vive en PR 4 — este PR solo persiste la quote y
// transiciona su status.

const { getSdk, getTrustedSdk } = require('../api-util/sdk');
const { getIntegrationSdk } = require('../api-util/integrationSdk');
const {
  validateCreateQuoteInput,
  buildQuoteShape,
  maybeExpire,
} = require('../api-util/quotesSchema');
const {
  createQuote,
  getQuoteById,
  getQuoteByToken,
  updateQuote,
  listQuotesBySeller,
} = require('../api-util/quotesStorage');
const { canSendQuote } = require('../api-util/quotesGate');
const { sendQuoteEmail } = require('../api-util/quoteEmail');

// ----------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------

const readCurrentUser = async req => {
  const sdk = getSdk(req, {});
  const resp = await sdk.currentUser.show();
  return resp?.data?.data || null;
};

const legalSnapshotFromUser = user => {
  const pd = user?.attributes?.profile?.publicData || {};
  const prot = user?.attributes?.profile?.protectedData || {};
  const taxProfile = prot.xololoTaxProfile || pd.xololoTaxProfile || {};
  return {
    displayName: user?.attributes?.profile?.displayName || null,
    legalName: pd.legalName || taxProfile.legalName || null,
    rfc: taxProfile.rfc || pd.rfc || null,
    phone: pd.whatsapp || pd.phone || null,
    email: user?.attributes?.email || null,
    logoUrl: pd.logoUrl || null,
    address: {
      street: pd.originStreet || pd.street || null,
      postalCode: pd.originPostalCode || null,
      city: pd.originArea2 || null,
      state: pd.originArea1 || null,
      country: 'MX',
    },
    capturedAt: new Date().toISOString(),
  };
};

const sendJson = (res, status, body) =>
  res.status(status).set('Content-Type', 'application/json').send(JSON.stringify(body));

// XOLOLO 2026-12-08 — resuelve si el email del buyer YA es user de
// Xololo. Se consulta vía Integration SDK y se persiste en el quote
// para que la hoja membretada rute directo a login (en vez del modal
// de signup) cuando corresponda. Devuelve true/false/null (null si no
// pudimos verificar — fallback seguro al modal).
//
// NUNCA lanza — cualquier error (SDK no disponible, query inválida,
// red caída) regresa null para que create/update sigan funcionando
// aunque la verificación falle.
const resolveBuyerIsExistingUser = async email => {
  try {
    if (!email) return null;
    const clean = String(email).trim().toLowerCase();
    if (!clean) return null;
    const isdk = getIntegrationSdk();
    if (!isdk) return null;
    const resp = await isdk.users.query({ email: clean });
    const user = resp?.data?.data?.[0];
    return !!user?.id?.uuid;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[quotes.resolveBuyerIsExistingUser]', e?.message);
    return null;
  }
};

// ----------------------------------------------------------------------
// POST /api/quotes/create
// ----------------------------------------------------------------------
const create = async (req, res) => {
  try {
    const user = await readCurrentUser(req);
    if (!user) return sendJson(res, 401, { error: 'unauthorized' });

    const gate = canSendQuote(user);
    if (!gate.allowed) {
      return sendJson(res, 403, { error: 'quote_feature_gated', reason: gate.reason });
    }

    const validation = validateCreateQuoteInput(req.body);
    if (!validation.valid) {
      return sendJson(res, 400, { error: 'invalid_input', details: validation.errors });
    }

    const quote = buildQuoteShape({
      sellerId: user.id?.uuid || user.id,
      input: req.body,
      legalSnapshot: legalSnapshotFromUser(user),
    });
    // XOLOLO 2026-12-08 — lookup Xololo-user por email del buyer.
    // Si ya tiene cuenta, el flujo de aceptación saltará el signup
    // y lo mandará a /login prellenado. No bloquea: null → fallback
    // al flujo signup normal.
    quote.buyerMeta.isExistingUser = await resolveBuyerIsExistingUser(
      quote.buyerMeta.email
    );
    await createQuote(quote);
    return sendJson(res, 201, {
      id: quote.id,
      token: quote.token,
      publicUrl: `/presupuesto/${quote.token}`,
      expiresAt: quote.expiresAt,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[quotes.create]', e?.message);
    return sendJson(res, 500, { error: 'internal' });
  }
};

// ----------------------------------------------------------------------
// GET /api/quotes/mine?limit=50&cursor=...
// ----------------------------------------------------------------------
const mine = async (req, res) => {
  try {
    const user = await readCurrentUser(req);
    if (!user) return sendJson(res, 401, { error: 'unauthorized' });

    const sellerId = user.id?.uuid || user.id;
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 50), 200);
    const continuationToken = req.query.cursor || undefined;
    const page = await listQuotesBySeller(sellerId, { limit, continuationToken });

    // Re-expire silenciosamente las que ya pasaron su TTL en la lectura,
    // así la UI del seller ve estados correctos sin que corramos un
    // cron de barrido.
    const items = page.items.map(q => maybeExpire(q));
    return sendJson(res, 200, {
      items,
      nextCursor: page.nextContinuationToken || null,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[quotes.mine]', e?.message);
    return sendJson(res, 500, { error: 'internal' });
  }
};

// ----------------------------------------------------------------------
// GET /api/quotes/public/:token
// Público (sin auth). Marca viewed_at la primera vez.
// ----------------------------------------------------------------------
const publicByToken = async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) return sendJson(res, 400, { error: 'missing_token' });
    const quote = await getQuoteByToken(token);
    if (!quote) return sendJson(res, 404, { error: 'not_found' });

    const expired = maybeExpire(quote);
    let current = expired;
    if (expired.status === 'expired' && quote.status !== 'expired') {
      await updateQuote(expired);
      current = expired;
    }
    if (current.status === 'revoked') {
      return sendJson(res, 410, { error: 'revoked' });
    }

    // Marca viewed solo si está en draft/sent — no sobrescribe
    // accepted/expired.
    if (!current.viewedAt && (current.status === 'draft' || current.status === 'sent')) {
      current = { ...current, viewedAt: new Date().toISOString(), status: 'viewed' };
      await updateQuote(current);
    }
    // No expongas el sellerId interno al público; el buyer ve el shape
    // completo salvo campos internos.
    const { acceptedBy, ...publicShape } = current;
    return sendJson(res, 200, { quote: publicShape });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[quotes.publicByToken]', e?.message);
    return sendJson(res, 500, { error: 'internal' });
  }
};

// ----------------------------------------------------------------------
// POST /api/quotes/accept/:token
// Marca accepted + guarda buyerId. La creación de la tx Sharetribe
// vive en PR 4 (aquí solo persistimos el status).
// ----------------------------------------------------------------------
const accept = async (req, res) => {
  try {
    const user = await readCurrentUser(req);
    if (!user) return sendJson(res, 401, { error: 'unauthorized' });

    const token = String(req.params.token || '').trim();
    if (!token) return sendJson(res, 400, { error: 'missing_token' });
    const quote = await getQuoteByToken(token);
    if (!quote) return sendJson(res, 404, { error: 'not_found' });
    const current = maybeExpire(quote);
    if (current.status === 'expired') return sendJson(res, 410, { error: 'expired' });
    if (current.status === 'revoked') return sendJson(res, 410, { error: 'revoked' });
    if (current.status === 'accepted') {
      return sendJson(res, 409, { error: 'already_accepted', txId: current.txId });
    }

    const buyerId = user.id?.uuid || user.id;
    // Nadie puede aceptar su propio presupuesto.
    if (buyerId === current.sellerId) {
      return sendJson(res, 403, { error: 'seller_cannot_accept_own_quote' });
    }

    const accepted = {
      ...current,
      status: 'accepted',
      acceptedAt: new Date().toISOString(),
      acceptedBy: buyerId,
    };
    await updateQuote(accepted);

    // XOLOLO 2026-12-07 — PR 4: construir checkoutUrl apuntando al
    // primary item del presupuesto + ?quote=TOKEN. CheckoutPage (PR 4
    // Parte 2) leerá el token, armará additionalCartItems con los
    // extras, y pasará orderData.xololoQuoteToken a initiate-privileged.
    // Server-side se recalcula el descuento desde la quote real
    // (ver quotesDiscount.js) para evitar manipulación del cliente.
    const primary = accepted.items?.[0];
    let checkoutUrl = null;
    if (primary?.listingId) {
      // Slug del listing: si el snapshot lo trae, lo usamos; sino
      // placeholder genérico (routing acepta cualquier slug — Sharetribe
      // resuelve por id).
      const slug = primary.snapshot?.slug || 'presupuesto';
      checkoutUrl = `/l/${encodeURIComponent(slug)}/${encodeURIComponent(
        primary.listingId
      )}/checkout?quote=${encodeURIComponent(accepted.token)}`;
    }

    return sendJson(res, 200, {
      ok: true,
      id: accepted.id,
      token: accepted.token,
      checkoutUrl,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[quotes.accept]', e?.message);
    return sendJson(res, 500, { error: 'internal' });
  }
};

// ----------------------------------------------------------------------
// POST /api/quotes/revoke   body: { id }
// ----------------------------------------------------------------------
const revoke = async (req, res) => {
  try {
    const user = await readCurrentUser(req);
    if (!user) return sendJson(res, 401, { error: 'unauthorized' });

    const id = String(req.body?.id || '').trim();
    if (!id) return sendJson(res, 400, { error: 'missing_id' });
    const quote = await getQuoteById(id);
    if (!quote) return sendJson(res, 404, { error: 'not_found' });
    const sellerId = user.id?.uuid || user.id;
    if (quote.sellerId !== sellerId) return sendJson(res, 403, { error: 'forbidden' });
    if (quote.status === 'accepted') {
      return sendJson(res, 409, { error: 'cannot_revoke_accepted' });
    }
    const revoked = {
      ...quote,
      status: 'revoked',
      revokedAt: new Date().toISOString(),
    };
    await updateQuote(revoked);
    return sendJson(res, 200, { ok: true });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[quotes.revoke]', e?.message);
    return sendJson(res, 500, { error: 'internal' });
  }
};

// ----------------------------------------------------------------------
// POST /api/quotes/send-email   body: { id }
// Stub en PR 1 — solo marca status 'sent'. El envío real por el
// servicio transaccional vive en PR 2/3 (seller podría dispararlo
// directo con mailto:, mientras tanto el stub registra la intención).
// ----------------------------------------------------------------------
const sendEmail = async (req, res) => {
  try {
    const user = await readCurrentUser(req);
    if (!user) return sendJson(res, 401, { error: 'unauthorized' });
    const id = String(req.body?.id || '').trim();
    if (!id) return sendJson(res, 400, { error: 'missing_id' });
    const quote = await getQuoteById(id);
    if (!quote) return sendJson(res, 404, { error: 'not_found' });
    const sellerId = user.id?.uuid || user.id;
    if (quote.sellerId !== sellerId) return sendJson(res, 403, { error: 'forbidden' });
    if (!quote.buyerMeta?.email) {
      return sendJson(res, 400, { error: 'buyer_email_missing' });
    }
    // XOLOLO 2026-12-08 — envío real vía Resend (hoja membretada HTML).
    // Toma el nombre del seller del legalSnapshot para branding.
    const sellerName =
      quote.legalSnapshot?.legalName ||
      quote.legalSnapshot?.displayName ||
      null;
    const result = await sendQuoteEmail({ quote, sellerName });
    const updated = {
      ...quote,
      status: quote.status === 'draft' ? 'sent' : quote.status,
    };
    await updateQuote(updated);
    return sendJson(res, 200, {
      ok: true,
      sentTo: quote.buyerMeta.email,
      sent: !!result?.sent,
      mode: result?.mode || null,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[quotes.sendEmail]', e?.message);
    return sendJson(res, 500, { error: 'internal' });
  }
};

// ----------------------------------------------------------------------
// POST /api/quotes/update   body: { id, ...input }
// Edita un presupuesto en draft/sent/viewed. No permite editar
// accepted/expired/revoked. Re-valida el input y reemplaza items/
// descuentos/entrega/ttl/notes conservando id, token, createdAt,
// sellerId, legalSnapshot.
// ----------------------------------------------------------------------
const update = async (req, res) => {
  try {
    const user = await readCurrentUser(req);
    if (!user) return sendJson(res, 401, { error: 'unauthorized' });

    const id = String(req.body?.id || '').trim();
    if (!id) return sendJson(res, 400, { error: 'missing_id' });
    const existing = await getQuoteById(id);
    if (!existing) return sendJson(res, 404, { error: 'not_found' });

    const sellerId = user.id?.uuid || user.id;
    if (existing.sellerId !== sellerId) return sendJson(res, 403, { error: 'forbidden' });

    const expired = maybeExpire(existing);
    if (expired.status === 'accepted') {
      return sendJson(res, 409, { error: 'cannot_edit_accepted' });
    }
    if (expired.status === 'revoked') {
      return sendJson(res, 409, { error: 'cannot_edit_revoked' });
    }
    if (expired.status === 'expired') {
      return sendJson(res, 409, { error: 'cannot_edit_expired' });
    }

    const { id: _idIgnore, ...inputPatch } = req.body;
    const validation = validateCreateQuoteInput(inputPatch);
    if (!validation.valid) {
      return sendJson(res, 400, { error: 'invalid_input', details: validation.errors });
    }

    // Construimos un shape fresco, conservando id/token/sellerId/
    // createdAt/legalSnapshot/status actual. expiresAt se recalcula
    // desde el TTL nuevo (el seller puede extender/reducir la validez
    // al editar).
    const newShape = buildQuoteShape({
      sellerId,
      input: inputPatch,
      legalSnapshot: existing.legalSnapshot,
    });
    const merged = {
      ...newShape,
      id: existing.id,
      token: existing.token,
      createdAt: existing.createdAt,
      viewedAt: existing.viewedAt,
      status: existing.status, // conserva viewed/sent si ya se envió
    };
    // XOLOLO 2026-12-08 — si el seller cambió el email del buyer al
    // editar, recalculamos el flag isExistingUser.
    merged.buyerMeta.isExistingUser = await resolveBuyerIsExistingUser(
      merged.buyerMeta.email
    );
    await updateQuote(merged);
    return sendJson(res, 200, { ok: true, id: merged.id, token: merged.token });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[quotes.update]', e?.message);
    return sendJson(res, 500, { error: 'internal' });
  }
};

module.exports = {
  create,
  mine,
  publicByToken,
  accept,
  revoke,
  sendEmail,
  update,
};
