import React from 'react';
import { useSelector } from 'react-redux';
import { Helmet } from 'react-helmet-async';

import { isScrollingDisabled } from '../../ducks/ui.duck';
import { Page, LayoutSingleColumn, NamedLink } from '../../components';
import TopbarContainer from '../TopbarContainer/TopbarContainer';
import FooterContainer from '../FooterContainer/FooterContainer';

import css from './VendeUsadoPage.module.css';

// XOLOLO 2026-11-29 — página pública /vende-usado. Explica por qué
// Xololo es una buena opción para vender lo que ya no usas — el
// argumento central es pago protegido (escrow) + plataforma seria
// vs apps tipo Marketplace de FB o grupos de WhatsApp. Reemplaza el
// CTA "Cómo funciona" de UsedGoodsBand que antes iba a
// /p/como-vender-segunda-mano (404).

const WHY_XOLOLO = [
  {
    key: 'escrow',
    title: 'Pago protegido real (escrow)',
    body:
      'El dinero del comprador queda retenido en custodia por Xololo hasta que confirma que recibió lo acordado. Tú ya no te preocupas por "me pagaron con una captura falsa" ni por depósitos que se reversan. El comprador tampoco se preocupa por mandarle dinero a un desconocido.',
  },
  {
    key: 'identidad',
    title: 'Identidad validada de ambos lados',
    body:
      'Xololo verifica la identidad de los Negocios. Cuando vendas como particular ocasional, también quedas registrado para que el buyer sepa con quién trata — nada de perfiles anónimos de dos días de antigüedad.',
  },
  {
    key: 'comision',
    // XOLOLO 2026-11-29 — LOCKED: comisiones Segunda Mano SM escalonado
    // por PRECIO DEL ARTÍCULO (NO por volumen acumulado). Confirmado
    // 2026-11-29 por earias con dos correcciones:
    //   - Ventas menores a $50,000: 6%
    //   - Ventas de $50,000 a $100,000: 4%
    //   - Ventas superiores a $100,000: 2%
    // El esquema BAJA con el valor del artículo — premia vender
    // productos caros en Xololo. "Desde 2%" es el argumento gancho
    // (ventas chicas pagan 6%, el tramo más alto).
    //
    // LEGAL: NO mencionar nombres de marketplaces competidores
    // (Mercado Libre, Amazon, eBay, etc.) en comparativas directas —
    // riesgo de disputa por publicidad comparativa. Usar frases
    // genéricas: "otras plataformas", "marketplaces conocidos".
    //
    // NO tocar estos números sin confirmar con backend
    // (server/api-util/casualCommission + memoria comisiones-segunda-mano).
    title: 'Comisiones mucho más bajas que otros Marketplaces',
    body:
      'Esquema escalonado por precio del artículo: 6% en ventas menores a $50,000 MXN, 4% entre $50,000 y $100,000, y solo 2% en ventas superiores a $100,000. En otras plataformas populares, al sumar comisión + cargos por publicación, destacados y cobro, lo que acabas pagando llega hasta el 38% del precio de venta. Con Xololo te quedas con una parte MUCHO mayor de cada venta.',
  },
  {
    key: 'fiscal',
    title: 'Sin complicaciones fiscales si vendes ocasional',
    body:
      'Como vendedor particular ocasional (casual_reseller) el bien que vendes no causa IVA ni retención ISR por Art. 9 fracc IV LIVA, y Xololo no te pide suscripción. Vendes lo que no usas y listo — sin facturas, sin trámites.',
  },
  {
    key: 'disputas',
    title: 'Disputas mediadas por el equipo Xololo',
    body:
      'Si algo sale mal, no te quedas peleando solo con un desconocido en Messenger. El equipo de Xololo media la disputa con reglas claras: revisamos evidencia, fotos, mensajes y decidimos. Nadie se queda sin respaldo.',
  },
  {
    key: 'descubrimiento',
    title: 'Tu anuncio sí lo ve la gente que busca eso',
    body:
      'En Xololo tu artículo aparece en búsquedas filtradas por categoría, condición ("Segunda mano"), precio y ubicación. No se pierde en un feed infinito como pasa en los grupos.',
  },
];

