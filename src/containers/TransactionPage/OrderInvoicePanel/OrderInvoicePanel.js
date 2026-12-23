import React, { useEffect, useState } from 'react';

import { apiBaseUrl } from '../../../util/api';

import css from './OrderInvoicePanel.module.css';

// XOLOLO 2026-12-23 — Factura del pedido para el Cliente (PR 3).
// El CFDI lo emite el Negocio con su RFC: el Cliente captura sus datos
// fiscales en el portal de autofactura de Gigstack. Si el pedido aún no
// tiene recibo, se pide al servidor (que también lo crea al pagar).
// Si la facturación no está configurada en este ambiente, no se muestra.

const TRANSITION_PAID = 'transition/confirm-payment';

const formatDate = value =>
  value
    ? new Date(value).toLocaleDateString('es-MX', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;

const OrderInvoicePanel = ({ transaction }) => {
  const txId = transaction?.id?.uuid;
  const paid = (transaction?.attributes?.transitions || []).some(
    t => t.transition === TRANSITION_PAID
  );
  const fromMetadata = transaction?.attributes?.metadata?.xololoCfdi || null;
  const [cfdi, setCfdi] = useState(fromMetadata);
  const [state, setState] = useState(fromMetadata ? 'ready' : 'loading');

  useEffect(() => {
    if (!paid || !txId || fromMetadata) return;
    let cancelled = false;
    fetch(`${apiBaseUrl()}/api/order-invoice/${txId}`, { method: 'POST', credentials: 'include' })
      .then(async res => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && data.cfdi) {
          setCfdi(data.cfdi);
          setState('ready');
        } else {
          setState(data.error === 'pac_not_configured' ? 'hidden' : 'error');
        }
      })
      .catch(() => !cancelled && setState('error'));
    return () => {
      cancelled = true;
    };
  }, [paid, txId, fromMetadata]);

  if (!paid || state === 'hidden' || state === 'loading') return null;

  const status = cfdi?.status;
  if (status === 'canceled' || status === 'not_paid') return null;

  let body;
  if (state === 'error') {
    body = (
      <p className={css.text}>
        No pudimos preparar tu factura en este momento. Vuelve a cargar la página en unos minutos.
      </p>
    );
  } else if (status === 'receipt_open' && cfdi.receiptUrl) {
    body = (
      <>
        <p className={css.text}>
          El Negocio emite tu factura con su RFC. Captura tus datos fiscales (RFC, razón social,
          régimen y código postal) en la página segura de facturación.
        </p>
        <a className={css.button} href={cfdi.receiptUrl} target="_blank" rel="noopener noreferrer">
          Solicitar factura ↗
        </a>
        {cfdi.validUntil ? (
          <p className={css.hint}>Puedes pedirla hasta el {formatDate(cfdi.validUntil)}.</p>
        ) : null}
      </>
    );
  } else if (status === 'stamped') {
    body = (
      <>
        <p className={css.ok}>Tu factura ya fue emitida.</p>
        {cfdi.receiptUrl ? (
          <a className={css.link} href={cfdi.receiptUrl} target="_blank" rel="noopener noreferrer">
            Ver o descargar tu factura ↗
          </a>
        ) : null}
        {cfdi.creditNoteIssued || cfdi.creditNote?.status === 'issued' ? (
          <p className={css.hint}>
            Por la devolución de este pedido, el Negocio emitió una nota de crédito que anula el
            importe de tu factura.
          </p>
        ) : null}
      </>
    );
  } else if (status === 'seller_not_ready') {
    body = (
      <p className={css.text}>
        Este Negocio todavía no emite factura electrónica desde Xololo. Si la necesitas, escríbele
        por mensajes.
      </p>
    );
  } else if (status === 'not_applicable') {
    body = <p className={css.text}>Este vendedor particular no emite factura.</p>;
  } else if (status === 'out_of_period') {
    body = (
      <p className={css.text}>
        Este pedido es de un mes anterior y ya no se puede facturar desde aquí. Pídesela
        directamente al Negocio por mensajes.
      </p>
    );
  } else {
    return null;
  }

  return (
    <section className={css.root} aria-labelledby="order-invoice-heading">
      <h3 id="order-invoice-heading" className={css.title}>
        Factura
      </h3>
      {body}
    </section>
  );
};

export default OrderInvoicePanel;
