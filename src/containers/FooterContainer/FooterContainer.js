import React from 'react';
import { useSelector } from 'react-redux';
import { useConfiguration } from '../../context/configurationContext';
import loadable from '@loadable/component';

import { XOLOLO_LEGAL } from '../../config/xololoLegal';

const SectionBuilder = loadable(
  () => import(/* webpackChunkName: "SectionBuilder" */ '../PageBuilder/PageBuilder'),
  {
    resolveComponent: components => components.SectionBuilder,
  }
);

// XOLOLO 2026-11-14 → 2026-12-21 — contacto oficial de Xololo. Lo
// renderizamos fuera del footer hosted (Sharetribe Console) para que
// esté en el repo y se pueda versionar + revisar en code review.
//
// Nota 2026-12-21: se quitó el número de WhatsApp placeholder y se
// agregó la razón social legal de Xololo. El WhatsApp real se reactiva
// cuando el user tenga el número oficial listo — mientras tanto el
// canal es email y los forms /contacto (ventas) y /soporte (login).
const XOLOLO_SUPPORT_EMAIL = 'soporte@xololo.mx';

// XOLOLO 2026-12-21 — el link del footer depende de la sesión:
//   · usuario logueado  → Soporte (/soporte) — ya es cliente, asume
//     que su duda es post-venta sobre su cuenta/tienda/pedidos.
//   · visitante anónimo → Ventas (/contacto) — es prospecto, lo
//     mandamos al form de Ventas / Consultoría.
// Si el visitante anónimo realmente tenía problemas de acceso, en la
// propia SupportPage hay un fallback que explica el flujo.
// XOLOLO 2026-12-21 — override del footer hosted: reducir el logo
// grande de Sharetribe Console en ~20% (target común 100% → 80%).
// Aplicamos vía <style> global porque el footer viene del PageBuilder
// con clases hasheadas; usamos selectores estructurales en lugar de
// nombres de clase. El footer hosted usa <footer> como wrapper.
const HostedFooterLogoShrink = () => (
  <style
    dangerouslySetInnerHTML={{
      __html: `
      /* Reduce ~20% el logo del footer hosted (Sharetribe PageBuilder). */
      footer img[alt*="XOLOLO" i],
      footer img[alt*="Xololo" i],
      footer a[aria-label*="logo" i] img {
        max-width: 80%;
        height: auto;
      }
    `,
    }}
  />
);

const XololoContactBand = () => {
  const isLoggedIn = useSelector(
    state => !!state?.user?.currentUser?.id?.uuid
  );
  const helpHref = isLoggedIn ? '/soporte' : '/contacto';
  const helpLabel = isLoggedIn ? 'Soporte' : 'Ventas';
  return (
    <>
      <HostedFooterLogoShrink />
      <div
        style={{
          borderTop: '1px solid rgba(255,255,255,0.08)',
          background: '#0f172a',
          color: '#e2e8f0',
          padding: '14px 24px',
          fontSize: 14,
          lineHeight: 1.4,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 18,
          justifyContent: 'center',
          textAlign: 'center',
        }}
      >
        <span style={{ fontWeight: 600 }}>¿Necesitas ayuda de Xololo?</span>
        <a
          href={`mailto:${XOLOLO_SUPPORT_EMAIL}`}
          style={{ color: '#e2e8f0', textDecoration: 'underline' }}
        >
          {XOLOLO_SUPPORT_EMAIL}
        </a>
        <a href={helpHref} style={{ color: '#e2e8f0', textDecoration: 'underline' }}>
          {helpLabel}
        </a>
        <a href="/nosotros" style={{ color: '#e2e8f0', textDecoration: 'underline' }}>
          Nosotros
        </a>
      </div>
      {/* XOLOLO 2026-12-21 — razón social legal (entidad que opera
         Xololo). Debe quedar en el footer por obligación legal y para
         que correos / usuarios puedan identificar a la persona moral
         emisora. Fuente única: src/config/xololoLegal.js. */}
      <div
        style={{
          background: '#0b1220',
          color: '#94a3b8',
          padding: '10px 24px',
          fontSize: 12,
          lineHeight: 1.5,
          textAlign: 'center',
        }}
      >
        Operado por <strong style={{ color: '#cbd5e1' }}>{XOLOLO_LEGAL.razonSocial}</strong>
        {' · '}
        {XOLOLO_LEGAL.domicilioSocial.ciudad},{' '}
        {XOLOLO_LEGAL.domicilioSocial.estado},{' '}
        {XOLOLO_LEGAL.domicilioSocial.pais}
      </div>
    </>
  );
};

const FooterComponent = () => {
  const { footer = {}, topbar } = useConfiguration();

  // If footer asset is not set, let's not render Footer at all.
  if (Object.keys(footer).length === 0) {
    return <XololoContactBand />;
  }

  // The footer asset does not specify sectionId or sectionType. However, the SectionBuilder
  // expects sectionId and sectionType in order to identify the section. We add those
  // attributes here before passing the asset to SectionBuilder.
  const footerSection = {
    ...footer,
    sectionId: 'footer',
    sectionType: 'footer',
    linkLogoToExternalSite: topbar?.logoLink,
  };

  return (
    <>
      <SectionBuilder sections={[footerSection]} />
      <XololoContactBand />
    </>
  );
};

// NOTE: if you want to add dynamic data to FooterComponent,
//       you could just connect this FooterContainer to Redux Store
//
// const mapStateToProps = state => {
//   const { currentUser } = state.user;
//   return { currentUser };
// };
// const FooterContainer = compose(connect(mapStateToProps))(FooterComponent);
// export default FooterContainer;

export default FooterComponent;
