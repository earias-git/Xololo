/**
 * This file contains server side endpoints that can be used to perform backend
 * tasks that can not be handled in the browser.
 *
 * The endpoints should not clash with the application routes. Therefore, the
 * endpoints are prefixed in the main server where this file is used.
 */

const express = require('express');
const bodyParser = require('body-parser');

// XOLOLO 2026-10-27: rate limiting por tipo de endpoint. Ver
// server/api-util/rateLimits.js para la configuración de cada bucket.
const limits = require('./api-util/rateLimits');
const { deserialize } = require('./api-util/sdk');

const initiateLoginAs = require('./api/initiate-login-as');
const loginAs = require('./api/login-as');
const transactionLineItems = require('./api/transaction-line-items');
const initiatePrivileged = require('./api/initiate-privileged');
const transitionPrivileged = require('./api/transition-privileged');
const deleteAccount = require('./api/delete-account');
const sellerBySlug = require('./api/seller-by-slug');
const featuredStores = require('./api/featured-stores');
const uploadStoreImage = require('./api/upload-store-image');
const shippingQuote = require('./api/shipping-quote');
const listingShippingFit = require('./api/listing-shipping-fit');
const opsShippingLosses = require('./api/ops-shipping-losses');
const opsSystemHealth = require('./api/ops-system-health');
const publicShippingQuote = require('./api/public-shipping-quote');
const publicShippingCreatePayment = require('./api/public-shipping-create-payment');
const publicShippingStatus = require('./api/public-shipping-status');
const xololoShippingQuote = require('./api/xololo-shipping-quote');
const verifyDeliveryCode = require('./api/verify-delivery-code');
const txFlow = require('./api/tx-flow');
const freight = require('./api/freight');
const geoIp = require('./api/geo-ip');
const sellerPromoListings = require('./api/seller-promo-listings');
const manageListings = require('./api/manage-listings');
const inboxTransactions = require('./api/inbox-transactions');
const metaFeed = require('./api/meta-feed');
const metaFeedInfo = require('./api/meta-feed-info');
const generateShippingGuide = require('./api/generate-shipping-guide');
const uploadSosPhoto = require('./api/upload-sos-photo');
const uploadLegalDoc = require('./api/upload-legal-doc');
const sellerLegalDocs = require('./api/seller-legal-docs');
const sellerBilling = require('./api/seller-billing');
// XOLOLO 2026-12-07 — Feature "Enviar Presupuesto" PR 1 backbone.
const quotes = require('./api/quotes');
// XOLOLO 2026-12-10 — Xololo CRM PR 1: endpoint público /api/contact/submit.
const contact = require('./api/contact');
// XOLOLO 2026-12-10 — Xololo CRM PR 2: endpoints admin del inbox /ops/contact
// y del CRUD de consultores.
const adminContact = require('./api/admin-contact');
const adminLegalDocs = require('./api/admin-legal-docs');
const adminTaxReviews = require('./api/admin-tax-reviews');
const adminCheck = require('./api/admin-check');
const meHeartbeat = require('./api/me-heartbeat');
const opsUsersRoster = require('./api/ops-users-roster');
const opsUsersProfile = require('./api/ops-users-profile');
const opsUsersLive = require('./api/ops-users-live');
const opsUsersNotes = require('./api/ops-users-notes');
const opsUsersExport = require('./api/ops-users-export');
const opsUsersActions = require('./api/ops-users-actions');
const opsUsersBulk = require('./api/ops-users-bulk');
const opsAuditLog = require('./api/ops-audit-log');
const opsSendNotification = require('./api/ops-send-notification');
const landingListings = require('./api/landing-listings');
// XOLOLO 2026-11-18 — ADR-006 PR-2: endpoints públicos de comunidades.
const communities = require('./api/communities');
// XOLOLO 2026-11-18 — ADR-006 PR-3: join/leave de comunidades.
const communitiesMembership = require('./api/communities-membership');
// XOLOLO 2026-11-18 — ADR-006 PR-4: admin de comunidades (OPS).
const communitiesAdmin = require('./api/communities-admin');
const team = require('./api/team');
const teamAs = require('./api/team-as');
const teamAsUploadImage = require('./api/team-as-upload-image');
const teamSeats = require('./api/team-seats');
const {
  requirePermission,
  requireAnyWorkspace,
  requireSellerContext,
} = require('./api-util/teamAuth');
const adminPayoutQueue = require('./api/admin-payout-queue');
const adminLegalModeration = require('./api/admin-legal-moderation');
const adminBackfillVerified = require('./api/admin-backfill-verified');
const adminAuth = require('./api/admin-auth');
const adminOperators = require('./api/admin-operators');
const createSubscriptionCheckout = require('./api/create-subscription-checkout');
const subscribeWithSavedCard = require('./api/subscribe-with-saved-card');
const upgradeToEnterprise = require('./api/upgrade-to-enterprise');
const upgradePreview = require('./api/upgrade-preview');
const sellerSubscription = require('./api/seller-subscription');
const sellerPayoutGate = require('./api/seller-payout-gate');
const sellerPendingPayouts = require('./api/seller-pending-payouts');
const geoip = require('./api/geoip');
const sellerTaxAiClassify = require('./api/seller-tax-ai-classify');
const sellerListingLegalityCheck = require('./api/seller-listing-legality-check');
const sellerEventAttendees = require('./api/seller-event-attendees');
const sellerEventTicketSend = require('./api/seller-event-ticket-send');
const eventCheckIn = require('./api/event-check-in');
const sellerHasListings = require('./api/seller-has-listings');
const stripeBillingWebhook = require('./api/webhooks/stripe-billing');
const skydropxWebhook = require('./api/webhooks/skydropx');
const gigstackWebhook = require('./api/webhooks/gigstack');
const orderSurvey = require('./api/order-survey');
const orderInvoice = require('./api/order-invoice');
const adminOrderInvoice = require('./api/admin-order-invoice');
const postalCode = require('./api/postal-code');
const sellerAnalytics = require('./api/seller-analytics');
const sellerAnalyticsExport = require('./api/seller-analytics-export');
const sellerCatalogInsights = require('./api/seller-catalog-insights');
const sellerMonthlyReportPreview = require('./api/seller-monthly-report-preview');
const adminMetrics = require('./api/admin-metrics');
const adminOverview = require('./api/admin-overview');
const publicStoreStats = require('./api/public-store-stats');
const buyerDashboard = require('./api/buyer-dashboard');
const trackEvent = require('./api/track-event');
const aiAnalyzeListing = require('./api/ai-analyze-listing');
const aiSuggestListingText = require('./api/ai-suggest-listing-text');
const smartSearch = require('./api/smart-search');
const searchHandler = require('./api/search');
const adminAiMetrics = require('./api/admin-ai-metrics');

