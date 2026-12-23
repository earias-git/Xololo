// XOLOLO 2026-12-16 → 2026-12-23 — Entrypoint del módulo billing (PAC).
// Devuelve una instancia singleton del cliente PAC configurado. El
// consumidor (checkout, jobs, webhooks) solo importa de aquí — nunca
// referencia directo a Gigstack.
//
// Variables de entorno:
//   PAC_PROVIDER=gigstack        — sin esto getPacClient() lanza error,
//                                  para que nada timbre por accidente.
//   GIGSTACK_API_KEY             — llave de la cuenta maestra (Connect).
//                                  La llave define test vs live.
//   GIGSTACK_BASE_URL            — opcional; default https://api.gigstack.io/v2
//   GIGSTACK_WEBHOOK_SECRET      — whsec_… para verificar webhooks.

const PacClient = require('./pacClient');
const GigstackClient = require('./gigstackClient');

let instance = null;

const getPacClient = () => {
  if (instance) return instance;

  const provider = process.env.PAC_PROVIDER;
  if (!provider) {
    throw new Error('pac_not_configured — PAC_PROVIDER no seteado.');
  }

  if (provider === 'gigstack') {
    instance = new GigstackClient({
      apiKey: process.env.GIGSTACK_API_KEY,
      baseUrl: process.env.GIGSTACK_BASE_URL,
    });
    return instance;
  }

  throw new Error(`pac_provider_unknown: ${provider}`);
};

const isPacConfigured = () =>
  process.env.PAC_PROVIDER === 'gigstack' && !!process.env.GIGSTACK_API_KEY;

module.exports = {
  getPacClient,
  isPacConfigured,
  PacClient,
  GigstackClient,
  GigstackError: GigstackClient.GigstackError,
};