const COMPARISON = [
  {
    rows: [
      {
        label: 'Comisión por venta',
        groups: '0% — pero sin protección de ningún tipo',
        marketplaces: 'Comisión + cargos por publicación, destacados y cobro — en la práctica puede llegar hasta 38% del precio final.',
        xololo: 'Desde 2% + IVA. Escalonada por precio del artículo: 6% en ventas <$50K, 4% entre $50K–$100K, 2% en ventas >$100K.',
      },
      {
        label: 'Pago protegido (escrow)',
        groups: 'Confías en una captura o te pagan en persona',
        marketplaces: 'Sí, pero con sus reglas y tiempos',
        xololo: 'Dinero retenido hasta que confirmes recepción',
      },
      {
        label: 'Identidad del comprador',
        groups: 'Anónimo o perfil nuevo',
        marketplaces: 'Cuenta validada',
        xololo: 'Cuenta validada y rating público',
      },
      {
        label: 'Si hay fraude o problema',
        groups: 'Tú solo contra el estafador',
        marketplaces: 'Formulario + espera + decisión opaca',
        xololo: 'Equipo humano Xololo media con reglas claras',
      },
      {
        label: 'Suscripción como vendedor particular',
        groups: 'No aplica',
        marketplaces: 'Comisión alta sin alternativa',
        xololo: 'Gratis para ocasional — sin cuota mensual',
      },
      {
        label: 'Descubrimiento',
        groups: 'Repost cada 3 días o nadie te ve',
        marketplaces: 'Compites con miles de vendedores idénticos',
        xololo: 'Filtros por categoría, precio, ubicación, comunidad',
      },
    ],
  },
];

const STEPS = [
  {
    n: 1,
    title: 'Crea tu cuenta como vendedor particular',
    body:
      'No pagas suscripción. Elige "vendedor ocasional" al registrarte — es gratis y no te amarra a nada.',
  },
  {
    n: 2,
    title: 'Publica tu anuncio en minutos',
    body:
      'Sube fotos, describe el estado ("Como nuevo", "Buen estado", etc.), pon precio y método de envío. Xololo te sugiere categoría y precio referenciando artículos similares.',
  },
  {
    n: 3,
    title: 'Cobra cuando el buyer confirme',
    body:
      'Cuando alguien te compra, Xololo retiene el pago. Envías con la paquetería que elegiste, el buyer confirma recepción y el dinero se libera a tu cuenta bancaria. Sin dramas.',
  },
];