const createUserWithIdp = require('./api/auth/createUserWithIdp');

const { authenticateFacebook, authenticateFacebookCallback } = require('./api/auth/facebook');
const { authenticateGoogle, authenticateGoogleCallback } = require('./api/auth/google');

const router = express.Router();

// ================ API router middleware: ================ //

// Parse Transit body first to a string
router.use(
  bodyParser.text({
    type: 'application/transit+json',
  })
);

// Deserialize Transit body string to JS data
router.use((req, res, next) => {
  if (req.get('Content-Type') === 'application/transit+json' && typeof req.body === 'string') {
    try {
      req.body = deserialize(req.body);
    } catch (e) {
      console.error('Failed to parse request body as Transit:');
      console.error(e);
      res.status(400).send('Invalid Transit in request body.');
      return;
    }
  }
  next();
});

// ================ API router endpoints: ================ //

router.get('/initiate-login-as', initiateLoginAs);
router.get('/login-as', loginAs);
router.post('/transaction-line-items', transactionLineItems);
router.post('/initiate-privileged', limits.payment, initiatePrivileged);
router.post('/transition-privileged', limits.payment, transitionPrivileged);
router.post('/delete-account', deleteAccount);

// XOLOLO: resolver slug de tienda a datos del seller. Usa Integration API.
router.get('/seller-by-slug', sellerBySlug);

// XOLOLO: tiendas destacadas para la sección FeaturedStores del landing.
router.get('/featured-stores', featuredStores);

// XOLOLO: subir logo/banner de la tienda del seller a Cloudflare R2.
// multer maneja el multipart/form-data dentro del handler, así que aquí
// no montamos body-parser transit.
router.post('/upload-store-image', uploadStoreImage);

// XOLOLO: cotización de envío por paquetería via Skydropx.
// Recibe listingId + destination (CP + área) y devuelve rates disponibles.
// Requiere que el listing tenga shippingPricingMode:'carrier' + peso/dim,
// y que el seller haya configurado originPostalCode en /account/store.
// body-parser JSON explícito porque el cliente manda application/json.
router.post('/shipping-quote', limits.shippingQuote, bodyParser.json(), shippingQuote);
// XOLOLO Junta 2026-10-26 §13: evaluación de aptitud para paquetería.
router.post('/listing-shipping-fit', bodyParser.json(), listingShippingFit);
// XOLOLO feature #28: cotizador PÚBLICO (sin login) de guías de paquetería.
router.post('/public-shipping-quote', limits.shippingQuote, bodyParser.json(), publicShippingQuote);
// XOLOLO feature #28 · F2b: Stripe Payment Intent de la compra pública.
router.post('/public-shipping-create-payment', bodyParser.json(), publicShippingCreatePayment);
// XOLOLO feature #28 · F2c: polling de estado post-pago para obtener
// shipmentId + labelUrl cuando la guía Skydropx ya está lista.
router.get('/public-shipping-status', publicShippingStatus);

// XOLOLO Envíos v2 — Sub-commit C: loop de cotización del método "flete".
// submit lo llama el SELLER para cotizar; authorize lo llama el BUYER
// para aceptar. Ambos actualizan metadata.xololoShippingQuote y disparan
// notificación a la contraparte.
router.post('/xololo-shipping-quote/submit', bodyParser.json(), xololoShippingQuote.submit);
router.post('/xololo-shipping-quote/authorize', bodyParser.json(), xololoShippingQuote.authorize);

// XOLOLO: verificar código de 6 dígitos que el buyer muestra al seller
// (o chofer) al momento físico de la entrega. Aplica a pickup,
// localDelivery y freight. Solo el provider puede llamarlo. 3 intentos
// fallidos bloquean el código y disparan alerta a Xololo.
router.post('/verify-delivery-code', bodyParser.json(), verifyDeliveryCode);

// XOLOLO: sub-flags de flujo (readyAt / dispatchedAt). No transicionan
// la tx en Sharetribe; sólo escriben metadata para pintar el timeline
// "Preparando → Listo → En camino → Entregado" en la UI. Ver tx-flow.js.
router.post('/tx/mark-ready', bodyParser.json(), txFlow.markReady);
router.post('/tx/mark-dispatched', bodyParser.json(), txFlow.markDispatched);

// XOLOLO Envíos v2 · freight: cotización del envío por el seller y
// creación del PaymentIntent secundario para que el buyer autorice el
// pago. El evento payment_intent.succeeded lo procesa el webhook de
// Stripe billing (/api/webhooks/stripe-billing). Ver server/api/freight.js.
router.post('/freight/quote', bodyParser.json(), freight.quote);
router.post('/freight/create-payment-intent', bodyParser.json(), freight.createPaymentIntent);

// XOLOLO: geo-IP hint para pre-filtrar/advertir opciones de shipping
// según el estado detectado del buyer. NO es filtro duro (el gate
// real vive en el checkout con CP). Fallback graceful si ipapi falla.
router.get('/geo-ip', geoIp);

// XOLOLO Promote: lista de listings del seller para el Dashboard >
// Promote. Devuelve id, título, imagen, precio, viewCount por listing.
router.get('/seller-promo-listings', requireSellerContext('promote'), sellerPromoListings);

// XOLOLO · E9 fase 2: lista de anuncios del admin ("Tus anuncios")
// — usado por ManageListingsPage cuando opera un colaborador con
// listings.edit. En modo propio no se consume (SDK normal basta).
router.post(
  '/manage-listings',
  bodyParser.json(),
  requireSellerContext('listings.edit'),
  manageListings
);

// XOLOLO · E9 fase 3: inbox del admin para colaboradores con orders.view.
router.post(
  '/inbox-transactions',
  bodyParser.json(),
  requireSellerContext('orders.view'),
  inboxTransactions
);

// XOLOLO Promote · Feed CSV público para Meta Commerce Manager +
// endpoint autenticado que devuelve la URL del feed al seller.
// `:sellerId.csv` conserva el sufijo .csv dentro del parámetro;
// `meta-feed.js` lo despoja antes de validar el UUID.
router.get('/meta-feed/:sellerId.csv', metaFeed);
router.get('/meta-feed-info', metaFeedInfo);

// XOLOLO: generar la guía Skydropx para una transacción "paid". Solo
// el provider (seller) puede llamarlo, y sólo si:
//   - modo carrier + rate seleccionado por el buyer
//   - las 5 fotos SOS están cargadas
//   - todavía no se ha generado (evita duplicados)
// Ver docs/LOGISTICS_V1.md §5 + Fase D.5.
router.post('/generate-shipping-guide', bodyParser.json(), generateShippingGuide);

