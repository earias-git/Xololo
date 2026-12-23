// XOLOLO 2026-12-23 — Cliente REST de Gigstack v2 (https://docs.gigstack.io).
//
// - Auth: `Authorization: Bearer <GIGSTACK_API_KEY>`. La llave define el
//   ambiente (test/live); no hay forma de cambiarlo por request.
// - Connect: para operar sobre el equipo hijo de un Negocio se manda
//   `?team=<teamId>` con la llave de la cuenta maestra de Xololo.
// - Respuestas: unas vienen en sobre `{ success, data }` y otras en
//   crudo `{ message, data }` (facturas, cancelaciones). `request()`
//   devuelve siempre `data` (o el cuerpo si no hay `data`).
// - Idempotencia: campo `idempotency_key` en el body. En facturas de
//   ingreso un duplicado responde 400 con `message.duplicate` + el UUID
//   ya timbrado: lo tratamos como éxito para no timbrar dos veces.
//
// Montos en PESOS (no centavos), ver pacClient.js.

const PacClient = require('./pacClient');

const DEFAULT_BASE_URL = 'https://api.gigstack.io/v2';
const DEFAULT_TIMEOUT_MS = 20000;

class GigstackError extends Error {
  constructor({ status, code, message, details, duplicate, uuid }) {
    super(message || `gigstack_http_${status}`);
    this.name = 'GigstackError';
    this.status = status;
    this.code = code || null;
    this.details = details || null;
    this.duplicate = !!duplicate;
    this.uuid = uuid || null;
  }
}

const parseError = (status, json, text) => {
  if (json && json.success === false && json.error) {
    const { code, message, details } = json.error;
    return { status, code, message, details };
  }
  const m = json?.message;
  if (m && typeof m === 'object') {
    return {
      status,
      code: m.code || null,
      message: m.message || `gigstack_http_${status}`,
      details: m,
      duplicate: m.duplicate === true,
      uuid: m.uuid || null,
    };
  }
  return {
    status,
    code: json?.error?.code || json?.code || null,
    message:
      (typeof m === 'string' && m) || json?.error?.message || text || `gigstack_http_${status}`,
    details: json?.errors || json?.error || null,
  };
};

const compact = obj =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null));

const toApiTax = t =>
  compact({
    type: t.type,
    rate: t.rate,
    factor: t.factor || 'Tasa',
    withholding: !!t.withholding,
    inclusive: !!t.inclusive,
    base: t.base,
  });

// Item canónico Xololo → item Gigstack. Con `serviceId` referencia el
// catálogo del emisor; si no, va inline con sus claves SAT.
const toApiItem = it =>
  it.serviceId
    ? compact({ id: it.serviceId, quantity: it.quantity, unit_price: it.unitPrice })
    : compact({
        description: it.description,
        quantity: it.quantity,
        unit_price: it.unitPrice,
        product_key: it.productKey,
        unit_key: it.unitKey,
        unit_name: it.unitName,
        sku: it.sku,
        taxability: it.taxability,
        discount: it.discount,
        taxes: Array.isArray(it.taxes) ? it.taxes.map(toApiTax) : undefined,
      });

const toApiAddress = a =>
  a
    ? compact({
        country: a.country || 'MEX',
        street: a.street,
        exterior: a.exterior,
        interior: a.interior,
        neighborhood: a.neighborhood,
        city: a.city,
        municipality: a.municipality,
        state: a.state,
        zip: a.zip,
      })
    : undefined;

const MATCH_KEYS = { taxId: 'tax_id', email: 'email', name: 'name', phone: 'phone' };

