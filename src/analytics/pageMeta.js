// XOLOLO 2026-12-01 — clasifica una ruta canónica a un tipo semántico
// y extrae campos útiles (seller slug, listing id, categoría de search,
// slug de comunidad, etc.) para enriquecer el page_view de GA4 vía
// GTM dataLayer.
//
// Registrar en GA4 → Admin → Definiciones personalizadas → Dimensiones
// personalizadas estos event parameters como dimensiones de evento:
//   - page_type        (landing, storefront, listing, search, checkout,
//                       dashboard, auth, community, info_page, etc.)
//   - seller_slug      (solo en storefront: "dvida", "bygastelum", ...)
//   - listing_id       (solo en listing / checkout / order)
//   - community_slug   (solo en comunidad/region/programa)
//   - search_type      (solo en search: listingType o "all")
//   - info_slug        (planes, verified, xololear, vende-usado, etc.)

const PAGE_TYPES = {
  LANDING: 'landing',
  SEARCH: 'search',
  SEARCH_IA: 'search_ia',
  LISTING: 'listing',
  LISTING_VARIANT: 'listing_variant',
  MAKE_OFFER: 'make_offer',
  REQUEST_QUOTE: 'request_quote',
  CHECKOUT: 'checkout',
  EDIT_LISTING: 'edit_listing',
  STOREFRONT: 'storefront',
  PROFILE: 'profile',
  COMMUNITY: 'community',
  REGION: 'region',
  PROGRAM: 'program',
  INFO: 'info_page',
  DASHBOARD: 'dashboard',
  OPS: 'ops',
  ADMIN: 'admin',
  ACCOUNT: 'account',
  AUTH: 'auth',
  CART: 'cart',
  INBOX: 'inbox',
  ORDER: 'order',
  SALE: 'sale',
  CMS: 'cms',
  OTHER: 'other',
};

// Rutas estáticas conocidas que explican qué es Xololo (contenido).
// Las separamos del resto porque son el tráfico más importante para
// medir SEO y campañas.
const INFO_SLUGS = new Set([
  'verified',
  'tiendas-verified',
  'nosotros',
  'planes',
  'xololear',
  'vende-usado',
  'cotizar-envio',
]);

// Normaliza la ruta eliminando query params y hash para clasificarla.
const stripQueryAndHash = path => {
  if (typeof path !== 'string') return '/';
  const q = path.indexOf('?');
  const h = path.indexOf('#');
  let end = path.length;
  if (q >= 0) end = Math.min(end, q);
  if (h >= 0) end = Math.min(end, h);
  return path.slice(0, end) || '/';
};

/**
 * Clasifica un canonicalPath y devuelve metadata para GA4.
 * @param {string} canonicalPath - ej. "/l/mi-producto/abc123"
 * @returns {Object} { page_type, seller_slug?, listing_id?, ... }
 */
export const classifyPage = canonicalPath => {
  const path = stripQueryAndHash(canonicalPath);

  // Landing home
  if (path === '/') return { page_type: PAGE_TYPES.LANDING };

  const segments = path.split('/').filter(Boolean);
  const [a, b, c, d] = segments;

  // Autenticación
  if (['login', 'signup', 'confirm', 'recover-password', 'verify-email', 'email-verification'].includes(a)) {
    return { page_type: PAGE_TYPES.AUTH, auth_step: a };
  }

  // Páginas informativas estáticas
  if (INFO_SLUGS.has(a) && !b) {
    return { page_type: PAGE_TYPES.INFO, info_slug: a };
  }
  if (a === 'buscar-ia') return { page_type: PAGE_TYPES.SEARCH_IA };

  // Comunidades
  if (a === 'comunidad' && b) return { page_type: PAGE_TYPES.COMMUNITY, community_slug: b };
  if (a === 'region' && b) return { page_type: PAGE_TYPES.REGION, community_slug: b };
  if (a === 'programa' && b) return { page_type: PAGE_TYPES.PROGRAM, community_slug: b };

  // CMS (/p/:pageId)
  if (a === 'p' && b) return { page_type: PAGE_TYPES.CMS, info_slug: b };

  // Storefront del seller: /u/:slug
  if (a === 'u' && b) return { page_type: PAGE_TYPES.STOREFRONT, seller_slug: b };

  // Perfil público (ProfilePage): /user/:id
  if (a === 'user' && b) return { page_type: PAGE_TYPES.PROFILE, profile_id: b };

  // Search
  if (a === 's') {
    return b
      ? { page_type: PAGE_TYPES.SEARCH, search_type: b }
      : { page_type: PAGE_TYPES.SEARCH, search_type: 'all' };
  }

  // Listings — múltiples sub-rutas
  if (a === 'l') {
    // /l/new → crear listing
    if (b === 'new') return { page_type: PAGE_TYPES.EDIT_LISTING, edit_step: 'new' };
    // /l/:slug/:id → listing detail
    if (b && c && !d) return { page_type: PAGE_TYPES.LISTING, listing_id: c, seller_slug: b };
    // /l/:slug/:id/make-offer
    if (d === 'make-offer') return { page_type: PAGE_TYPES.MAKE_OFFER, listing_id: c, seller_slug: b };
    // /l/:slug/:id/request-quote
    if (d === 'request-quote') return { page_type: PAGE_TYPES.REQUEST_QUOTE, listing_id: c, seller_slug: b };
    // /l/:slug/:id/checkout
    if (d === 'checkout') return { page_type: PAGE_TYPES.CHECKOUT, listing_id: c, seller_slug: b };
    // /l/:slug/:id/:variant → variant selector
    if (b && c && d) return { page_type: PAGE_TYPES.LISTING_VARIANT, listing_id: c, seller_slug: b, variant: d };
    // /l/:id → legacy
    if (b && !c) return { page_type: PAGE_TYPES.LISTING, listing_id: b };
    return { page_type: PAGE_TYPES.EDIT_LISTING, edit_step: segments.slice(3).join('/') || 'edit' };
  }

  // Cart
  if (a === 'cart') return { page_type: PAGE_TYPES.CART };

  // Checkout multi (sin listing)
  if (a === 'checkout') return { page_type: PAGE_TYPES.CHECKOUT };

  // Inbox
  if (a === 'inbox') return { page_type: PAGE_TYPES.INBOX, inbox_tab: b || 'default' };

  // Orden
  if (a === 'order') return { page_type: PAGE_TYPES.ORDER, order_id: b };
  if (a === 'sale') return { page_type: PAGE_TYPES.SALE, order_id: b };

  // Dashboard del seller (Mi Panel)
  if (a === 'dashboard') return { page_type: PAGE_TYPES.DASHBOARD, dashboard_section: b || 'home' };

  // Account settings
  if (a === 'account') return { page_type: PAGE_TYPES.ACCOUNT, account_section: b || 'profile' };

  // OPS console
  if (a === 'ops') return { page_type: PAGE_TYPES.OPS, ops_section: b || 'home' };

  // Admin console
  if (a === 'admin') return { page_type: PAGE_TYPES.ADMIN, admin_section: b || 'home' };

  return { page_type: PAGE_TYPES.OTHER };
};

export const PAGE_TYPE_VALUES = PAGE_TYPES;
