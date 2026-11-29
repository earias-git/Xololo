import React from 'react';
import { useSelector } from 'react-redux';
import { Helmet } from 'react-helmet-async';

import { isScrollingDisabled } from '../../ducks/ui.duck';
import { Page, LayoutSingleColumn, NamedLink } from '../../components';
import TopbarContainer from '../TopbarContainer/TopbarContainer';
import FooterContainer from '../FooterContainer/FooterContainer';

import css from './XololearPage.module.css';

// XOLOLO 2026-11-29 — página pública /xololear. Explica qué es
// Xololear (verbo-marca para viralizar desde Xololo a RRSS + sync
// catálogo con Meta + generador de diseños). Reemplaza el CTA "Cómo
// funciona" de XololearBand que antes iba a /p/como-funciona (404).
//
// Las secciones se mantienen alineadas con lo que Dashboard →
// Xololear (section=promote) realmente ofrece. Si se agregan
// capabilities en el tool, actualizar también aquí.

// XOLOLO 2026-11-29 — íconos SVG inline de las redes sociales que
// cubre Xololear. Monocromo navy — misma pinta que el resto de la UI
// pública. Sin emojis (criterio de marca: emojis se ven informales
// para una landing B2B).
const IconInstagram = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="5" ry="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
    <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
    <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
  </svg>
);
const IconFacebook = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M14 7h2V4h-2.5A3.5 3.5 0 0 0 10 7.5V10H7v3h3v8h3v-8h2.5l.5-3H13V7.5c0-.3.2-.5.5-.5H14z" fill="currentColor" />
  </svg>
);
const IconWhatsapp = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3a9 9 0 0 0-7.7 13.6L3 21l4.5-1.2A9 9 0 1 0 12 3zm4.6 12.7c-.2.6-1.1 1.1-1.6 1.2-.4.1-.9.1-1.5 0-1.1-.2-2.6-.8-4.4-2.7-1.6-1.6-2.2-3-2.4-3.5-.2-.5-.3-1.1-.2-1.5.1-.5.6-1.4 1.2-1.6.2-.1.4-.1.5-.1h.4c.2 0 .4-.1.6.4.2.6.8 2 .9 2.1.1.1.1.3 0 .4-.1.2-.2.3-.4.5-.1.1-.3.3-.4.4-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.1 1 2.1 1.3 2.4 1.5.3.1.5.1.6 0 .2-.2.7-.8.9-1.1.2-.3.4-.3.6-.2.3.1 1.6.8 1.9.9.3.1.5.2.6.3.1.1.1.5-.1 1z" fill="currentColor" />
  </svg>
);
const IconX = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M18.2 3h2.9l-6.3 7.2L22 21h-6.3l-4.9-6.5L5 21H2.1l6.7-7.7L2 3h6.5l4.5 6zm-1 16h1.6L7 4.7H5.3L17.2 19z" fill="currentColor" />
  </svg>
);
const IconTiktok = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M17 3a5 5 0 0 0 5 5v3a8 8 0 0 1-5-1.8V15.5a6.5 6.5 0 1 1-6.5-6.5c.35 0 .7.03 1 .1v3.2a3.3 3.3 0 1 0 2.3 3.2V3z" fill="currentColor" />
  </svg>
);

const SOCIAL_NETWORKS = [
  { key: 'ig', label: 'Instagram', Icon: IconInstagram },
  { key: 'fb', label: 'Facebook', Icon: IconFacebook },
  { key: 'wa', label: 'WhatsApp Business', Icon: IconWhatsapp },
  { key: 'tiktok', label: 'TikTok', Icon: IconTiktok },
  { key: 'x', label: 'X', Icon: IconX },
];

