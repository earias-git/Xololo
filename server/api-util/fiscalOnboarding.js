// XOLOLO 2026-12-23 — Alta fiscal del Negocio en el PAC (PR 2 facturación).
//
// Persistencia: user.attributes.profile.metadata.xololoBilling (solo el
// servidor escribe metadata, así el Negocio no puede marcarse "listo"):
//
//   {
//     clientId,      // el Negocio como cliente de la cuenta maestra Xololo
//                    // (receptor de los CFDI que Xololo le emite)
//     csf:        { rfc, razonSocial, regimenFiscal, cpFiscal, parsedAt },
//     validation: { fiscalStatus, efosValid, satRisky, satHits, checkedAt },
//     efosBlocked,   // true si aparece en 69-B (EFOS) o el SAT lo marca riesgoso
//     issuer:     { id, satReady, csdExpiresAt, createdAt, updatedAt } | null,
//   }
//
// La Constancia la lee el PAC; el régimen que trae es el dato
// autoritativo (ADR-010). Aquí solo se guarda y se compara con el perfil
// declarado: aplicarlo al perfil fiscal es una acción explícita del
// Negocio en Mi cuenta.

const BILLING_KEY = 'xololoBilling';

class FiscalOnboardingError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'FiscalOnboardingError';
    this.code = code;
  }
}

const readBilling = user => user?.attributes?.profile?.metadata?.[BILLING_KEY] || {};

const readTaxProfile = user => user?.attributes?.profile?.protectedData?.xololoTaxProfile || {};

const loadUser = async (isdk, userId) => {
  const resp = await isdk.users.show({ id: userId });
  return resp.data.data;
};

const saveBilling = async ({ isdk, userId, existing, patch }) => {
  const merged = { ...existing, ...patch };
  await isdk.users.updateProfile({ id: userId, metadata: { [BILLING_KEY]: merged } });
  return merged;
};

const extractCsf = client => ({
  rfc: client?.tax_id ? String(client.tax_id).toUpperCase() : null,
  razonSocial: client?.legal_name || null,
  regimenFiscal: client?.tax_system ? String(client.tax_system) : null,
  cpFiscal: client?.address?.zip || client?.zip || null,
});

const isEfosBlocked = v => v?.efosValid === false || v?.satRisky === true;

const normText = s =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

// Campos del perfil fiscal declarado que no coinciden con la Constancia.
const compareWithTaxProfile = (csf, taxProfile) => {
  if (!csf) return [];
  const pairs = [
    ['rfc', normText(csf.rfc), normText(taxProfile?.rfc)],
    ['razonSocial', normText(csf.razonSocial), normText(taxProfile?.razonSocial)],
    ['regimenFiscal', String(csf.regimenFiscal || ''), String(taxProfile?.regimenFiscal || '')],
    ['cpFiscal', String(csf.cpFiscal || ''), String(taxProfile?.cpFiscal || '')],
  ];
  return pairs.filter(([, fromCsf, declared]) => fromCsf && fromCsf !== declared).map(([f]) => f);
};

const toValidation = v => ({
  fiscalStatus: v.fiscalStatus || null,
  efosValid: v.efosValid ?? null,
  satRisky: !!v.satRisky,
  satHits: Array.isArray(v.satHits) ? v.satHits : [],
  checkedAt: new Date().toISOString(),
});

const alertOpsIfNewlyBlocked = async ({ notifyOps, userId, before, after, csf }) => {
  if (!notifyOps || !after.efosBlocked || before.efosBlocked) return;
  try {
    await notifyOps({ userId, rfc: csf?.rfc || null, validation: after.validation });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[fiscalOnboarding] aviso OPS falló', e?.message);
  }
};

/**
 * Lee la Constancia (PDF) en el PAC, valida RFC + listas del SAT y
 * persiste el resultado. Devuelve el billing guardado y las diferencias
 * con el perfil fiscal declarado.
 */
const processSellerCsf = async ({ isdk, pac, userId, fileBuffer, fileName, notifyOps }) => {
  const user = await loadUser(isdk, userId);
  const existing = readBilling(user);
  const client = await pac.uploadClientCsf({
    fileBuffer,
    fileName,
    clientId: existing.clientId || undefined,
  });
  if (!client?.id) throw new FiscalOnboardingError('csf_unreadable');
  const csf = { ...extractCsf(client), parsedAt: new Date().toISOString() };
  const validation = toValidation(await pac.validateClient({ clientId: client.id }));
  const billing = await saveBilling({
    isdk,
    userId,
    existing,
    patch: { clientId: client.id, csf, validation, efosBlocked: isEfosBlocked(validation) },
  });
  await alertOpsIfNewlyBlocked({ notifyOps, userId, before: existing, after: billing, csf });
  return { billing, mismatches: compareWithTaxProfile(csf, readTaxProfile(user)) };
};

