// XOLOLO 2026-12-16 — Stub Gigstack. Spike activo: ver
// docs/spikes/gigstack-pac-spike.md
//
// Este archivo es intencionalmente un stub que no habla con producción.
// Se habilita cuando:
//   1. earias completa el spike y marca los 7 tests como PASA.
//   2. Gigstack entrega SLA escrito + credenciales sandbox dedicadas.
//   3. ADR-00X-pac-gigstack.md documenta la decisión.
//
// Variables de entorno esperadas (a configurar en Render + .env local
// una vez que tengamos credenciales):
//   GIGSTACK_API_KEY         — token de producción
//   GIGSTACK_API_KEY_TEST    — token sandbox
//   GIGSTACK_BASE_URL        — endpoint base (sandbox vs prod)
//   GIGSTACK_WEBHOOK_SECRET  — HMAC para validar webhooks

const PacClient = require('./pacClient');

class GigstackClient extends PacClient {
  constructor({ apiKey, baseUrl }) {
    super();
    if (!apiKey) throw new Error('gigstack_api_key_missing');
    this.apiKey = apiKey;
    this.baseUrl = baseUrl || 'https://api.gigstack.io';
  }

  // Todos los métodos abajo siguen lanzando not_implemented hasta que
  // el spike confirme el shape de la API Gigstack. Dejar el throw
  // explícito previene que algún código ya cableado dispare llamadas
  // reales por error.

  async createOrganization(data) {
    throw new Error('gigstack_spike_pending — ver docs/spikes/gigstack-pac-spike.md');
  }

  async uploadCertificate(organizationId, csd) {
    throw new Error('gigstack_spike_pending');
  }

  async issueIngreso(sellerOrgId, invoice) {
    throw new Error('gigstack_spike_pending');
  }

  async issueRetencion(xololoOrgId, retention) {
    throw new Error('gigstack_spike_pending');
  }

  async cancelCFDI(orgId, uuid, motivo) {
    throw new Error('gigstack_spike_pending');
  }

  async getCFDIStatus(orgId, uuid) {
    throw new Error('gigstack_spike_pending');
  }

  async getAutofacturaPortalUrl(sellerOrgId, orderId) {
    throw new Error('gigstack_spike_pending');
  }
}

module.exports = GigstackClient;
