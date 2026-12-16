// XOLOLO 2026-12-16 — Interfaz abstracta PAC (Proveedor Autorizado de
// Certificación CFDI). Diseñada para hacer el switch entre Gigstack,
// Facturapi, SW Sapien, etc. sin tocar el código que la consume.
//
// Durante el spike Gigstack esta interfaz queda sin implementar; apenas
// expone los métodos canónicos que el motor de retenciones
// (src/util/withholdings.js) y el checkout eventualmente necesitarán.
//
// Decisión del PAC: ver docs/spikes/gigstack-pac-spike.md
// Pendiente #16 cierra cuando este archivo apunte a una implementación
// real (ej. gigstackClient.js) y pase los tests de integración.

/**
 * @typedef {Object} Organization
 * @property {string} id           ID interno del PAC (no es el RFC).
 * @property {string} rfc          RFC del seller.
 * @property {string} nombre       Razón social.
 * @property {string} regimen      Régimen fiscal CFDI 4.0 (ej. "612").
 * @property {string} cp           Código postal del domicilio fiscal.
 */

/**
 * @typedef {Object} Certificate
 * @property {string} status       "activo" | "expirado" | "inválido".
 * @property {string} rfc          RFC del CSD.
 * @property {string} vigenciaHasta ISO date.
 */

/**
 * @typedef {Object} IngresoCFDI
 * @property {string} uuid         UUID SAT (folio fiscal).
 * @property {string} fechaTimbrado ISO datetime.
 * @property {string} xmlUrl       URL temporal del XML timbrado.
 * @property {string} pdfUrl       URL temporal del PDF.
 * @property {number} totalSubUnits Total del CFDI en centavos.
 */

/**
 * @typedef {Object} RetencionCFDI
 * @property {string} uuid
 * @property {string} fechaTimbrado
 * @property {string} xmlUrl
 * @property {string} pdfUrl
 * @property {string} complemento  "servicios_plataformas_tecnologicas"
 * @property {string} version      "E" (crítico vs "C"/"D").
 */

/**
 * Abstract PAC client. Toda implementación concreta debe cumplir esta
 * firma para poder ser swap-eable.
 */
class PacClient {
  // -----------------------------------------------------------------
  // Organizations (sellers como emisores)
  // -----------------------------------------------------------------

  /**
   * Alta programática de un seller como organization en el PAC.
   * El CSD se sube por separado con uploadCertificate.
   * @param {Organization} data
   * @returns {Promise<{ organizationId: string }>}
   */
  async createOrganization(data) {
    throw new Error('not_implemented');
  }

  /**
   * Sube CSD (certificado + llave privada + password) para que el PAC
   * timbre a nombre del seller. Idempotente — reemplaza el CSD anterior
   * si existe y está vigente.
   * @param {string} organizationId
   * @param {{ csdCerBase64: string, csdKeyBase64: string, password: string }} csd
   * @returns {Promise<Certificate>}
   */
  async uploadCertificate(organizationId, csd) {
    throw new Error('not_implemented');
  }

  // -----------------------------------------------------------------
  // CFDI Ingreso (emite el seller al buyer)
  // -----------------------------------------------------------------

  /**
   * @param {string} sellerOrgId
   * @param {Object} invoice
   * @returns {Promise<IngresoCFDI>}
   */
  async issueIngreso(sellerOrgId, invoice) {
    throw new Error('not_implemented');
  }

  // -----------------------------------------------------------------
  // CFDI Retenciones (emite Xololo al seller) — Complemento Servicios
  // Plataformas Tecnológicas Rev E.
  // -----------------------------------------------------------------

  /**
   * @param {string} xololoOrgId
   * @param {Object} retention  payload canónico desde
   *   src/util/withholdings.js (aggregateForMonthlyCFDI output).
   * @returns {Promise<RetencionCFDI>}
   */
  async issueRetencion(xololoOrgId, retention) {
    throw new Error('not_implemented');
  }

  // -----------------------------------------------------------------
  // Cancelación + consulta
  // -----------------------------------------------------------------

  async cancelCFDI(orgId, uuid, motivo) {
    throw new Error('not_implemented');
  }

  async getCFDIStatus(orgId, uuid) {
    throw new Error('not_implemented');
  }

  // -----------------------------------------------------------------
  // Autofactura buyer-driven
  // -----------------------------------------------------------------

  /**
   * Para marketplaces, el buyer recibe un e-receipt al completar la
   * orden. Si quiere CFDI formal, usa el portal autofactura del PAC.
   * Esta función devuelve la URL (o datos para embed) del portal
   * personalizado con branding del seller.
   */
  async getAutofacturaPortalUrl(sellerOrgId, orderId) {
    throw new Error('not_implemented');
  }
}

module.exports = PacClient;