class GigstackClient extends PacClient {
  constructor({ apiKey, baseUrl, fetchImpl, timeoutMs } = {}) {
    super();
    if (!apiKey) throw new Error('gigstack_api_key_missing');
    this.apiKey = apiKey;
    this.baseUrl = (baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.fetch = fetchImpl || globalThis.fetch;
    this.timeoutMs = timeoutMs || DEFAULT_TIMEOUT_MS;
  }

  async request(method, path, { issuerId, query, body, form } = {}) {
    const url = new URL(this.baseUrl + path);
    Object.entries(compact({ ...query, team: issuerId })).forEach(([k, v]) =>
      url.searchParams.set(k, String(v))
    );
    const headers = { Authorization: `Bearer ${this.apiKey}`, Accept: 'application/json' };
    let payload;
    if (form) {
      payload = form;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await this.fetch(url.toString(), {
      method,
      headers,
      body: payload,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch (e) {
      json = null;
    }
    if (!res.ok || json?.success === false) {
      throw new GigstackError(parseError(res.status, json, text));
    }
    if (json && Object.prototype.hasOwnProperty.call(json, 'data')) return json.data;
    return json;
  }

  // --- Emisores (equipos Connect) -----------------------------------

  async createIssuer({ legalName, taxId, taxSystem, alias, address, supportEmail, metadata }) {
    const data = await this.request('POST', '/teams', {
      body: compact({
        legal_name: legalName,
        tax_id: taxId,
        tax_system: taxSystem,
        brand: alias ? { alias } : undefined,
        address: toApiAddress(address),
        support_email: supportEmail,
        metadata,
        generate_onboarding_url: true,
      }),
    });
    return {
      id: data.id,
      onboardingUrl: data.onboarding_url || null,
      satReady: !!data.sat?.completed,
    };
  }

  async getIssuer(issuerId) {
    const data = await this.request('GET', `/teams/${encodeURIComponent(issuerId)}`);
    return {
      id: data.id,
      taxId: data.tax_id || null,
      satReady: !!data.sat?.completed,
      csdExpiresAt: data.sat?.csd_expires_at || null,
    };
  }

  // Cada llamada limpia la contraseña de CSD guardada en Gigstack, así
  // que solo se pide cuando el Negocio va a completar su alta.
  async getIssuerOnboardingUrl(issuerId) {
    return this.request('GET', `/teams/${encodeURIComponent(issuerId)}/onboarding-url`);
  }

  // --- Clientes -------------------------------------------------------

  async upsertClient({ issuerId, client, matchOn = 'taxId' }) {
    const searchValue = client[matchOn];
    const body = compact({
      name: client.name,
      legal_name: client.legalName,
      tax_id: client.taxId,
      tax_system: client.taxSystem,
      use: client.use,
      email: client.email,
      address: toApiAddress({ ...client.address, zip: client.zip ?? client.address?.zip }),
      metadata: client.metadata,
      search:
        searchValue && MATCH_KEYS[matchOn]
          ? { on_key: MATCH_KEYS[matchOn], on_value: searchValue, update: true, auto_create: true }
          : undefined,
    });
    return this.request('POST', '/clients', { issuerId, body });
  }

  async validateClient({ issuerId, clientId }) {
    const data = await this.request('POST', `/clients/${encodeURIComponent(clientId)}/validate`, {
      issuerId,
    });
    return {
      fiscalStatus: data?.fiscal_validation?.status || null,
      fiscalMessage: data?.fiscal_validation?.message || null,
      efosValid: data?.efos?.is_valid ?? null,
      satRisky: !!data?.sat_status?.is_risky,
      satHits: data?.sat_status?.hits || [],
    };
  }

  async uploadClientCsf({ issuerId, fileBuffer, fileName, clientId }) {
    const form = new FormData();
    form.append('file', new Blob([fileBuffer], { type: 'application/pdf' }), fileName || 'csf.pdf');
    return this.request('POST', '/clients/csf', {
      issuerId,
      query: compact({ client_id: clientId }),
      form,
    });
  }

  // --- Autofactura (recibos) -----------------------------------------

  async createReceipt({
    issuerId,
    clientId,
    items,
    currency = 'MXN',
    paymentForm,
    periodicity = 'month',
    idempotencyKey,
    metadata,
  }) {
    const data = await this.request('POST', '/receipts', {
      issuerId,
      body: compact({
        client: { id: clientId },
        currency,
        items: items.map(toApiItem),
        payment_form: paymentForm,
        periodicity,
        idempotency_key: idempotencyKey,
        metadata,
        send_email: false,
      }),
    });
    return {
      id: data.id,
      url: data.url || null,
      shortUrl: data.short_url || null,
      status: data.status,
      validUntil: data.valid_until || null,
      total: data.total ?? null,
      invoices: data.invoices || [],
    };
  }

  async getReceipt({ issuerId, receiptId }) {
    return this.request('GET', `/receipts/${encodeURIComponent(receiptId)}`, { issuerId });
  }

  async cancelReceipt({ issuerId, receiptId }) {
    return this.request('POST', `/receipts/${encodeURIComponent(receiptId)}/cancel`, { issuerId });
  }

  // --- CFDI -----------------------------------------------------------

  async createIncomeInvoice({
    issuerId,
    clientId,
    items,
    paymentForm,
    paymentMethod = 'PUE',
    use = 'G03',
    currency = 'MXN',
    series,
    idempotencyKey,
    metadata,
  }) {
    try {
      const data = await this.request('POST', '/invoices/income', {
        issuerId,
        body: compact({
          client: { id: clientId },
          currency,
          use,
          items: items.map(toApiItem),
          payment_form: paymentForm,
          payment_method: paymentMethod,
          series,
          idempotency_key: idempotencyKey,
          metadata,
          send_email: false,
        }),
      });
      return { uuid: data.uuid, status: data.status, duplicate: false, raw: data };
    } catch (e) {
      if (e instanceof GigstackError && e.duplicate && e.uuid) {
        return { uuid: e.uuid, status: null, duplicate: true, raw: null };
      }
      throw e;
    }
  }

  async createEgressInvoice({
    issuerId,
    clientId,
    items,
    relatedUuids,
    relationship = '01',
    paymentForm,
    use = 'G02',
    currency = 'MXN',
    idempotencyKey,
    metadata,
  }) {
    const data = await this.request('POST', '/invoices/egress', {
      issuerId,
      body: compact({
        client: { id: clientId },
        currency,
        use,
        items: items.map(toApiItem),
        payment_form: paymentForm,
        related_documents: [{ relationship, documents: relatedUuids }],
        idempotency_key: idempotencyKey,
        metadata,
        send_email: false,
      }),
    });
    return { uuid: data.uuid, status: data.status, raw: data };
  }

  async getInvoice({ issuerId, uuid }) {
    return this.request('GET', `/invoices/${encodeURIComponent(uuid)}`, { issuerId });
  }

  // HTTP 200 solo es acuse: el SAT puede dejar la cancelación pendiente
  // de aceptación del receptor (24–72 h). Releer la factura para saber
  // el estatus final.
  async cancelInvoice({ issuerId, uuid, motive, substitutionUuid }) {
    if (motive === '01' && !substitutionUuid) throw new Error('substitution_uuid_required');
    return this.request('POST', `/invoices/${encodeURIComponent(uuid)}/cancel`, {
      issuerId,
      body: compact({ motive, substitution_uuid: substitutionUuid }),
    });
  }

  // Payload ya en forma Gigstack (retention_key, client, period_*,
  // total_operation, taxes[], platform_services). Ojo: la clave 26 exige
  // al menos un impuesto ISR o IEPS (solo IVA → 400) y Gigstack no
  // garantiza idempotencia en retenciones.
  async createRetention({ issuerId, payload }) {
    const data = await this.request('POST', '/retentions', { issuerId, body: payload });
    return {
      id: data.id,
      uuid: data.uuid,
      status: data.status,
      folio: data.folio_number ?? null,
      verificationUrl: data.verification_url || null,
    };
  }
}

module.exports = GigstackClient;
module.exports.GigstackError = GigstackError;
module.exports.DEFAULT_BASE_URL = DEFAULT_BASE_URL;