const CAPABILITIES = [
  {
    key: 'rrss',
    title: 'Comparte tus anuncios en tus Redes Sociales en un click',
    body:
      'Elige un producto o servicio desde Mi Panel, haz clic en Xololear y publica directo a las redes donde está tu audiencia. Xololo arma el post con la imagen, el precio y el link a tu tienda sin que tengas que diseñar nada.',
  },
  {
    key: 'meta',
    title: 'Sincroniza tu catálogo con Meta (Instagram Shop + Facebook Shop)',
    body:
      'Conecta tu tienda a Meta Commerce Manager una sola vez y tus listings aparecen automáticamente como productos comprables en Instagram y Facebook. Cuando actualizas stock o precio en Xololo, Meta se actualiza solo.',
  },
  {
    key: 'carteles',
    title: 'Generador de diseños profesionales para tu tienda',
    body:
      'Xololo genera arte listo para publicar: posts cuadrados para feed de Instagram y Facebook, historias verticales 9:16, banners horizontales para WhatsApp Status y covers de Facebook. Todo con tu logo, tus colores y el precio del producto — sin pagar un diseñador, sin abrir Canva.',
  },
  {
    key: 'etiquetas',
    title: 'Etiquetas de tienda y de producto con código QR',
    body:
      'Descarga etiquetas físicas con código QR que lleva al comprador directo a tu tienda en línea o al producto específico. Perfecto para puntos de venta físicos, ferias, mercados y stickers de empaque — el cliente escanea y llega a tu catálogo listo para comprar.',
  },
];

const STEPS = [
  {
    n: 1,
    title: 'Entra a Mi Panel',
    body:
      'Inicia sesión en Xololo y abre Mi Panel desde el menú superior. Verás todas tus herramientas de Negocio en un solo lugar.',
  },
  {
    n: 2,
    title: 'Haz clic en "Xololear"',
    body:
      'Dentro de Mi Panel, abre la sección Xololear. Elige el producto, servicio o toda la tienda que quieres promover. Xololo te muestra los diseños listos y las redes disponibles.',
  },
  {
    n: 3,
    title: 'Publica donde más te convenga y convierte tu publicación en ventas',
    body:
      'Un clic y tu anuncio sale a Instagram, Facebook, WhatsApp o X — con el link que lleva al buyer directo a tu tienda en Xololo con pago protegido. Convierte cada publicación en ventas reales, no en likes vacíos.',
  },
];