// XOLOLO: subir una de las 5 fotos SOS de una orden (multipart/form-data).
// El seller sube por slot antes de poder generar la guía. Persiste la
// URL en tx.metadata.xololoShippingSosPhotos vía trustedSdk.
router.post('/upload-sos-photo', uploadSosPhoto);

// XOLOLO Track B: documentos legales del seller (docs/SUBSCRIPTIONS_V1.md §2).
// Upload multipart por slot (identificación, comprobante domicilio, etc).
router.post('/upload-legal-doc', uploadLegalDoc);
// GET status propio (personType + docs con su status) / POST fija personType.
router.get('/seller-legal-docs', sellerLegalDocs);
router.post('/seller-legal-docs', bodyParser.json(), sellerLegalDocs);

// XOLOLO: facturación electrónica del Negocio (PAC Gigstack). La
// Constancia se procesa al subirla en /upload-legal-doc.
router.get('/seller-billing', sellerBilling.getStatus);
router.post('/seller-billing/revalidate', sellerBilling.revalidate);
router.post('/seller-billing/connect', sellerBilling.connect);

// XOLOLO 2026-12-07 — Enviar Presupuesto (quotes).
router.post('/quotes/create', bodyParser.json(), quotes.create);
router.get('/quotes/mine', quotes.mine);
router.get('/quotes/public/:token', quotes.publicByToken);
router.post('/quotes/accept/:token', bodyParser.json(), quotes.accept);
router.post('/quotes/revoke', bodyParser.json(), quotes.revoke);
router.post('/quotes/send-email', bodyParser.json(), quotes.sendEmail);
router.post('/quotes/update', bodyParser.json(), quotes.update);

// XOLOLO 2026-12-10 — Xololo CRM PR 1: submit público de /contacto.
router.post('/contact/submit', bodyParser.json(), contact.submit);

// Admin: cola de revisión + aprobar/rechazar un documento.
// XOLOLO 2026-10-27: todo /admin/* comparte rate-limit ops. Login y
// bootstrap tienen el bucket auth adicional (más estricto).
router.use('/admin', limits.ops);

router.get('/admin/legal-docs', adminLegalDocs.list);
router.post('/admin/legal-docs/review', bodyParser.json(), adminLegalDocs.review);

// XOLOLO Gate antifraude fiscal (task #39): cola de clasificaciones
// fiscales declaradas por sellers que esperan revisión humana en /ops.
// XOLOLO: diagnóstico self-service — devuelve el email del user logueado
// y si pasa el gate admin. No requiere ser admin. Útil para debug cuando
// alguien recibe not_admin sin entender por qué.
router.get('/admin-check', adminCheck);
// XOLOLO OPS Users 360 · Fase A: heartbeat del user para la columna
// "última actividad". El propio endpoint maneja la auth con el SDK del
// marketplace y hace el bump async (fire-and-forget).
router.post('/me/heartbeat', limits.generic, meHeartbeat);
// XOLOLO 2026-11-18 — landing hydration server-side. Reemplaza las
// 3 queries sdk.listings.query que el frontend hacía directo a
// Sharetribe. Server pagina, filtra siblings, devuelve el shape
// ya listo para pintar. Cache 60s in-memory + 30s cliente/CDN.
router.get('/landing-listings', limits.generic, landingListings.get);

// XOLOLO 2026-11-18 — ADR-006 PR-2: endpoints públicos de comunidades.
router.get('/communities', limits.generic, communities.list);
router.get('/communities/:slug', limits.generic, communities.show);
router.get('/communities/:slug/listings', limits.generic, communities.listingsForCommunity);

// XOLOLO 2026-11-18 — ADR-006 PR-3: membership (autenticado).
router.post(
  '/communities/:slug/join',
  limits.community,
  bodyParser.json(),
  communitiesMembership.join
);
router.post(
  '/communities/:slug/leave',
  limits.community,
  bodyParser.json(),
  communitiesMembership.leave
);
router.get('/me/communities', limits.generic, communitiesMembership.myCommunities);
// XOLOLO 2026-11-18 — opt-out por listing (nochebuena vs escritorio).
router.patch(
  '/me/listings/:id/communities',
  limits.community,
  bodyParser.json(),
  communitiesMembership.setListingCommunities
);

