// XOLOLO ADR-013 PR D — Stub de autofactura Gigstack para comisiones.
//
// Gigstack Connect emite el CFDI de Ingreso que el CONSULTOR Xololo debe
// expedir (reverse charge / receptor-emisor), de modo que el consultor
// no tiene que entrar al PAC: Xololo lo hace en su nombre siempre que
// esté en `modoPago='factura'` y tenga RFC + régimen capturados en el
// file del consultor (PR A).
//
// En este PR D dejamos SOLO la interfaz. La emisión real queda para
// cuando se cierre el spike Gigstack (`docs/spikes/gigstack-pac-spike.md`
// + email Sergio Romo ya enviado).
//
// Contrato prometido al llamador (PR D mark-paid):
//   triggerAutofacturaForEntries(entries[], context)
//     → Promise<{ attempted: number, succeeded: number, failed: number,
//                  results: Array<{entryId, status, cfdiUuid?, error?}> }>
//
// Mientras el spike no esté cerrado:
//   - Si GIGSTACK_API_KEY no está seteada → modo stub: marca como
//     `pending_pac_pending_spike` y NO falla el mark-paid.
//   - Si está seteada → TODO: llamar al cliente real.

const triggerAutofacturaForEntries = async (entries = [], context = {}) => {
  const relevant = (entries || []).filter(e => e?.autoInvoiceVia === 'gigstack');
  const results = relevant.map(e => ({
    entryId: e.entryId,
    status: 'pending_pac_spike',
    error: null,
    cfdiUuid: null,
  }));

  if (relevant.length === 0) {
    return { attempted: 0, succeeded: 0, failed: 0, results: [] };
  }

  if (!process.env.GIGSTACK_API_KEY) {
    // eslint-disable-next-line no-console
    console.log(
      `[gigstackAutoinvoice] ${relevant.length} entries en modo stub ` +
        `(sin GIGSTACK_API_KEY). Contexto: ${JSON.stringify(context)}`
    );
    return {
      attempted: relevant.length,
      succeeded: 0,
      failed: 0,
      results,
      stub: true,
    };
  }

  // TODO: integrar cliente Gigstack real cuando el spike cierre.
  // Por ahora, mismo comportamiento que sin key — solo cambia el log.
  // eslint-disable-next-line no-console
  console.warn(
    `[gigstackAutoinvoice] GIGSTACK_API_KEY presente pero el cliente real ` +
      `aún no está implementado. ${relevant.length} entries siguen en stub.`
  );
  return {
    attempted: relevant.length,
    succeeded: 0,
    failed: 0,
    results,
    stub: true,
  };
};

module.exports = {
  triggerAutofacturaForEntries,
};