const XololearPage = () => {
  const scrollingDisabled = useSelector(isScrollingDisabled);

  return (
    <Page
      title="Xololear — viraliza tu Negocio desde Xololo a tus redes"
      scrollingDisabled={scrollingDisabled}
      description="Xololear es la herramienta de Xololo para compartir tus productos en RRSS, sincronizar catálogo con Meta y generar carteles y etiquetas de tienda."
    >
      <Helmet>
        <meta
          name="description"
          content="Xololear es la herramienta de Xololo para viralizar tus anuncios en Instagram, Facebook y WhatsApp, sincronizar tu catálogo con Meta Shop y generar carteles y etiquetas."
        />
      </Helmet>
      <LayoutSingleColumn
        topbar={<TopbarContainer />}
        footer={<FooterContainer />}
        mainColumnClassName={css.main}
      >
        {/* Hero */}
        <section className={css.hero}>
          <div className={css.heroInner}>
            <span className={css.eyebrow}>Xololear™</span>
            <h1 className={css.title}>Convierte tu tienda en una máquina de viralizar.</h1>
            <p className={css.subtitle}>
              Xololear es el verbo que usamos para pasar de tener un anuncio en Xololo a tenerlo
              publicado en todas tus redes y en los Shops de Meta — sin diseñar nada, sin
              exportar nada, sin perder tu branding.
            </p>
            <div className={css.heroCtas}>
              <NamedLink
                name="DashboardPage"
                to={{ search: '?section=promote' }}
                className={css.primaryCta}
              >
                Ir a Xololear
              </NamedLink>
              <NamedLink name="SignupPage" className={css.secondaryCta}>
                Crea tu Negocio →
              </NamedLink>
            </div>
          </div>
        </section>

        {/* Qué es */}
        <section className={css.section}>
          <h2 className={css.sectionTitle}>¿Qué es Xololear?</h2>
          <p className={css.sectionLead}>
            Es el conjunto de herramientas dentro de Mi Panel que toma lo que ya tienes en
            Xololo (tus productos, servicios, logo, fotos, precios, branding) y te lo pone listo
            para publicar en redes sociales y en tus propios canales físicos. En lugar de salir
            a Canva, a un diseñador o a tus plantillas de Excel, Xololo lo arma por ti con
            consistencia visual.
          </p>
        </section>

        {/* Posicionamiento — NO sustituir, POTENCIALIZAR */}
        <section className={css.highlightBox}>
          <h3 className={css.highlightTitle}>No se trata de sustituir tus ventas en redes sociales — se trata de potencializarlas.</h3>
          <p className={css.highlightBody}>
            Tus seguidores ya te conocen y te siguen en Instagram, Facebook o WhatsApp — eso
            está bien, no lo vamos a cambiar. Lo que Xololo hace es sumar: cada publicación que
            Xololeas lleva el link a tu tienda en Xololo, donde la compra pasa por checkout
            con <strong>pago protegido real</strong>. Tu seguidor ya no te paga por transferencia
            a ciegas ni cae en "me llegó un mensaje falso tuyo": paga en Xololo, el dinero queda
            retenido hasta que recibe, y tú apareces con el sello <strong>Verified</strong> que
            respalda tu identidad. Más confianza = más conversión = más ventas reales de tus
            mismas RRSS.
          </p>
        </section>

        {/* Redes sociales cubiertas por Xololear */}
        <section className={css.section}>
          <h2 className={css.sectionTitle}>Las redes donde Xololeamos</h2>
          <p className={css.sectionLead}>
            Xololear publica directo a las plataformas donde está tu audiencia — sin pasar por
            Canva, sin tener que exportar imágenes manual.
          </p>
          <div className={css.socialRow} aria-label="Redes sociales soportadas por Xololear">
            {SOCIAL_NETWORKS.map(n => (
              <div key={n.key} className={css.socialItem}>
                <n.Icon className={css.socialIcon} />
                <span className={css.socialLabel}>{n.label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Capabilities */}
        <section className={css.section}>
          <h2 className={css.sectionTitle}>Qué puedes hacer con Xololear</h2>
          <div className={css.benefitsGrid}>
            {CAPABILITIES.map((c, i) => (
              <div key={c.key} className={css.benefit}>
                <span className={css.capNumber} aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 className={css.benefitTitle}>{c.title}</h3>
                <p className={css.benefitBody}>{c.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Cómo hacerlo */}
        <section className={css.sectionAlt}>
          <h2 className={css.sectionTitle}>Cómo Xololear en 3 pasos</h2>
          <ol className={css.criteriaList}>
            {STEPS.map(s => (
              <li key={s.n} className={css.criterion}>
                <span className={css.criterionNumber}>{s.n}</span>
                <div>
                  <h3 className={css.criterionTitle}>{s.title}</h3>
                  <p className={css.criterionBody}>{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Meta Commerce detail */}
        <section className={css.section}>
          <h2 className={css.sectionTitle}>Sincronización con Meta Commerce — cómo funciona</h2>
          <p className={css.sectionLead}>
            La integración con Meta no es manual. Esto es lo que pasa cuando conectas tu Negocio
            a Instagram Shop y Facebook Shop desde Xololear:
          </p>
          <ul className={css.guaranteeList}>
            <li>
              <strong>Un solo acceso.</strong> Autorizas tu Página de Facebook y tu cuenta de
              Instagram Business una vez — Xololo pide los permisos mínimos de Meta Commerce.
            </li>
            <li>
              <strong>Catálogo automático.</strong> Tus listings de Xololo se exportan como un
              feed compatible con Meta. Los productos aparecen en tu Shop con la foto principal,
              precio, descripción y link de compra que apunta a tu storefront en Xololo.
            </li>
            <li>
              <strong>Actualización en tiempo real.</strong> Cuando cambias stock o precio en
              Xololo, Meta recibe el update sin que tengas que tocar nada.
            </li>
            <li>
              <strong>Checkout seguro.</strong> La compra siempre pasa por el checkout de Xololo
              con pago protegido — el buyer ve el sello Verified y la confianza no se diluye.
            </li>
          </ul>
        </section>

        {/* CTA final */}
        <section className={css.ctaBlock}>
          <h2 className={css.ctaTitle}>Xololea tu primer producto hoy</h2>
          <p className={css.ctaLead}>
            Tu primer post en redes sale en menos de un minuto desde el Dashboard. Si aún no
            tienes Negocio en Xololo, empieza por ahí.
          </p>
          <div className={css.ctaButtons}>
            <NamedLink
              name="DashboardPage"
              to={{ search: '?section=promote' }}
              className={css.primaryCta}
            >
              Ir a Xololear
            </NamedLink>
            <NamedLink name="SignupPage" className={css.secondaryCta}>
              Crear Negocio
            </NamedLink>
          </div>
        </section>
      </LayoutSingleColumn>
    </Page>
  );
};

export default XololearPage;