// XOLOLO 2026-11-18 — ADR-006 PR-4: admin de comunidades.
// Gated por adminAuth.requireOperator (MFA). Un operador puede
// publicar/despublicar sin redeploy (overlay in-memory).
router.get(
  '/admin/communities',
  limits.ops,
  adminAuth.requireOperator(),
  communitiesAdmin.list
);
router.post(
  '/admin/communities/:id/publish',
  limits.ops,
  adminAuth.requireOperator(),
  communitiesAdmin.publish
);
router.post(
  '/admin/communities/:id/unpublish',
  limits.ops,
  adminAuth.requireOperator(),
  communitiesAdmin.unpublish
);
router.post(
  '/admin/communities/:id/recount-sellers',
  limits.ops,
  adminAuth.requireOperator(),
  communitiesAdmin.recountSellers
);
// XOLOLO 2026-11-18 — PR-5: mirror repair on-demand.
router.post(
  '/admin/communities/mirror-repair',
  limits.ops,
  adminAuth.requireOperator(),
  bodyParser.json(),
  communitiesAdmin.mirrorRepair
);
// XOLOLO OPS Users 360 · Fase A: roster + perfil 360 de users. Gated por
// requireOperator (MFA requerida — info sensible: email, verified, legal).
// XOLOLO 2026-12-15 — PR 16d fix: roster es super_admin/admin only.
// consultor_xololo NO debe ver la lista completa de sellers; solo
// accede al drawer vía deep link ?user=XXX cuando el seller está en
// su cartera.
router.get(
  '/admin/ops/users-roster',
  limits.ops,
  adminAuth.requireOperator({ roles: ['super_admin', 'admin'] }),
  opsUsersRoster
);
router.get(
  '/admin/ops/users/:userId/profile',
  limits.ops,
  // XOLOLO 2026-12-15 — PR 16d: consultor_xololo puede ver profile si
  // el seller está en su cartera. super_admin/admin pasan sin gate.
  adminAuth.requireOperatorOrConsultantForSeller(),
  opsUsersProfile
);
// Fase B: banner "online ahora", notas CRM, export CSV.
router.get(
  '/admin/ops/users/live',
  limits.ops,
  adminAuth.requireOperator(),
  opsUsersLive
);
router.post(
  '/admin/ops/users/:userId/notes',
  limits.ops,
  adminAuth.requireOperator(),
  bodyParser.json(),
  opsUsersNotes.create
);
// XOLOLO 2026-11-18 — módulo Notificaciones OPS:
// - POST send-notification: envía un email ad-hoc vía Resend.
// - GET notification-templates: plantillas config como código.
// - GET send-notification/log: últimos 100 envíos (in-memory).
router.post(
  '/admin/ops/send-notification',
  limits.ops,
  adminAuth.requireOperator(),
  bodyParser.json(),
  opsSendNotification.send
);
router.get(
  '/admin/ops/notification-templates',
  limits.ops,
  adminAuth.requireOperator(),
  opsSendNotification.listTemplates
);
router.get(
  '/admin/ops/send-notification/log',
  limits.ops,
  adminAuth.requireOperator(),
  opsSendNotification.listLog
);
// Autocomplete de users + listings del user — módulo Notificaciones.
router.get(
  '/admin/ops/notification-users-search',
  limits.ops,
  adminAuth.requireOperator(),
  opsSendNotification.searchUsers
);
router.get(
  '/admin/ops/notification-user/:userId/listings',
  limits.ops,
  adminAuth.requireOperator(),
  opsSendNotification.listUserListings
);
// XOLOLO 2026-11-18 — Mejora B: envío a grupos.
router.get(
  '/admin/ops/notification-groups',
  limits.ops,
  adminAuth.requireOperator(),
  opsSendNotification.listGroups
);
router.get(
  '/admin/ops/notification-groups/:groupId/preview',
  limits.ops,
  adminAuth.requireOperator(),
  opsSendNotification.previewGroup
);
router.post(
  '/admin/ops/send-notification/group',
  limits.ops,
  adminAuth.requireOperator(),
  bodyParser.json(),
  opsSendNotification.sendGroup
);
router.delete(
  '/admin/ops/users/:userId/notes/:noteId',
  limits.ops,
  adminAuth.requireOperator(),
  opsUsersNotes.remove
);
router.get(
  '/admin/ops/users-roster.csv',
  limits.ops,
  adminAuth.requireOperator(),
  opsUsersExport
);
// Fase C: acciones destructivas + impersonate + bulk + audit log global.
router.post(
  '/admin/ops/users/:userId/impersonate',
  limits.ops,
  adminAuth.requireOperator(),
  bodyParser.json(),
  opsUsersActions.impersonate
);
router.post(
  '/admin/ops/users/:userId/suspend',
  limits.ops,
  adminAuth.requireOperator(),
  bodyParser.json(),
  opsUsersActions.suspend
);
router.post(
  '/admin/ops/users/:userId/unsuspend',
  limits.ops,
  adminAuth.requireOperator(),
  bodyParser.json(),
  opsUsersActions.unsuspend
);
router.post(
  '/admin/ops/users/:userId/resync-badge',
  limits.ops,
  adminAuth.requireOperator(),
  bodyParser.json(),
  opsUsersActions.resyncBadge
);
// XOLOLO 2026-11-27 — endpoint OPS para aprobar/rechazar docs legales
// desde el drawer /ops/users. Gate: requireOperator (MFA). Reusa la
// misma lógica del endpoint /admin/legal-docs/review pero sin el gate
// adminGate (dos sistemas de auth paralelos: admin by email allowlist
// vs operator by MFA).
router.post(
  '/admin/ops/users/:userId/legal-docs/review',
  limits.ops,
  adminAuth.requireOperator(),
  bodyParser.json(),
  adminLegalDocs.reviewFromOps
);
router.post(
  '/admin/ops/users/bulk-note',
  limits.ops,
  adminAuth.requireOperator(),
  bodyParser.json(),
  opsUsersBulk.bulkNote
);
router.get(
  '/admin/ops/audit-log',
  limits.ops,
  adminAuth.requireOperator(),
  opsAuditLog
);

// XOLOLO Tier Empresarial · E2 — gestión del equipo del seller.
// Rate limit bucket genérico; cada acción está protegida por
// requirePermission('team') excepto accept-invite + switch-workspace
// que leen currentUser directamente.
router.post(
  '/team/invite',
  limits.generic,
  bodyParser.json(),
  requirePermission('team'),
  team.invite
);
router.post('/team/accept-invite', limits.generic, bodyParser.json(), team.accept);
// XOLOLO: aceptar sin token del email (user ya ve el invite en su panel).
router.post(
  '/team/accept-pending-invite',
  limits.generic,
  bodyParser.json(),
  team.acceptPending
);
router.get('/team/my-pending-invites', limits.generic, team.listMyPendingInvites);
router.get(
  '/team/collaborators',
  limits.generic,
  requireAnyWorkspace,
  team.listCollaborators
);
router.post(
  '/team/update-permissions',
  limits.generic,
  bodyParser.json(),
  requirePermission('team'),
  team.updatePerms
);
router.post(
  '/team/pause',
  limits.generic,
  bodyParser.json(),
  requirePermission('team'),
  team.pause
);
router.post(
  '/team/resume',
  limits.generic,
  bodyParser.json(),
  requirePermission('team'),
  team.resume
);
router.post(
  '/team/remove',
  limits.generic,
  bodyParser.json(),
  requirePermission('team'),
  team.remove
);
router.get(
  '/team/actions',
  limits.generic,
  requirePermission('team'),
  team.listActions
);
router.post('/team/switch-workspace', limits.generic, bodyParser.json(), team.switchWs);
router.get('/team/meta', limits.generic, team.meta);

