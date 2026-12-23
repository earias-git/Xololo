import React, { useEffect, useRef, useState } from 'react';

import { apiBaseUrl } from '../../../util/api';
import { REGIMEN_FISCAL_OPTIONS } from '../../../config/satCfdiCatalogs';

import { H4 } from '../../../components';

import css from './BillingSetupPanel.module.css';

// XOLOLO 2026-12-23 — Facturación electrónica del Negocio (PR 2).
// Paso 1: la Constancia de Situación Fiscal (la lee el PAC y valida RFC +
// listas del SAT). Paso 2: los sellos digitales (CSD) y el manifiesto, que
// el Negocio sube en la página segura del PAC — Xololo nunca recibe la
// llave privada ni la contraseña.
// Solo se muestra a Negocios con tienda y cuando el PAC está configurado.

const ERROR_COPY = {
  csf_required: 'Primero sube tu Constancia de Situación Fiscal.',
  efos_blocked: 'Tu RFC está en revisión por nuestro equipo. Te escribiremos pronto.',
  fiscal_invalid: 'El SAT no reconoce los datos de tu Constancia. Sube una Constancia reciente.',
  connect_unavailable:
    'La conexión de sellos todavía no está disponible. Te avisaremos cuando puedas completarla.',
  pdf_required: 'Sube el PDF de tu Constancia descargado del SAT, no una foto ni captura.',
  csf_unreadable:
    'No pudimos leer tu Constancia. Descarga una nueva en sat.gob.mx e intenta otra vez.',
  pac_error: 'El servicio de facturación no respondió. Intenta de nuevo en unos minutos.',
  pac_not_configured: 'La facturación electrónica no está disponible en este momento.',
};
const errorText = code => ERROR_COPY[code] || 'Algo salió mal. Intenta de nuevo.';

const FIELD_LABELS = {
  rfc: 'RFC',
  razonSocial: 'razón social',
  regimenFiscal: 'régimen fiscal',
  cpFiscal: 'código postal',
};

const normText = s =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

const findMismatches = (csf, taxProfile) => {
  if (!csf) return [];
  return Object.keys(FIELD_LABELS).filter(f => {
    const fromCsf =
      f === 'regimenFiscal' || f === 'cpFiscal' ? String(csf[f] || '') : normText(csf[f]);
    const declared =
      f === 'regimenFiscal' || f === 'cpFiscal'
        ? String(taxProfile?.[f] || '')
        : normText(taxProfile?.[f]);
    return fromCsf && fromCsf !== declared;
  });
};

const regimenLabel = code => REGIMEN_FISCAL_OPTIONS[code]?.label || code || '—';

const formatDate = ms =>
  ms
    ? new Date(ms).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
    : null;

const DAY_MS = 24 * 60 * 60 * 1000;

const request = async (path, options = {}) => {
  const res = await fetch(`${apiBaseUrl()}${path}`, { credentials: 'include', ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || 'request_failed');
    err.code = data?.error || 'request_failed';
    throw err;
  }
  return data;
};

