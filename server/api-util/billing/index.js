// XOLOLO 2026-12-16 — Entrypoint del módulo billing (PAC).
// Devuelve una instancia singleton del cliente PAC configurado.
// El consumidor (futuros endpoints de checkout + cron de retenciones)
// solo importa de aquí — nunca referencia directo a Gigstack/Facturapi.
//
// Mientras el spike no concluye, la variable PAC_PROVIDER no debe
// estar seteada en producción. En ese caso getPacClient() lanza error
// explícito para prevenir llamadas accidentales.

const PacClient = require('./pacClient');
const GigstackClient = require('./gigstackClient');

let instance = null;

const getPacClient = () => {
  if (instance) return instance;

  const provider = process.env.PAC_PROVIDER;
  if (!provider) {
    throw new Error(
      'pac_not_configured — PAC_PROVIDER no seteado. Ver docs/spikes/gigstack-pac-spike.md'
    );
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

module.exports = {
  getPacClient,
  PacClient,
  GigstackClient,
};