// XOLOLO Tier Empresarial · E5 — wrappers "actuar como".
// Cada acción ejecuta vía Integration SDK bajo la identidad del admin.
router.post(
  '/team/as/listing/create',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.create'),
  teamAs.createListing
);
router.post(
  '/team/as/listing/update',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.edit'),
  teamAs.updateListing
);
router.post(
  '/team/as/listing/close',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.delete'),
  teamAs.closeListing
);
router.post(
  '/team/as/listing/open',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.edit'),
  teamAs.openListing
);
// XOLOLO · E9 fase 2: endpoints adicionales del wizard EditListingPage.
router.post(
  '/team/as/listing/show',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.edit'),
  teamAs.showListing
);
router.post(
  '/team/as/listing/create-draft',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.create'),
  teamAs.createDraft
);
router.post(
  '/team/as/listing/publish-draft',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.create'),
  teamAs.publishDraft
);
router.post(
  '/team/as/listing/discard-draft',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.delete'),
  teamAs.discardDraft
);
router.post(
  '/team/as/listing/update-stock',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.edit'),
  teamAs.updateStock
);
router.post(
  '/team/as/availability/query',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.edit'),
  teamAs.queryAvailabilityExceptions
);
router.post(
  '/team/as/availability/create',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.edit'),
  teamAs.createAvailabilityException
);
router.post(
  '/team/as/availability/delete',
  limits.generic,
  bodyParser.json(),
  requirePermission('listings.edit'),
  teamAs.deleteAvailabilityException
);
// XOLOLO · E9 fase 3: subir imagen del listing bajo identidad del admin.
// SIN bodyParser.json porque multer procesa el multipart dentro del handler.
// targetSellerId viene via ?query o header x-xololo-acting-as.
router.post(
  '/team/as/listing/upload-image',
  limits.generic,
  requirePermission('listings.create'),
  teamAsUploadImage
);
router.post(
  '/team/as/tx/show',
  limits.generic,
  bodyParser.json(),
  requirePermission('orders.view'),
  teamAs.showTx
);
router.post(
  '/team/as/tx/messages',
  limits.generic,
  bodyParser.json(),
  requirePermission('orders.view'),
  teamAs.queryMessages
);
router.post(
  '/team/as/tx/transition',
  limits.generic,
  bodyParser.json(),
  requirePermission('orders.manage'),
  teamAs.transitionTx
);
router.post(
  '/team/as/tx/message',
  limits.generic,
  bodyParser.json(),
  requirePermission('orders.manage'),
  teamAs.sendTxMessage
);
router.post(
  '/team/as/store/settings',
  limits.generic,
  bodyParser.json(),
  requirePermission('store.settings'),
  teamAs.updateStoreSettings
);
// XOLOLO Tier Empresarial · E6: seats + downgrade. Gate 'team'.
router.post(
  '/team/buy-seat',
  limits.payment,
  bodyParser.json(),
  requirePermission('team'),
  teamSeats.buySeat
);
router.post(
  '/team/downgrade',
  limits.payment,
  bodyParser.json(),
  requirePermission('team'),
  teamSeats.downgrade
);

// XOLOLO: tax-reviews + ai-classify ahora autenticados vía
// requireOperator (sistema moderno con MFA + roles), no requireAdmin
// (env var legacy que no reconocía operators de la tabla).
router.get(
  '/admin/tax-reviews',
  adminAuth.requireOperator({ requireMfa: false }),
  adminTaxReviews.list
);
router.post(
  '/admin/tax-reviews/review',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminTaxReviews.review
);
router.post(
  '/admin/tax-reviews/ai-classify',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminTaxReviews.aiClassify
);

// XOLOLO 2026-12-10 — Xololo CRM PR 2: inbox + consultores admin.
router.get(
  '/admin/contact/open',
  adminAuth.requireOperator({ requireMfa: false }),
  adminContact.listOpen
);
router.get(
  '/admin/contact/:id',
  adminAuth.requireOperator({ requireMfa: false }),
  adminContact.getDetail
);
router.post(
  '/admin/contact/:id/close',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminContact.closeTicket
);
router.post(
  '/admin/contact/:id/resolve',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminContact.resolveTicket
);
router.post(
  '/admin/contact/:id/assign',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminContact.assignTicket
);
router.get(
  '/admin/consultants',
  adminAuth.requireOperator({ requireMfa: false }),
  adminContact.consultants.list
);
router.post(
  '/admin/consultants/upsert',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminContact.consultants.upsert
);
router.post(
  '/admin/consultants/:userId/remove',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminContact.consultants.remove
);

// XOLOLO ADR-013 PR E — Transferencia de cartera + historial OPS.
const adminPortfolioTransfer = require('./api/admin-portfolio-transfer');
router.post(
  '/admin/portfolio/transfer',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminPortfolioTransfer.transfer
);
router.get(
  '/admin/portfolio/history/seller/:sellerUserId',
  adminAuth.requireOperator({ requireMfa: false }),
  adminPortfolioTransfer.historyBySeller
);
router.get(
  '/admin/portfolio/history/consultant/:userId',
  adminAuth.requireOperator({ requireMfa: false }),
  adminPortfolioTransfer.historyByConsultant
);
router.get(
  '/admin/portfolio/reasons',
  adminAuth.requireOperator({ requireMfa: false }),
  adminPortfolioTransfer.listReasons
);

// XOLOLO ADR-013 PR D — Ciclo quincenal de pago a consultores.
const adminCommissions = require('./api/admin-commissions');
// XOLOLO: facturación de un pedido para OPS (estado del CFDI y reintento
// de la nota de crédito). Operador con permiso de contabilidad.
router.get(
  '/admin/order-invoice/:txId',
  limits.ops,
  adminAuth.requireOperator({ permission: { module: 'accounting', action: 'view' } }),
  adminOrderInvoice.show
);
router.post(
  '/admin/order-invoice/:txId/credit-note',
  limits.ops,
  adminAuth.requireOperator({ permission: { module: 'accounting', action: 'update' } }),
  adminOrderInvoice.retryCreditNote
);

router.get(
  '/admin/commissions/cycle',
  adminAuth.requireOperator({ requireMfa: false }),
  adminCommissions.getCycle
);
router.post(
  '/admin/commissions/mark-paid',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminCommissions.markPaid
);
router.post(
  '/admin/commissions/void',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminCommissions.voidEntries
);
router.get(
  '/admin/commissions/recent',
  adminAuth.requireOperator({ requireMfa: false }),
  adminCommissions.listRecentCycles
);

// XOLOLO ADR-013 PR B.5 — "Mis comisiones" de un consultor desde el admin.
router.get(
  '/admin/consultants/:userId/commissions',
  adminAuth.requireOperator({ requireMfa: false }),
  adminContact.consultants.commissions
);

// XOLOLO ADR-013 PR A — file legal del consultor (CSF, contrato, acta, etc.).
// Upload por base64 inline para no requerir multipart middleware. Hasta 15 MiB.
router.get(
  '/admin/consultants/:userId/files',
  adminAuth.requireOperator({ requireMfa: false }),
  adminContact.consultants.files.list
);
router.post(
  '/admin/consultants/:userId/files',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json({ limit: '20mb' }),
  adminContact.consultants.files.upload
);
router.get(
  '/admin/consultants/:userId/files/:fileId/download',
  adminAuth.requireOperator({ requireMfa: false }),
  adminContact.consultants.files.download
);
router.delete(
  '/admin/consultants/:userId/files/:fileId',
  adminAuth.requireOperator({ requireMfa: false }),
  adminContact.consultants.files.remove
);

// XOLOLO 2026-12-11 — PR 6: availability (scheduler) por consultor.
router.get(
  '/admin/consultants/:userId/availability',
  adminAuth.requireOperator({ requireMfa: false }),
  adminContact.availability.get
);
router.put(
  '/admin/consultants/:userId/availability',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminContact.availability.put
);