const BillingSetupPanel = ({ taxProfile, onApplyCsf, applyInProgress }) => {
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [onboardingUrl, setOnboardingUrl] = useState(null);
  const fileRef = useRef(null);

  const load = async (refresh = false) => {
    try {
      const data = await request(`/api/seller-billing${refresh ? '?refresh=1' : ''}`);
      setState({ loading: false, ...data });
    } catch (e) {
      setState({ loading: false, configured: false });
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (state.loading || !state.configured || !state.eligible) return null;

  const billing = state.billing || {};
  const { csf, validation, efosBlocked, issuer } = billing;
  const csfValid = !!csf && !efosBlocked && validation?.fiscalStatus !== 'not_valid';
  const mismatches = findMismatches(csf, taxProfile);

  const run = async (key, fn) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e.code || 'request_failed');
    } finally {
      setBusy(null);
    }
  };

  const uploadCsf = file =>
    run('upload', async () => {
      if (file.type !== 'application/pdf') {
        const err = new Error('pdf_required');
        err.code = 'pdf_required';
        throw err;
      }
      const form = new FormData();
      form.append('file', file);
      const personType = state.legalPersonType || 'fisica';
      const data = await request(
        `/api/upload-legal-doc?slot=constanciaFiscal&personType=${encodeURIComponent(personType)}`,
        { method: 'POST', body: form }
      );
      if (data.fiscal && !data.fiscal.ok) {
        const err = new Error(data.fiscal.error);
        err.code = data.fiscal.error;
        throw err;
      }
      if (data.fiscal?.billing) setState(s => ({ ...s, billing: data.fiscal.billing }));
      else await load();
    });

  const revalidate = () =>
    run('revalidate', async () => {
      const data = await request('/api/seller-billing/revalidate', { method: 'POST' });
      setState(s => ({ ...s, billing: data.billing }));
    });

  const connect = () =>
    run('connect', async () => {
      const data = await request('/api/seller-billing/connect', { method: 'POST' });
      setState(s => ({ ...s, billing: data.billing }));
      setOnboardingUrl(data.onboardingUrl || null);
    });

  const refreshStatus = () => run('refresh', () => load(true));

  const csdSoon =
    issuer?.csdExpiresAt && issuer.csdExpiresAt - Date.now() < 30 * DAY_MS
      ? formatDate(issuer.csdExpiresAt)
      : null;

  return (
    <section className={css.root} aria-labelledby="billing-setup-heading">
      <H4 as="h2" id="billing-setup-heading" className={css.heading}>
        Facturación electrónica
      </H4>
      <p className={css.description}>
        Conecta tu negocio para que tus clientes puedan pedir factura con tu RFC. Son dos pasos y
        los haces una sola vez.
      </p>

      {error ? (
        <p className={css.error} role="alert">
          {errorText(error)}
        </p>
      ) : null}

      <div className={css.step}>
        <h3 className={css.stepTitle}>1. Tu Constancia de Situación Fiscal</h3>
        {csf ? (
          <>
            <dl className={css.facts}>
              <dt>RFC</dt>
              <dd>{csf.rfc}</dd>
              <dt>Razón social</dt>
              <dd>{csf.razonSocial}</dd>
              <dt>Régimen</dt>
              <dd>{regimenLabel(csf.regimenFiscal)}</dd>
              <dt>Código postal</dt>
              <dd>{csf.cpFiscal}</dd>
            </dl>
            {efosBlocked ? (
              <p className={css.alert}>
                Tu RFC aparece en una lista de riesgo del SAT (69-B). Nuestro equipo revisará tu
                caso y te escribirá; mientras tanto no puedes emitir facturas desde Xololo.
              </p>
            ) : validation?.fiscalStatus === 'valid' ? (
              <p className={css.ok}>Datos válidos ante el SAT.</p>
            ) : validation?.fiscalStatus === 'not_valid' ? (
              <p className={css.alert}>
                El SAT no reconoce estos datos. Descarga una Constancia reciente y súbela otra vez.
              </p>
            ) : null}
            {mismatches.length ? (
              <div className={css.notice}>
                <p>
                  Tu perfil fiscal no coincide con tu Constancia en:{' '}
                  {mismatches.map(f => FIELD_LABELS[f]).join(', ')}. Para facturar se usan los datos
                  de la Constancia.
                </p>
                <button
                  type="button"
                  className={css.secondaryButton}
                  onClick={() => onApplyCsf(csf)}
                  disabled={applyInProgress}
                >
                  {applyInProgress ? 'Guardando…' : 'Usar los datos de mi Constancia'}
                </button>
              </div>
            ) : null}
            <div className={css.actions}>
              <button
                type="button"
                className={css.linkButton}
                onClick={() => fileRef.current?.click()}
                disabled={!!busy}
              >
                {busy === 'upload' ? 'Leyendo tu Constancia…' : 'Subir otra Constancia'}
              </button>
              <button
                type="button"
                className={css.linkButton}
                onClick={revalidate}
                disabled={!!busy}
              >
                {busy === 'revalidate' ? 'Validando…' : 'Volver a validar'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className={css.text}>
              Sube el PDF de tu Constancia de Situación Fiscal (descárgala en sat.gob.mx). La leemos
              para llenar tus datos fiscales y validarlos ante el SAT.
            </p>
            <button
              type="button"
              className={css.primaryButton}
              onClick={() => fileRef.current?.click()}
              disabled={!!busy}
            >
              {busy === 'upload' ? 'Leyendo tu Constancia…' : 'Subir Constancia (PDF)'}
            </button>
          </>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf"
          className={css.hiddenInput}
          aria-label="Constancia de Situación Fiscal en PDF"
          onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) uploadCsf(file);
          }}
        />
      </div>

      <div className={csfValid ? css.step : `${css.step} ${css.stepDisabled}`}>
        <h3 className={css.stepTitle}>2. Tus sellos digitales (CSD)</h3>
        {issuer?.satReady ? (
          <>
            <p className={css.ok}>
              Facturación activa. Tus clientes ya pueden pedir factura con tu RFC.
            </p>
            {issuer.csdExpiresAt ? (
              <p className={csdSoon ? css.alert : css.text}>
                Tus sellos vencen el {formatDate(issuer.csdExpiresAt)}.
                {csdSoon ? ' Renuévalos en el SAT y vuelve a conectarlos antes de esa fecha.' : ''}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className={css.text}>
              Sube tu Certificado de Sello Digital (archivos .cer y .key y su contraseña) y firma el
              manifiesto con tu e.firma en la página segura de Gigstack, nuestro proveedor de
              facturación. Xololo nunca ve tu llave privada ni tu contraseña.
            </p>
            {issuer?.connected ? (
              <p className={css.text}>
                Tu alta está en proceso. Si ya terminaste, revisa el estado. Abrir un enlace nuevo
                borra la contraseña que hayas capturado a medias.
              </p>
            ) : null}
            <div className={css.actions}>
              <button
                type="button"
                className={css.primaryButton}
                onClick={connect}
                disabled={!csfValid || !!busy}
              >
                {busy === 'connect'
                  ? 'Preparando…'
                  : issuer?.connected
                  ? 'Abrir de nuevo el alta de sellos'
                  : 'Conectar mis sellos (CSD)'}
              </button>
              {issuer?.connected ? (
                <button
                  type="button"
                  className={css.linkButton}
                  onClick={refreshStatus}
                  disabled={!!busy}
                >
                  {busy === 'refresh' ? 'Revisando…' : 'Ya terminé, revisar estado'}
                </button>
              ) : null}
            </div>
            {onboardingUrl ? (
              <p className={css.text}>
                <a href={onboardingUrl} target="_blank" rel="noopener noreferrer">
                  Abrir el alta de sellos en Gigstack ↗
                </a>{' '}
                El enlace vence en 30 días.
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
};

export default BillingSetupPanel;
