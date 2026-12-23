// XOLOLO 2026-12-23 — Interfaz abstracta PAC (Proveedor Autorizado de
// Certificación CFDI). El código de Xololo consume SOLO esta interfaz
// (vía billing/index.js#getPacClient) para poder cambiar de PAC sin
// tocar checkout, jobs ni webhooks.
//
// Modelo (Gigstack Connect, 2026-12-23):
//   - Cada Negocio con RFC es un "emisor" (issuer) hijo de la cuenta
//     maestra de Xololo. Los métodos que operan sobre un emisor reciben
//     `issuerId`; omitirlo = cuenta maestra (Xololo como emisor).
//   - El CSD/manifiesto del Negocio NUNCA pasa por nuestros servidores:
//     el Negocio lo sube en un link de alta alojado por el PAC.
//   - Autofactura del Cliente = "recibo": el Cliente captura sus datos
//     fiscales en el portal del PAC y se timbra con el RFC del Negocio.
//
// Todos los montos que cruzan esta interfaz van en PESOS (no centavos),
// que es lo que el PAC timbra. La conversión desde sub-unidades se hace
// en el llamador.

class PacClient {
  // --- Emisores (Negocios con RFC) ---------------------------------
  /** @returns {Promise<{ id: string, onboardingUrl: string|null, satReady: boolean }>} */
  async createIssuer(data) {
    throw new Error('not_implemented');
  }

  /** @returns {Promise<{ id: string, taxId: string|null, satReady: boolean, csdExpiresAt: number|null }>} */
  async getIssuer(issuerId) {
    throw new Error('not_implemented');
  }

  /** Link de alta (CSD + manifiesto) alojado por el PAC. @returns {Promise<string>} */
  async getIssuerOnboardingUrl(issuerId) {
    throw new Error('not_implemented');
  }

  // --- Clientes (receptores) ----------------------------------------
  async upsertClient({ issuerId, client, matchOn }) {
    throw new Error('not_implemented');
  }

  async validateClient({ issuerId, clientId }) {
    throw new Error('not_implemented');
  }

  /** Lee una Constancia de Situación Fiscal (PDF) y crea/actualiza el cliente. */
  async uploadClientCsf({ issuerId, fileBuffer, fileName, clientId }) {
    throw new Error('not_implemented');
  }

  // --- Autofactura (recibos) ----------------------------------------
  async createReceipt(params) {
    throw new Error('not_implemented');
  }

  async getReceipt({ issuerId, receiptId }) {
    throw new Error('not_implemented');
  }

  async cancelReceipt({ issuerId, receiptId }) {
    throw new Error('not_implemented');
  }

  // --- CFDI ----------------------------------------------------------
  async createIncomeInvoice(params) {
    throw new Error('not_implemented');
  }

  async createEgressInvoice(params) {
    throw new Error('not_implemented');
  }

  async getInvoice({ issuerId, uuid }) {
    throw new Error('not_implemented');
  }

  async cancelInvoice({ issuerId, uuid, motive, substitutionUuid }) {
    throw new Error('not_implemented');
  }

  /** CFDI de Retenciones e Información de Pagos (clave 26 = plataformas tecnológicas). */
  async createRetention({ issuerId, payload }) {
    throw new Error('not_implemented');
  }
}

module.exports = PacClient;