// XOLOLO 2026-12-11 — PR 8: dashboard del consultor. Gateado por
// requireOperator; internamente el consultor se resuelve por email.
const opsConsultor = require('./api/ops-consultor');
router.get(
  '/ops/consultor/me',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.getMe
);
router.put(
  '/ops/consultor/me',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  opsConsultor.updateMe
);
router.get(
  '/ops/consultor/tickets',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.listMyTickets
);
router.get(
  '/ops/consultor/prospects/:id',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.getProspect
);
router.post(
  '/ops/consultor/prospects',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  opsConsultor.createProspect
);
router.post(
  '/ops/consultor/prospects/:id/outreach',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  opsConsultor.sendOutreach
);
router.get(
  '/ops/consultor/prospects/:id/wa-link',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.getWaLink
);
router.post(
  '/ops/consultor/prospects/:id/note',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  opsConsultor.addNote
);
// XOLOLO 2026-12-11 — PR 9: link manual prospect → seller desde dashboard consultor.
router.post(
  '/ops/consultor/prospects/:id/link-user',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  opsConsultor.linkUser
);

// XOLOLO 2026-12-11 — PR 9: admin manual link.
router.post(
  '/admin/contact/:id/link-user',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminContact.linkUser
);

// XOLOLO 2026-12-11 — PR B: captado-por en OPS Users 360.
const adminCrmCapture = require('./api/admin-crm-capture');
router.get(
  '/admin/users/:id/crm-capture',
  adminAuth.requireOperator({ requireMfa: false }),
  adminCrmCapture.getCrmCapture
);

// XOLOLO 2026-12-15 — PR 16b/d: asignación seller↔consultor.
// ADMIN_PLUS = super_admin o admin (gate de escritura).
// Lectura (GET consultant) la permitimos también a consultor_xololo para
// que el drawer muestre el estado read-only sin reventar.
const adminSellerConsultant = require('./api/admin-seller-consultant');
const ADMIN_PLUS = ['super_admin', 'admin'];
router.get(
  '/admin/users/:userId/consultant',
  // Read: admin + consultor con cartera (middleware valida pertenencia).
  adminAuth.requireOperatorOrConsultantForSeller(),
  adminSellerConsultant.getAssignment
);
router.post(
  '/admin/users/:userId/consultant',
  // Write: SUPER_ADMIN/ADMIN only — impacta comisiones.
  adminAuth.requireOperator({ roles: ADMIN_PLUS, requireMfa: false }),
  bodyParser.json(),
  adminSellerConsultant.postAssignment
);
router.delete(
  '/admin/users/:userId/consultant',
  adminAuth.requireOperator({ roles: ADMIN_PLUS, requireMfa: false }),
  adminSellerConsultant.deleteAssignment
);
router.get(
  '/admin/consultants/:userId/portfolio',
  adminAuth.requireOperator({ roles: ADMIN_PLUS, requireMfa: false }),
  adminSellerConsultant.getPortfolio
);
router.get(
  '/admin/consultants/active',
  adminAuth.requireOperator({ roles: ADMIN_PLUS, requireMfa: false }),
  adminSellerConsultant.listActiveConsultants
);
router.get(
  '/admin/contact/by-seller/:sellerUserId',
  // Historial del seller: admin + consultor con cartera.
  adminAuth.requireOperatorOrConsultantForSeller(),
  adminSellerConsultant.getHistoryBySeller
);
router.post(
  '/admin/consultants/weekly-digest/run',
  adminAuth.requireOperator({ roles: ADMIN_PLUS, requireMfa: false }),
  bodyParser.json(),
  adminSellerConsultant.runWeeklyDigestNow
);

// XOLOLO 2026-12-11 — PR 13: actividad de sellers del consultor.
router.get(
  '/ops/consultor/sellers-activity',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.listSellersActivity
);

// XOLOLO 2026-12-15 — PR 16b: cartera del consultor (explícita + convertidos).
router.get(
  '/ops/consultor/portfolio',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.listMyPortfolio
);

// XOLOLO ADR-013 PR B.5 — "Mis comisiones" del consultor logueado.
router.get(
  '/ops/consultor/me/commissions',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.getMyCommissions
);

// XOLOLO 2026-12-14 — availability self-service del consultor.
router.get(
  '/ops/consultor/me/availability',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.getMyAvailability
);
router.put(
  '/ops/consultor/me/availability',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  opsConsultor.putMyAvailability
);

// XOLOLO 2026-12-14 PR 15 — Google Calendar + Meet OAuth del consultor.
router.get(
  '/ops/consultor/google/status',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.googleStatus
);
router.get(
  '/ops/consultor/google/authorize',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.googleAuthorize
);
router.get(
  '/ops/consultor/google/callback',
  adminAuth.requireOperator({ requireMfa: false }),
  opsConsultor.googleCallback
);
router.post(
  '/ops/consultor/google/disconnect',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  opsConsultor.googleDisconnect
);

// XOLOLO 2026-12-11 — PR 9: claim-me — autenticado via Sharetribe SDK.
// El client lo llama después de cargar currentUser para auto-linkear
// prospects con el mismo email verificado.
const crmClaim = require('./api/crm-claim');
router.post('/crm/claim-me', bodyParser.json(), crmClaim.claimMe);

// XOLOLO 2026-12-11 — PR 14: soporte entrante del seller. Autenticado
// via Sharetribe SDK (no requireOperator). El seller abre ticket
// desde /soporte; ve los suyos en /soporte.
const support = require('./api/support');
router.post('/support/submit', bodyParser.json(), support.submit);
router.get('/support/my-tickets', support.myTickets);

// XOLOLO 2026-12-11 — PR 6: scheduler público (sin auth; gated por token
// del ticket). El prospecto llega aquí desde el link del ack email.
// PR 7: suma reschedule + cancel sobre el mismo token.
const publicScheduler = require('./api/public-scheduler');
router.get('/public/scheduler/:token', publicScheduler.getSchedulerContext);
router.post(
  '/public/scheduler/:token/book',
  bodyParser.json(),
  publicScheduler.book
);
router.post(
  '/public/scheduler/:token/reschedule',
  bodyParser.json(),
  publicScheduler.reschedule
);
router.post(
  '/public/scheduler/:token/cancel',
  bodyParser.json(),
  publicScheduler.cancel
);

// XOLOLO Track #27 Fase 2+3: cola de sellers con dinero retenido +
// transfers reales a Stripe Connect. Gated por requireOperator.
router.get(
  '/admin/payout-queue',
  adminAuth.requireOperator({ requireMfa: false }),
  adminPayoutQueue.list
);
router.post(
  '/admin/payout-queue/release',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminPayoutQueue.release
);
router.post(
  '/admin/payout-queue/retry',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminPayoutQueue.retry
);

