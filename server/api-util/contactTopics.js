// XOLOLO 2026-12-11 — Xololo CRM PR 5 helpers compartidos sobre topics.
//
// SELLER_PROSPECT_TOPICS son los topics donde tiene sentido ofrecer una
// videollamada pre-venta con un consultor (Calendly). Son los temas
// donde el interesado está evaluando VENDER en Xololo. Los demás
// topics (buyer, soporte) no generan CTA Calendly.
//
// El cliente tiene su propia copia en src/containers/ContactPage/
// ContactPage.js (progressive disclosure del checkbox). Si cambia
// esta lista, actualizar también allá.

const SELLER_PROSPECT_TOPICS = [
  'presentacion_xololo',
  'publicar_producto',
  'configurar_tienda',
  'onboarding',
  'comunidad_opf',
];

const isSellerProspectTopic = topic =>
  SELLER_PROSPECT_TOPICS.includes(String(topic || '').trim());

module.exports = {
  SELLER_PROSPECT_TOPICS,
  isSellerProspectTopic,
};