/** Repite la validación fiscal/EFOS sin volver a subir la Constancia. */
const revalidateSeller = async ({ isdk, pac, userId, notifyOps }) => {
  const user = await loadUser(isdk, userId);
  const existing = readBilling(user);
  if (!existing.clientId) throw new FiscalOnboardingError('csf_required');
  const validation = toValidation(await pac.validateClient({ clientId: existing.clientId }));
  const billing = await saveBilling({
    isdk,
    userId,
    existing,
    patch: { validation, efosBlocked: isEfosBlocked(validation) },
  });
  await alertOpsIfNewlyBlocked({
    notifyOps,
    userId,
    before: existing,
    after: billing,
    csf: existing.csf,
  });
  return { billing, mismatches: compareWithTaxProfile(existing.csf, readTaxProfile(user)) };
};

/**
 * Crea el emisor (equipo Connect) del Negocio con los datos de su
 * Constancia y devuelve el link de alta del PAC (CSD + manifiesto).
 * Si ya existe, solo genera un link nuevo. Ojo: cada link nuevo limpia la
 * contraseña de CSD que el Negocio haya capturado a medias en el PAC.
 */
const connectIssuer = async ({ isdk, pac, userId }) => {
  const user = await loadUser(isdk, userId);
  const existing = readBilling(user);
  const { csf } = existing;
  if (!csf?.rfc || !csf?.razonSocial || !csf?.regimenFiscal || !csf?.cpFiscal) {
    throw new FiscalOnboardingError('csf_required');
  }
  if (existing.efosBlocked) throw new FiscalOnboardingError('efos_blocked');
  if (existing.validation?.fiscalStatus === 'not_valid') {
    throw new FiscalOnboardingError('fiscal_invalid');
  }

  if (existing.issuer?.id) {
    const onboardingUrl = await pac.getIssuerOnboardingUrl(existing.issuer.id);
    return { billing: existing, onboardingUrl };
  }

  const profile = user.attributes?.profile || {};
  const created = await pac.createIssuer({
    legalName: csf.razonSocial,
    taxId: csf.rfc,
    taxSystem: csf.regimenFiscal,
    alias: profile.publicData?.businessName || profile.displayName || csf.razonSocial,
    address: { zip: csf.cpFiscal },
    metadata: { xololoUserId: userId },
  });
  const nowIso = new Date().toISOString();
  const billing = await saveBilling({
    isdk,
    userId,
    existing,
    patch: {
      issuer: {
        id: created.id,
        satReady: !!created.satReady,
        csdExpiresAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    },
  });
  const onboardingUrl = created.onboardingUrl || (await pac.getIssuerOnboardingUrl(created.id));
  return { billing, onboardingUrl };
};

/** Consulta al PAC el estado SAT del emisor (por si se perdió el webhook). */
const refreshIssuerStatus = async ({ isdk, pac, userId }) => {
  const user = await loadUser(isdk, userId);
  const existing = readBilling(user);
  if (!existing.issuer?.id) return { billing: existing };
  const issuer = await pac.getIssuer(existing.issuer.id);
  const billing = await saveBilling({
    isdk,
    userId,
    existing,
    patch: {
      issuer: {
        ...existing.issuer,
        satReady: issuer.satReady,
        csdExpiresAt: issuer.csdExpiresAt,
        updatedAt: new Date().toISOString(),
      },
    },
  });
  return { billing };
};

/**
 * Webhook `teams.sat.completed`: el Negocio terminó su alta (CSD +
 * manifiesto). El equipo se creó con metadata.xololoUserId.
 */
const markIssuerSatReady = async ({ isdk, event }) => {
  const team = event?.object || {};
  const userId = team.metadata?.xololoUserId;
  if (!userId) return { updated: false, reason: 'no_xololo_user' };
  const user = await loadUser(isdk, userId);
  const existing = readBilling(user);
  if (!existing.issuer?.id || existing.issuer.id !== team.id) {
    return { updated: false, reason: 'issuer_mismatch' };
  }
  await saveBilling({
    isdk,
    userId,
    existing,
    patch: {
      issuer: {
        ...existing.issuer,
        satReady: true,
        csdExpiresAt: team.sat?.csd_expires_at || existing.issuer.csdExpiresAt || null,
        updatedAt: new Date().toISOString(),
      },
    },
  });
  return { updated: true, userId };
};

// Vista para el propio Negocio: sin ids internos del PAC.
const toSellerView = billing => ({
  csf: billing.csf || null,
  validation: billing.validation
    ? {
        fiscalStatus: billing.validation.fiscalStatus,
        efosValid: billing.validation.efosValid,
        satRisky: billing.validation.satRisky,
        checkedAt: billing.validation.checkedAt,
      }
    : null,
  efosBlocked: !!billing.efosBlocked,
  issuer: billing.issuer
    ? {
        connected: true,
        satReady: !!billing.issuer.satReady,
        csdExpiresAt: billing.issuer.csdExpiresAt || null,
      }
    : { connected: false, satReady: false, csdExpiresAt: null },
});

module.exports = {
  BILLING_KEY,
  FiscalOnboardingError,
  readBilling,
  readTaxProfile,
  extractCsf,
  isEfosBlocked,
  compareWithTaxProfile,
  processSellerCsf,
  revalidateSeller,
  connectIssuer,
  refreshIssuerStatus,
  markIssuerSatReady,
  toSellerView,
};