// XOLOLO 2026-10-27: monitoreo de pérdidas por envío. Lista las tx con
// discrepancias detectadas (lo que Skydropx cobró > lo que cobramos al
// buyer, umbral 10% o $50 MXN).
router.get(
  '/admin/shipping-losses',
  adminAuth.requireOperator({ requireMfa: false }),
  opsShippingLosses
);

// XOLOLO 2026-10-27: health check de dependencias externas.
// Verifica Sharetribe, R2, Stripe, Skydropx, Anthropic, Algolia en
// paralelo con timeout de 5s por check. Siempre devuelve 200 con el
// estado por dependencia.
router.get(
  '/admin/system-health',
  adminAuth.requireOperator({ requireMfa: false }),
  opsSystemHealth
);

// XOLOLO: moderación de legalidad — cola Ops de listings bloqueados o
// marcados dual-use por la IA.
router.get(
  '/admin/legal-moderation',
  adminAuth.requireOperator({ requireMfa: false }),
  adminLegalModeration.list
);
router.post(
  '/admin/legal-moderation/decide',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminLegalModeration.decide
);

// XOLOLO Task #22: backfill del badge Xololo Verified. Dry-run cuenta
// cuántos sellers cambiarían, run ejecuta la sincronización masiva.
router.get(
  '/admin/backfill-verified-badge/dry-run',
  adminAuth.requireOperator({ requireMfa: false }),
  adminBackfillVerified.dryRun
);
router.post(
  '/admin/backfill-verified-badge/run',
  adminAuth.requireOperator({ requireMfa: false }),
  bodyParser.json(),
  adminBackfillVerified.run
);

// XOLOLO Fase 1C.3 — Autenticación de operadores Xololo (RBAC + MFA
// futuro). Ver docs/ARQUITECTURA_PENALIDADES.md §6. Rutas:
//   POST /api/admin/auth/bootstrap  (1 sola vez, con token secreto)
//   POST /api/admin/auth/login
//   POST /api/admin/auth/logout
//   GET  /api/admin/auth/me         (requiere sesión activa)
router.post('/admin/auth/bootstrap', limits.auth, bodyParser.json(), adminAuth.bootstrap);
router.post('/admin/auth/login', limits.auth, bodyParser.json(), adminAuth.login);
router.post('/admin/auth/logout', adminAuth.logout);
router.get('/admin/auth/me', adminAuth.requireOperator({ requireMfa: false }), adminAuth.me);
// MFA (Fase 1C.4):
router.post(
  '/admin/auth/mfa/enroll',
  adminAuth.requireOperator({ requireMfa: false }),
  adminAuth.mfaEnroll
);
router.post(
  '/admin/auth/mfa/verify-enroll',
  bodyParser.json(),
  adminAuth.requireOperator({ requireMfa: false }),
  adminAuth.mfaVerifyEnroll
);
router.post(
  '/admin/auth/mfa/verify',
  bodyParser.json(),
  adminAuth.requireOperator({ requireMfa: false }),
  adminAuth.mfaVerify
);
router.post('/admin/auth/mfa/disable', adminAuth.requireOperator(), adminAuth.mfaDisable);

// XOLOLO Fase 1C.5b — CRUD de operators (solo super_admin).
const { ROLES: OP_ROLES } = require('./api-util/operatorRoles');
const requireSuperAdmin = adminAuth.requireOperator({ roles: [OP_ROLES.SUPER_ADMIN] });
router.get('/admin/operators', requireSuperAdmin, adminOperators.list);
router.post('/admin/operators', requireSuperAdmin, bodyParser.json(), adminOperators.create);
router.patch('/admin/operators/:id', requireSuperAdmin, bodyParser.json(), adminOperators.update);
router.post(
  '/admin/operators/:id/suspend',
  requireSuperAdmin,
  bodyParser.json(),
  adminOperators.suspend
);
router.post('/admin/operators/:id/reinstate', requireSuperAdmin, adminOperators.reinstate);
router.post(
  '/admin/operators/:id/set-password',
  requireSuperAdmin,
  bodyParser.json(),
  adminOperators.setPassword
);
// XOLOLO 2026-12-14: reenviar email de confirmación.
router.post(
  '/admin/operators/:id/resend-confirmation',
  requireSuperAdmin,
  bodyParser.json(),
  adminOperators.resendConfirmation
);
// XOLOLO 2026-12-14: endpoint público para que el operator confirme con magic link.
const operatorConfirm = require('./api/operator-confirm');
router.post('/public/operator-confirm', bodyParser.json(), operatorConfirm.confirm);

// XOLOLO Fase 2 — métricas de uso IA. Protegido con sesión de operator.
router.get('/admin/ai-metrics', adminAuth.requireOperator(), adminAiMetrics);

// XOLOLO Track C: Stripe Billing — suscripción de sellers.
// Crea el Checkout Session (plan + onboarding fee en un solo pago).
router.post('/create-subscription-checkout', bodyParser.json(), createSubscriptionCheckout);
router.post('/subscribe-with-saved-card', bodyParser.json(), subscribeWithSavedCard);
router.post(
  '/subscription/upgrade-to-enterprise',
  limits.payment,
  bodyParser.json(),
  upgradeToEnterprise
);
router.get('/subscription/upgrade-preview', limits.generic, upgradePreview);
// GET status propio / POST confirma un Checkout Session recién pagado.
router.get('/seller-subscription', sellerSubscription);
router.post('/seller-subscription', bodyParser.json(), sellerSubscription);

// XOLOLO Track #27: gate de requisitos para liberar el primer payout
// (Stripe Connect + docs legales). Fuente de verdad para PayoutGateBanner.
router.get('/seller-payout-gate', sellerPayoutGate);
// XOLOLO Track #27 Fase 2: lista de ventas con dinero retenido en Xololo.
router.get('/seller-pending-payouts', sellerPendingPayouts);

// XOLOLO Task #17: resuelve ubicación por IP del buyer (sin fricción).
router.get('/geoip', geoip);
// XOLOLO Track #39: el seller dispara el análisis de IA al declarar su
// clasificación. Precarga aiReview para que Ops no lo haga manual.
router.post('/seller-tax-ai-classify', limits.ai, bodyParser.json(), sellerTaxAiClassify);
// XOLOLO: moderación de legalidad del listing. Fire-and-forget al
// publicar/editar. Si la IA detecta ilícito, cierra el listing y
// notifica al seller + Ops.
router.post(
  '/seller-listing-legality-check',
  limits.ai,
  bodyParser.json(),
  sellerListingLegalityCheck
);
// XOLOLO: lista de asistentes confirmados a un evento (sólo seller dueño).
router.get('/seller-event-attendees', sellerEventAttendees);
// XOLOLO: envía/reenvía boleto digital con QR embedded al buyer.
router.post('/seller-event-ticket-send', bodyParser.json(), sellerEventTicketSend);
// XOLOLO: verifica un boleto QR en la puerta del evento. Seller logueado.
router.post('/event-check-in', bodyParser.json(), eventCheckIn);

