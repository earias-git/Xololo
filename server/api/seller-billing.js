// XOLOLO 2026-12-23 — Facturación electrónica del Negocio (PR 2).
//
//   GET  /api/seller-billing[?refresh=1]
//     200 → { configured, eligible, legalPersonType, billing }
//         configured=false cuando el PAC no está configurado en este
//         ambiente: el panel de Mi cuenta no se muestra.
//         refresh=1 consulta al PAC el estado SAT del emisor.
//   POST /api/seller-billing/revalidate   → repite la validación RFC + EFOS
//   POST /api/seller-billing/connect      → crea el emisor y devuelve el link de alta
//     200 → { billing, onboardingUrl }
//
//   Errores: 401 unauthorized · 403 not_applicable (vendedor particular)
//            400 csf_required | efos_blocked | fiscal_invalid
//            409 connect_unavailable (Connect no activo o llave de prueba)
//            502 pac_error · 503 pac_not_configured
//
// La Constancia se procesa al subirla en upload-legal-doc (slot
// constanciaFiscal), no aquí.

const { getSdk } = require('../api-util/sdk');
const { getIntegrationSdk } = require('../api-util/integrationSdk');
const { getPacClient, isPacConfigured, GigstackError } = require('../api-util/billing');
const {
  FiscalOnboardingError,
  readBilling,
  revalidateSeller,
  connectIssuer,
  refreshIssuerStatus,
  toSellerView,
} = require('../api-util/fiscalOnboarding');
const { notifyOpsEfos } = require('../api-util/fiscalOpsAlert');

const MORAL_REGIMENES = new Set(['601', '603']);

const resolveSeller = async (req, res) => {
  try {
    const sdk = getSdk(req, res);
    const resp = await sdk.currentUser.show();
    const user = resp.data.data;
    return { userId: user.id.uuid, user };
  } catch (e) {
    return null;
  }
};

const isCasual = user => user?.attributes?.profile?.publicData?.sellerMode === 'casual_reseller';

const legalPersonTypeFor = (fullUser, billing) => {
  const declared = fullUser?.attributes?.profile?.metadata?.xololoLegalDocs?.personType;
  if (declared) return declared;
  const regimen =
    billing?.csf?.regimenFiscal ||
    fullUser?.attributes?.profile?.protectedData?.xololoTaxProfile?.regimenFiscal;
  return MORAL_REGIMENES.has(String(regimen || '')) ? 'moral' : 'fisica';
};

const sendError = (res, e, where) => {
  if (e instanceof FiscalOnboardingError) {
    return res.status(400).json({ error: e.code });
  }
  if (e instanceof GigstackError) {
    // eslint-disable-next-line no-console
    console.warn(`[seller-billing.${where}] PAC`, e.status, e.code, e.message);
    return res.status(502).json({ error: 'pac_error', code: e.code || null });
  }
  // eslint-disable-next-line no-console
  console.error(`[seller-billing.${where}]`, e?.message);
  return res.status(500).json({ error: 'internal' });
};

const guard = async (req, res) => {
  const seller = await resolveSeller(req, res);
  if (!seller) {
    res.status(401).json({ error: 'unauthorized' });
    return null;
  }
  if (isCasual(seller.user)) {
    res.status(403).json({ error: 'not_applicable' });
    return null;
  }
  const isdk = getIntegrationSdk();
  if (!isdk) {
    res.status(500).json({ error: 'integration_api_missing' });
    return null;
  }
  return { ...seller, isdk };
};

const getStatus = async (req, res) => {
  const seller = await resolveSeller(req, res);
  if (!seller) return res.status(401).json({ error: 'unauthorized' });
  const configured = isPacConfigured();
  if (!configured || isCasual(seller.user)) {
    return res.json({ configured, eligible: false, legalPersonType: null, billing: null });
  }
  const isdk = getIntegrationSdk();
  if (!isdk) return res.status(500).json({ error: 'integration_api_missing' });
  try {
    const fullUser = (await isdk.users.show({ id: seller.userId })).data.data;
    let billing = readBilling(fullUser);
    if (req.query.refresh === '1' && billing.issuer?.id) {
      ({ billing } = await refreshIssuerStatus({
        isdk,
        pac: getPacClient(),
        userId: seller.userId,
      }));
    }
    return res.json({
      configured,
      eligible: true,
      legalPersonType: legalPersonTypeFor(fullUser, billing),
      billing: toSellerView(billing),
    });
  } catch (e) {
    return sendError(res, e, 'get');
  }
};

const revalidate = async (req, res) => {
  if (!isPacConfigured()) return res.status(503).json({ error: 'pac_not_configured' });
  const ctx = await guard(req, res);
  if (!ctx) return undefined;
  try {
    const { billing, mismatches } = await revalidateSeller({
      isdk: ctx.isdk,
      pac: getPacClient(),
      userId: ctx.userId,
      notifyOps: notifyOpsEfos,
    });
    return res.json({ billing: toSellerView(billing), mismatches });
  } catch (e) {
    return sendError(res, e, 'revalidate');
  }
};

const connect = async (req, res) => {
  if (!isPacConfigured()) return res.status(503).json({ error: 'pac_not_configured' });
  const ctx = await guard(req, res);
  if (!ctx) return undefined;
  try {
    const { billing, onboardingUrl } = await connectIssuer({
      isdk: ctx.isdk,
      pac: getPacClient(),
      userId: ctx.userId,
    });
    return res.json({ billing: toSellerView(billing), onboardingUrl });
  } catch (e) {
    // Crear equipos hijo exige Connect activo y llave de producción; con
    // llave de prueba o sin Connect el PAC lo rechaza.
    if (e instanceof GigstackError && [400, 401, 402, 403].includes(e.status)) {
      // eslint-disable-next-line no-console
      console.warn('[seller-billing.connect] Connect no disponible', e.status, e.code, e.message);
      return res.status(409).json({ error: 'connect_unavailable', code: e.code || null });
    }
    return sendError(res, e, 'connect');
  }
};

module.exports = { getStatus, revalidate, connect, legalPersonTypeFor };
