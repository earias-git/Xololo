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
    emoji: '🔒',
    title: 'Pago protegido real (escrow)',
    body:
      'El dinero del comprador queda retenido en custodia por Xololo hasta que confirma que recibió lo acordado. Tú ya no te preocupas por "me pagaron con una captura falsa" ni por depósitos que se reversan. El comprador tampoco se preocupa por mandarle dinero a un desconocido.',
  },
  {
    key: 'identidad',
    emoji: '🪪',
    title: 'Identidad validada de ambos lados',
    body:
      'Xololo verifica la identidad de los Negocios. Cuando vendas como particular ocasional, también quedas registrado para que el buyer sepa con quién trata — nada de perfiles anónimos de dos días de antigüedad.',
  },
  {
    key: 'envios',
    emoji: '📦',
    title: 'Envíos con seguro hasta $100,000 MXN',
    body:
      'Los envíos por paquetería contratados desde Xololo incluyen SOS Protección de Skydropx. Si se pierde o se daña, hay un reclamo real y una recuperación — no la ruleta del "te vas a arriesgar".',
  },
  {
    key: 'fiscal',
    emoji: '🧾',
    title: 'Sin complicaciones fiscales si vendes ocasional',
    body:
      'Como vendedor particular ocasional (casual_reseller) el bien que vendes no causa IVA ni retención ISR por Art. 9 fracc IV LIVA, y Xololo no te pide suscripción. Vendes lo que no usas y listo — sin facturas, sin trámites.',
  },
  {
    key: 'disputas',
    emoji: '⚖️',
    title: 'Disputas mediadas por el equipo Xololo',
    body:
      'Si algo sale mal, no te quedas peleando solo con un desconocido en Messenger. El equipo de Xololo media la disputa con reglas claras: revisamos evidencia, fotos, mensajes y decidimos. Nadie se queda sin respaldo.',
  },
  {
    key: 'descubrimiento',
    emoji: '🔎',
    title: 'Tu anuncio sí lo ve la gente que busca eso',
    body:
      'En Xololo tu artículo aparece en búsquedas filtradas por categoría, condición ("Segunda mano"), precio y ubicación. No se pierde en un feed infinito como pasa en los grupos.',
  },
];

const COMPARISON = [
  {
    where: 'Grupos de FB / WhatsApp',
    xololo: '✓ Xololo',
    rows: [
      {
        label: 'Pago protegido (escrow)',
        them: '✗ Confías en una captura o te pagan en persona',
        us: '✓ Dinero retenido hasta que confirmes recepción',
      },
      {
        label: 'Identidad del comprador',
        them: '✗ Anónimo o perfil nuevo',
        us: '✓ Cuenta validada en Xololo',
      },
      {
        label: 'Seguro de envío',
        them: '✗ Te la juegas con la paquetería',
        us: '✓ Cobertura hasta $100,000 MXN',
      },
      {
        label: 'Si hay fraude o problema',
        them: '✗ Tú solo contra el estafador',
        us: '✓ Disputa mediada por Xololo',
      },
      {
        label: 'Descubrimiento',
        them: '✗ Repost cada 3 días o nadie te ve',
        us: '✓ Filtros por categoría, precio, ubicación',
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
            {WHY_XOLOLO.map(b => (
              <div key={b.key} className={css.benefit}>
                <span className={css.benefitIcon} aria-hidden="true">
                  {b.emoji}
                </span>
                <h3 className={css.benefitTitle}>{b.title}</h3>
                <p className={css.benefitBody}>{b.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Comparativa */}
        <section className={css.sectionAlt}>
          <h2 className={css.sectionTitle}>Xololo vs apps de reventa improvisadas</h2>
          {COMPARISON.map(c => (
            <div key={c.where} className={css.compareTableWrap}>
              <table className={css.compareTable}>
                <thead>
                  <tr>
                    <th className={css.compareLabelCol}>Qué pasa cuando…</th>
                    <th className={css.compareThemCol}>{c.where}</th>
                    <th className={css.compareUsCol}>{c.xololo}</th>
                  </tr>
                </thead>
                <tbody>
                  {c.rows.map(r => (
                    <tr key={r.label}>
                      <td className={css.compareLabel}>{r.label}</td>
                      <td className={css.compareThem}>{r.them}</td>
                      <td className={css.compareUs}>{r.us}</td>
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
              <strong>Envíos con seguro hasta $100,000 MXN</strong> cuando eligen paquetería
              Xololo. Si el paquete se pierde o se daña, hay cobertura real.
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