// XOLOLO: ¿este seller ya tiene alguna listing publicada? Usado por
// RequireSellerOnboarding para distinguir seller nuevo vs establecido.
router.get('/seller-has-listings', sellerHasListings);

// XOLOLO: webhook receiver de Stripe Billing (renovaciones, fallos de
// pago, cancelaciones). Body-parser RAW porque necesitamos los bytes
// exactos para verificar la firma Stripe-Signature.
router.post(
  '/webhooks/stripe-billing',
  bodyParser.raw({ type: 'application/json', limit: '1mb' }),
  stripeBillingWebhook
);

// XOLOLO: webhook receiver de Skydropx. Recibe eventos de tracking
// (packages: in_transit, delivered, in_return, etc), valida token o
// HMAC-SHA512, busca la transacción por shipmentId, y actualiza
// metadata.xololoShippingTrackingEvents + xololoShippingGuide.currentStatus.
// Body-parser RAW porque necesitamos los bytes exactos para el HMAC.
router.post(
  '/webhooks/skydropx',
  bodyParser.raw({ type: 'application/json', limit: '1mb' }),
  skydropxWebhook
);

// XOLOLO: webhook receiver de Gigstack (PAC/CFDI). Body RAW para
// verificar Webhook-Signature (HMAC-SHA256). Ver server/api/webhooks/gigstack.js.
router.post(
  '/webhooks/gigstack',
  bodyParser.raw({ type: 'application/json', limit: '1mb' }),
  gigstackWebhook
);

// XOLOLO: encuesta post-entrega del buyer (D.8). Sólo el customer
// puede llamar; registra su respuesta ("Todo bien" con rating y
// comentario opcional, o "Algo mal" abre disputa) y persiste
// xololoAcceptanceProof en la tx.
router.post('/order-survey', bodyParser.json(), orderSurvey);

// XOLOLO: factura del pedido (autofactura con el RFC del Negocio, PAC Gigstack).
router.post('/order-invoice/:txId', orderInvoice);

// XOLOLO: proxy a SEPOMEX para autocompletar estado/ciudad/colonias
// desde el CP en el checkout. Público; caché in-memory 24h.
router.get('/postal-code', postalCode);

// XOLOLO F3: analytics de ventas para el dashboard del seller.
// Auth: user logueado. Devuelve las tx del provider en rango [from, to].
router.get('/seller-analytics', requireSellerContext('finance'), sellerAnalytics);

// XOLOLO F3 Sprint 3: insights de catálogo (top-sales + alertas).
// XOLOLO · E9: scoped al sellerId resuelto por requireSellerContext
// (self para admin, workspace activo para colaborador con listings.edit).
router.get(
  '/seller-catalog-insights',
  requireSellerContext('listings.edit'),
  sellerCatalogInsights
);

// XOLOLO F3 Sprint 6: export CSV de ventas del seller.
// Auth: user logueado. Devuelve text/csv attachment (UTF-8 BOM).
router.get(
  '/seller-analytics/export',
  requireSellerContext('finance'),
  sellerAnalyticsExport
);

// XOLOLO F3 Sprint 6B: dispara el email de reporte mensual al user
// logueado (default: mes anterior). Sirve como preview del cron.
router.post(
  '/seller-monthly-report-preview',
  bodyParser.json(),
  requireSellerContext('finance'),
  sellerMonthlyReportPreview
);

// XOLOLO F3 Fase 3: endpoints admin gated por XOLOLO_ADMIN_EMAILS.
// GET /api/admin/health           → métricas globales del marketplace
// GET /api/admin/disputes         → tx con xololoDispute abierto
// GET /api/admin/sellers-ranking  → top sellers por revenue
router.get('/admin/health', adminMetrics.health);
router.get('/admin/disputes', adminMetrics.disputes);
router.get('/admin/sellers-ranking', adminMetrics.sellersRanking);

// XOLOLO F3 · ampliación admin: catálogo (productos/servicios +
// crecimiento), usuarios (buyers activos/inactivos + candidatos a
// seller) y tráfico (vistas de listings + storefronts) en un solo
// round-trip. Cache 10min server-side.
router.get('/admin/overview', adminOverview);

// XOLOLO F3 Fase 4: métricas públicas de la tienda de un seller.
// Público. Sólo expone data no sensible (# ventas, unidades, sello).
router.get('/public-store-stats', publicStoreStats);

// XOLOLO F3 Fase 2: dashboard del buyer (en-tránsito, reviews
// pendientes, buy again). Auth required — devuelve sólo SUS pedidos.
router.get('/buyer-dashboard', buyerDashboard);

// XOLOLO F3 Sprint 2: recibe eventos de tracking del cliente.
// Público, rate-limited por IP. Encola y responde 200 inmediato.
router.post('/track/event', bodyParser.json(), trackEvent);

// XOLOLO Fase 2 — Análisis IA de listings (image enrichment + moderación).
// Se llama fire-and-forget desde el frontend tras publish/update.
router.post('/ai/analyze-listing', limits.ai, bodyParser.json(), aiAnalyzeListing);
router.post('/ai/suggest-listing-text', limits.ai, bodyParser.json(), aiSuggestListingText);
router.get('/smart-search', smartSearch); // deprecated — mantener temporal
router.get('/search', searchHandler);

// Create user with identity provider (e.g. Facebook or Google)
// This endpoint is called to create a new user after user has confirmed
// they want to continue with the data fetched from IdP (e.g. name and email)
router.post('/auth/create-user-with-idp', createUserWithIdp);

// Facebook authentication endpoints

// This endpoint is called when user wants to initiate authenticaiton with Facebook
router.get('/auth/facebook', authenticateFacebook);

// This is the route for callback URL the user is redirected after authenticating
// with Facebook. In this route a Passport.js custom callback is used for calling
// loginWithIdp endpoint in Sharetribe Auth API to authenticate user to the marketplace
router.get('/auth/facebook/callback', authenticateFacebookCallback);

// Google authentication endpoints

// This endpoint is called when user wants to initiate authenticaiton with Google
router.get('/auth/google', authenticateGoogle);

// This is the route for callback URL the user is redirected after authenticating
// with Google. In this route a Passport.js custom callback is used for calling
// loginWithIdp endpoint in Sharetribe Auth API to authenticate user to the marketplace
router.get('/auth/google/callback', authenticateGoogleCallback);

module.exports = router;
