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

const CAPABILITIES = [
  {
    key: 'rrss',
    emoji: '📣',
    title: 'Comparte tus anuncios en RRSS en un click',
    body:
      'Elige un producto o servicio, abre Xololear y comparte directo a Instagram, Facebook, WhatsApp Business o X. Xololo arma el post con la imagen, el precio y el link a tu tienda sin que tengas que diseñar nada.',
  },
  {
    key: 'meta',
    emoji: '🛍️',
    title: 'Sincroniza tu catálogo con Meta (Instagram Shop + Facebook Shop)',
    body:
      'Conecta tu tienda a Meta Commerce Manager una sola vez y tus listings aparecen automáticamente como productos comprables en Instagram y Facebook. Cuando actualizas stock o precio en Xololo, Meta se actualiza solo.',
  },
  {
    key: 'carteles',
    emoji: '🎨',
    title: 'Diseños listos para carteles, flyers e historias',
    body:
      'Xololo genera arte profesional por producto o para toda tu tienda: carteles cuadrados para feed, historias 9:16, banners horizontales para WhatsApp Status y covers para Facebook. Todo con tu logo, colores y branding de Negocio.',
  },
  {
    key: 'etiquetas',
    emoji: '🏷️',
    title: 'Etiquetas de tienda y producto con QR',
    body:
      'Genera etiquetas físicas con QR que lleva al comprador directo a tu tienda o al producto específico. Ideal para puntos de venta físicos, ferias, mercados y stickers de empaque.',
  },
];

const STEPS = [
  {
    n: 1,
    title: 'Entra a tu Dashboard',
    body: 'Inicia sesión en Xololo y abre el panel "Xololear" dentro de tu Dashboard de Negocio.',
  },
  {
    n: 2,
    title: 'Elige qué quieres viralizar',
    body:
      'Un producto, un servicio o toda tu tienda. Xololo te muestra las piezas de arte y los canales disponibles para ese tipo de contenido.',
  },
  {
    n: 3,
    title: 'Publica o descarga',
    body:
      'Publica directo a la red (Instagram, Facebook, WhatsApp, X) o descarga el arte para imprimir. Xololo registra cada publicación para que luego veas stats de qué está funcionando.',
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
            Es el conjunto de herramientas dentro de tu Dashboard que toma lo que ya tienes en
            Xololo (tus productos, servicios, logo, fotos, precios, branding) y te lo pone listo
            para publicar en redes sociales y en tus propios canales físicos. En lugar de salir
            a Canva, a un diseñador o a tus plantillas de Excel, Xololo lo arma por ti con
            consistencia visual.
          </p>
        </section>

        {/* Capabilities */}
        <section className={css.section}>
          <h2 className={css.sectionTitle}>Qué puedes hacer con Xololear</h2>
          <div className={css.benefitsGrid}>
            {CAPABILITIES.map(c => (
              <div key={c.key} className={css.benefit}>
                <span className={css.benefitIcon} aria-hidden="true">
                  {c.emoji}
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
