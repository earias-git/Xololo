import React, { useState } from 'react';
import { useSelector } from 'react-redux';

import { getTaxProfile, isTaxProfileCfdiReady } from '../../util/xololoTaxProfile';
import { isCasualReseller } from '../../util/xololoSellerMode';

import css from './TaxProfileBackfillBanner.module.css';

// XOLOLO 2026-12-16 — backfill: sellers que ya tenían `hasRfc=true`
// en su perfil fiscal cuando añadimos los 4 campos CFDI 4.0 (RFC
// literal, razón social, régimen, CP). Sin esos campos no podemos
// timbrar CFDI de Ingreso cuando compren — y el gate antifraude del
// wizard los va a bloquear al publicar. Este banner los avisa ANTES
// de que choquen con el gate.
//
// Condiciones para mostrarlo:
//   - currentUser logueado y NO casual_reseller
//   - hasRfc=true pero isTaxProfileCfdiReady(profile)=false
//   - no dismissed en la sesión actual
//
// Dismiss: sessionStorage, reaparece en nueva sesión. No permitimos
// un dismiss permanente — el gate del publish les va a pedir
// completar tarde o temprano.

const DISMISS_KEY = 'xololo:tax-backfill-dismissed';

const safeSessionGet = key => {
  try {
    return typeof window !== 'undefined' && window.sessionStorage?.getItem(key);
  } catch (_) {
    return null;
  }
};
const safeSessionSet = (key, val) => {
  try {
    if (typeof window !== 'undefined') window.sessionStorage?.setItem(key, val);
  } catch (_) {
    // noop (private mode / disabled storage)
  }
};

const TaxProfileBackfillBanner = () => {
  const currentUser = useSelector(state => state.user?.currentUser);
  const [dismissed, setDismissed] = useState(() => safeSessionGet(DISMISS_KEY) === '1');

  if (!currentUser?.id || dismissed) return null;
  if (isCasualReseller(currentUser)) return null;

  const profile = getTaxProfile(currentUser);
  // hasRfc=false → sin RFC, Xololo retiene tasa punitiva pero no
  // requiere completar CFDI. Se hablará por otro canal (encourage RFC).
  if (!profile?.hasRfc) return null;
  // Perfil ya completo → nada que hacer.
  if (isTaxProfileCfdiReady(profile)) return null;

  const onDismiss = () => {
    safeSessionSet(DISMISS_KEY, '1');
    setDismissed(true);
  };

  // Lista los campos exactos que faltan para que el seller sepa qué
  // le pedirá el formulario.
  const missing = [];
  if (!profile.rfc) missing.push('RFC');
  if (!profile.razonSocial) missing.push('Razón social');
  if (!profile.regimenFiscal) missing.push('Régimen fiscal');
  if (!profile.cpFiscal) missing.push('Código postal fiscal');

  return (
    <div className={css.root} role="region" aria-label="Completar datos fiscales">
      <div className={css.header}>
        <span className={css.icon} aria-hidden="true">
          🧾
        </span>
        <div className={css.body}>
          <h3 className={css.title}>Completa tus datos fiscales para seguir publicando</h3>
          <p className={css.subtitle}>
            A partir del 1 de enero de 2027 necesitamos los datos de tu Constancia de Situación
            Fiscal del SAT para emitir el CFDI de ingreso a tus compradores. Nos faltan:{' '}
            <strong>{missing.join(', ')}</strong>.
          </p>
          <div className={css.actions}>
            <a href="/account" className={css.ctaPrimary}>
              Completar ahora
            </a>
            <button type="button" className={css.ctaSecondary} onClick={onDismiss}>
              Recordar en la próxima sesión
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TaxProfileBackfillBanner;
