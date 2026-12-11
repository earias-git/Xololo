// XOLOLO 2026-12-11 — Xololo CRM PR 4 — mapping topic → recurso Academy.
//
// Cuando un interesado llena /contacto, el ack email incluye un bloque
// "Mientras esperas al consultor, revisa este recurso de Xololo Academy"
// con CTA al recurso específico de su tema.
//
// La LMS Xololo Academy aún se está armando, así que los URLs apuntan a
// rutas /academia/<slug> en el sitio: cuando Academy publique el video
// real en esa URL, el link ya funciona. Mientras tanto la ruta puede
// redirigir a una landing genérica.
//
// Para cambiar un recurso puntual sin tocar código: setea el env var
// ACADEMY_VIDEO_<TOPIC_UPPER>_URL, por ejemplo
// ACADEMY_VIDEO_PUBLICAR_PRODUCTO_URL=https://youtu.be/xxx

const BASE = (
  process.env.REACT_APP_MARKETPLACE_ROOT_URL || 'https://xololo.mx'
).replace(/\/$/, '');

const envUrl = topic => {
  const key = `ACADEMY_VIDEO_${String(topic).toUpperCase()}_URL`;
  const v = (process.env[key] || '').trim();
  return v || null;
};

const resolveUrl = (topic, fallbackSlug) =>
  envUrl(topic) || `${BASE}/academia/${fallbackSlug}`;

// Mapping canónico. Cada entrada describe EL video o recurso que el buyer
// recibe por email al abrir un ticket con ese tema. Slug también sirve
// como id persistente del recurso (va al ticket.academyVideoSent.slug).
//
// Si `null`, no se envía bloque de Academy en el ack (ej. "otro" y
// "reportar_problema" que necesitan trato humano, no video).
const VIDEOS = {
  publicar_producto: {
    slug: 'publicar-producto',
    title: 'Publica tu primer producto en 5 minutos',
    description:
      'Paso a paso: fotos, precio, descripción y publicación. Lo que la mayoría de nuevos negocios resuelve en este video.',
    get videoUrl() {
      return resolveUrl('publicar_producto', 'publicar-producto');
    },
  },
  configurar_tienda: {
    slug: 'configurar-tienda',
    title: 'Configura tu tienda Xololo',
    description:
      'Perfil, logo, horarios, zonas de envío y métodos de pago. 10 minutos y listo.',
    get videoUrl() {
      return resolveUrl('configurar_tienda', 'configurar-tienda');
    },
  },
  envios: {
    slug: 'envios-y-paqueteria',
    title: 'Envíos y paquetería en Xololo',
    description:
      'Cómo funciona el cálculo automático, qué hacer si tu producto es grande, y guías para empacar bien.',
    get videoUrl() {
      return resolveUrl('envios', 'envios-y-paqueteria');
    },
  },
  pagos: {
    slug: 'cobros-y-pagos',
    title: 'Cobros, comisiones y pago protegido',
    description:
      'Qué cobra Stripe, cómo opera el pago protegido al cliente y cuándo llega tu depósito.',
    get videoUrl() {
      return resolveUrl('pagos', 'cobros-y-pagos');
    },
  },
  comprar_seguro: {
    slug: 'compra-protegida',
    title: 'Compra con confianza en Xololo',
    description:
      'Verified badge, pago protegido y qué hacer si tu pedido no llega. Guía para clientes nuevos.',
    get videoUrl() {
      return resolveUrl('comprar_seguro', 'compra-protegida');
    },
  },
  comunidad_opf: {
    slug: 'comunidad-opf',
    title: 'OPF — Sector Verde: comunidad Xololo',
    description:
      'Qué es la Organización de Productores Forestales dentro de Xololo y cómo sumarte si vendes productos del sector verde.',
    get videoUrl() {
      return resolveUrl('comunidad_opf', 'comunidad-opf');
    },
  },
  reportar_problema: null,
  otro: null,
};

const getVideoForTopic = topic => {
  const entry = VIDEOS[topic];
  if (!entry) return null;
  // Materializar getters a string plano (facilita JSON persist / email).
  return {
    slug: entry.slug,
    title: entry.title,
    description: entry.description,
    videoUrl: entry.videoUrl,
  };
};

module.exports = {
  getVideoForTopic,
  VIDEOS,
};