const VendeUsadoPage = () => {
  const scrollingDisabled = useSelector(isScrollingDisabled);

  return (
    <Page
      title="Vende lo que no usas — con pago protegido en Xololo"
      scrollingDisabled={scrollingDisabled}
      description="Por qué Xololo es la mejor opción para vender lo que ya no usas: pago protegido en custodia, identidad validada, envíos con seguro y disputas mediadas."
    >
      <Helmet>
        <meta
          name="description"
          content="Vende lo que ya no usas con la seguridad de Xololo: pago protegido en custodia (escrow), identidad validada, envíos asegurados y disputas mediadas por el equipo."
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
            <span className={css.eyebrow}>Segunda mano · Particulares</span>
            <h1 className={css.title}>Vende lo que no usas — con pago protegido real.</h1>
            <p className={css.subtitle}>
              En Xololo el dinero queda en custodia hasta que el comprador confirma que recibió
              lo acordado. No más capturas falsas, no más "te deposito y me desaparece", no más
              disputar en Messenger con un perfil anónimo.
            </p>
            <div className={css.heroCtas}>
              <NamedLink
                name="SignupPage"
                to={{ search: '?sellerMode=casual_reseller' }}
                className={css.primaryCta}
              >
                Publicar lo que no uso
              </NamedLink>
              <NamedLink name="SearchPage" className={css.secondaryCta}>
                Ver qué se vende →
              </NamedLink>
            </div>
          </div>
        </section>

        {/* Por qué Xololo */}
        <section className={css.section}>
          <h2 className={css.sectionTitle}>Por qué Xololo (y no un grupo de Facebook)</h2>
          <p className={css.sectionLead}>
            Vender tus cosas usadas en grupos de Facebook, WhatsApp o apps genéricas te deja
            expuesto a fraudes, a envíos que se pierden sin cobertura y a tener que pelear solo
            contra un desconocido. Xololo pone una plataforma real detrás de cada venta.
          </p>
          <div className={css.benefitsGrid}>
            {WHY_XOLOLO.map((b, i) => (
              <div key={b.key} className={css.benefit}>
                <span className={css.capNumber} aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 className={css.benefitTitle}>{b.title}</h3>
                <p className={css.benefitBody}>{b.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Comparativa */}
        <section className={css.sectionAlt}>
          <h2 className={css.sectionTitle}>Xololo vs. las demás opciones</h2>
          <p className={css.sectionLead}>
            Lo que vas a ganar o perder según dónde vendas lo que ya no usas.
          </p>
          {COMPARISON.map((c, i) => (
            <div key={i} className={css.compareTableWrap}>
              <table className={css.compareTable}>
                <thead>
                  <tr>
                    <th className={css.compareLabelCol}>Qué pasa cuando…</th>
                    <th className={css.compareThemCol}>Grupos FB / WhatsApp</th>
                    <th className={css.compareThemCol}>Otros Marketplaces</th>
                    <th className={css.compareUsCol}>Xololo</th>
                  </tr>
                </thead>
                <tbody>
                  {c.rows.map(r => (
                    <tr key={r.label}>
                      <td className={css.compareLabel}>{r.label}</td>
                      <td className={css.compareThem}>{r.groups}</td>
                      <td className={css.compareThem}>{r.marketplaces}</td>
                      <td className={css.compareUs}>{r.xololo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>

        {/* Cómo empezar */}
        <section className={css.section}>
          <h2 className={css.sectionTitle}>Cómo empezar — 3 pasos</h2>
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

        {/* Garantías al buyer */}
        <section className={css.section}>
          <h2 className={css.sectionTitle}>¿Y si eres el comprador?</h2>
          <ul className={css.guaranteeList}>
            <li>
              <strong>Tu dinero no se mueve hasta que recibes.</strong> Pagas con tarjeta en
              Xololo, y el dinero queda en custodia. Si no te llega lo que acordaste, abres
              disputa y recuperas.
            </li>
            <li>
              <strong>Compras a alguien identificado.</strong> No un perfil anónimo con foto de
              paisaje. Verificamos cuenta antes de permitir publicar.
            </li>
            <li>
              <strong>Disputa mediada por el equipo Xololo.</strong> Si algo no sale como
              acordaste, revisamos evidencia (fotos, mensajes, tracking) y decidimos con
              criterio humano — no te deja un bot.
            </li>
            <li>
              <strong>Ratings públicos del vendedor</strong> — ves cuántas ventas lleva, cuántas
              reseñas, su historial antes de comprar.
            </li>
          </ul>
        </section>

        {/* CTA final */}
        <section className={css.ctaBlock}>
          <h2 className={css.ctaTitle}>Publica tu primer artículo hoy</h2>
          <p className={css.ctaLead}>
            Es gratis, no hay suscripción para vendedores ocasionales, y el pago protegido te
            cuida desde la primera venta.
          </p>
          <div className={css.ctaButtons}>
            <NamedLink
              name="SignupPage"
              to={{ search: '?sellerMode=casual_reseller' }}
              className={css.primaryCta}
            >
              Empezar a vender
            </NamedLink>
            <NamedLink name="PlanesPage" className={css.secondaryCta}>
              Ver planes de Negocio
            </NamedLink>
          </div>
        </section>
      </LayoutSingleColumn>
    </Page>
  );
};

export default VendeUsadoPage;
