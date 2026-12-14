import React from 'react';
import loadable from '@loadable/component';

import getPageDataLoadingAPI from '../containers/pageDataLoadingAPI';
import NotFoundPage from '../containers/NotFoundPage/NotFoundPage';
import PreviewResolverPage from '../containers/PreviewResolverPage/PreviewResolverPage';

// routeConfiguration needs to initialize containers first
// Otherwise, components will import form container eventually and
// at that point css bundling / imports will happen in wrong order.
import { NamedRedirect, RequireSellerOnboarding } from '../components';

const pageDataLoadingAPI = getPageDataLoadingAPI();

const AuthenticationPage = loadable(() => import(/* webpackChunkName: "AuthenticationPage" */ '../containers/AuthenticationPage/AuthenticationPage'));
const CartPage = loadable(() => import(/* webpackChunkName: "CartPage" */ '../containers/CartPage/CartPage'));
const CheckoutPage = loadable(() => import(/* webpackChunkName: "CheckoutPage" */ '../containers/CheckoutPage/CheckoutPage'));
const CMSPage = loadable(() => import(/* webpackChunkName: "CMSPage" */ '../containers/CMSPage/CMSPage'));
const ContactDetailsPage = loadable(() => import(/* webpackChunkName: "ContactDetailsPage" */ '../containers/ContactDetailsPage/ContactDetailsPage'));
const DashboardPage = loadable(() => import(/* webpackChunkName: "DashboardPage" */ '../containers/DashboardPage/DashboardPage'));
const AdminPage = loadable(() => import(/* webpackChunkName: "AdminPage" */ '../containers/AdminPage/AdminPage'));
const OpsConsolePage = loadable(() => import(/* webpackChunkName: "OpsConsolePage" */ '../containers/OpsConsolePage/OpsConsolePage'));
const EditListingPage = loadable(() => import(/* webpackChunkName: "EditListingPage" */ '../containers/EditListingPage/EditListingPage'));
const EmailVerificationPage = loadable(() => import(/* webpackChunkName: "EmailVerificationPage" */ '../containers/EmailVerificationPage/EmailVerificationPage'));
const InboxPage = loadable(() => import(/* webpackChunkName: "InboxPage" */ '../containers/InboxPage/InboxPage'));
const MakeOfferPage = loadable(() => import(/* webpackChunkName: "MakeOfferPage" */ '../containers/MakeOfferPage/MakeOfferPage'));
const LandingPage = loadable(() => import(/* webpackChunkName: "LandingPage" */ '../containers/LandingPage/LandingPage'));
const SmartSearchPage = loadable(() => import(/* webpackChunkName: "SmartSearchPage" */ '../containers/SmartSearchPage/SmartSearchPage'));
const CotizarEnvioPage = loadable(() => import(/* webpackChunkName: "CotizarEnvioPage" */ '../containers/CotizarEnvioPage/CotizarEnvioPage'));
const TiendasVerifiedPage = loadable(() => import(/* webpackChunkName: "TiendasVerifiedPage" */ '../containers/TiendasVerifiedPage/TiendasVerifiedPage'));
const VerifiedPage = loadable(() => import(/* webpackChunkName: "VerifiedPage" */ '../containers/VerifiedPage/VerifiedPage'));
const NosotrosPage = loadable(() => import(/* webpackChunkName: "NosotrosPage" */ '../containers/NosotrosPage/NosotrosPage'));
// XOLOLO 2026-11-18 — ADR-006 PR-6: landing de comunidades
// (sectoriales /comunidad/:slug, geográficas /region/:slug,
// programas /programa/:slug). Las 3 rutas apuntan al mismo
// componente — el type se infiere del prefijo URL.
const CommunityLandingPage = loadable(() => import(/* webpackChunkName: "CommunityLandingPage" */ '../containers/CommunityLandingPage/CommunityLandingPage'));
const PlanesPage = loadable(() => import(/* webpackChunkName: "PlanesPage" */ '../containers/PlanesPage/PlanesPage'));
// XOLOLO 2026-11-29 — páginas explicativas públicas /xololear y
// /vende-usado. Reemplazan los CTAs "Cómo funciona" de los bands del
// landing que antes iban a /p/* (CMS Sharetribe) y daban 404.
const XololearPage = loadable(() => import(/* webpackChunkName: "XololearPage" */ '../containers/XololearPage/XololearPage'));
// XOLOLO 2026-12-07 — Feature "Enviar Presupuesto" PR 3 vista pública.
const QuotePublicPage = loadable(() => import(/* webpackChunkName: "QuotePublicPage" */ '../containers/QuotePublicPage/QuotePublicPage'));
// XOLOLO 2026-12-10 — Xololo CRM PR 1: página pública /contacto.
const ContactPage = loadable(() => import(/* webpackChunkName: "ContactPage" */ '../containers/ContactPage/ContactPage'));
// XOLOLO 2026-12-11 — Xololo CRM PR 6: scheduler propio.
const SchedulerPage = loadable(() => import(/* webpackChunkName: "SchedulerPage" */ '../containers/SchedulerPage/SchedulerPage'));
// XOLOLO 2026-12-11 — Xololo CRM PR 14: soporte del seller.
const SupportPage = loadable(() => import(/* webpackChunkName: "SupportPage" */ '../containers/SupportPage/SupportPage'));
// XOLOLO 2026-12-14 — confirmación de cuenta operator via magic link.
const OpsConfirmPage = loadable(() => import(/* webpackChunkName: "OpsConfirmPage" */ '../containers/OpsConfirmPage/OpsConfirmPage'));
const VendeUsadoPage = loadable(() => import(/* webpackChunkName: "VendeUsadoPage" */ '../containers/VendeUsadoPage/VendeUsadoPage'));
const ListingPageCoverPhoto = loadable(() => import(/* webpackChunkName: "ListingPageCoverPhoto" */ /* webpackPrefetch: true */ '../containers/ListingPage/ListingPageCoverPhoto'));
const ListingPageCarousel = loadable(() => import(/* webpackChunkName: "ListingPageCarousel" */ /* webpackPrefetch: true */ '../containers/ListingPage/ListingPageCarousel'));
const ManageListingsPage = loadable(() => import(/* webpackChunkName: "ManageListingsPage" */ '../containers/ManageListingsPage/ManageListingsPage'));
const ManageAccountPage = loadable(() => import(/* webpackChunkName: "ManageAccountPage" */ '../containers/ManageAccountPage/ManageAccountPage'));
const LegalDocsPage = loadable(() => import(/* webpackChunkName: "LegalDocsPage" */ '../containers/LegalDocsPage/LegalDocsPage'));
const SubscriptionPage = loadable(() => import(/* webpackChunkName: "SubscriptionPage" */ '../containers/SubscriptionPage/SubscriptionPage'));
const PasswordChangePage = loadable(() => import(/* webpackChunkName: "PasswordChangePage" */ '../containers/PasswordChangePage/PasswordChangePage'));
const PasswordRecoveryPage = loadable(() => import(/* webpackChunkName: "PasswordRecoveryPage" */ '../containers/PasswordRecoveryPage/PasswordRecoveryPage'));
const PasswordResetPage = loadable(() => import(/* webpackChunkName: "PasswordResetPage" */ '../containers/PasswordResetPage/PasswordResetPage'));
const PaymentMethodsPage = loadable(() => import(/* webpackChunkName: "PaymentMethodsPage" */ '../containers/PaymentMethodsPage/PaymentMethodsPage'));
const PrivacyPolicyPage = loadable(() => import(/* webpackChunkName: "PrivacyPolicyPage" */ '../containers/PrivacyPolicyPage/PrivacyPolicyPage'));
const ProfilePage = loadable(() => import(/* webpackChunkName: "ProfilePage" */ '../containers/ProfilePage/ProfilePage'));
const ProfileSettingsPage = loadable(() => import(/* webpackChunkName: "ProfileSettingsPage" */ '../containers/ProfileSettingsPage/ProfileSettingsPage'));
const RequestQuotePage = loadable(() => import(/* webpackChunkName: "RequestQuotePage" */ '../containers/RequestQuotePage/RequestQuotePage'));
const SearchPageWithMap = loadable(() => import(/* webpackChunkName: "SearchPageWithMap" */ /* webpackPrefetch: true */  '../containers/SearchPage/SearchPageWithMap'));
const SearchPageWithGrid = loadable(() => import(/* webpackChunkName: "SearchPageWithGrid" */ /* webpackPrefetch: true */  '../containers/SearchPage/SearchPageWithGrid'));
const StripePayoutPage = loadable(() => import(/* webpackChunkName: "StripePayoutPage" */ '../containers/StripePayoutPage/StripePayoutPage'));
const ManageStorePage = loadable(() => import(/* webpackChunkName: "ManageStorePage" */ '../containers/ManageStorePage/ManageStorePage'));
const PromoteToCasualPage = loadable(() => import(/* webpackChunkName: "PromoteToCasualPage" */ '../containers/PromoteToCasualPage/PromoteToCasualPage'));
const AcceptInvitePage = loadable(() => import(/* webpackChunkName: "AcceptInvitePage" */ '../containers/AcceptInvitePage/AcceptInvitePage'));
const EventCheckInPage = loadable(() => import(/* webpackChunkName: "EventCheckInPage" */ '../containers/EventCheckInPage/EventCheckInPage'));
const TermsOfServicePage = loadable(() => import(/* webpackChunkName: "TermsOfServicePage" */ '../containers/TermsOfServicePage/TermsOfServicePage'));
const TransactionPage = loadable(() => import(/* webpackChunkName: "TransactionPage" */ '../containers/TransactionPage/TransactionPage'));
const NoAccessPage = loadable(() => import(/* webpackChunkName: "NoAccessPage" */ '../containers/NoAccessPage/NoAccessPage'));

// Styleguide helps you to review current components and develop new ones
const StyleguidePage = loadable(() => import(/* webpackChunkName: "StyleguidePage" */ '../containers/StyleguidePage/StyleguidePage'));

// XOLOLO: ProfileSettingsPage se fusionó a este grupo (dejó de ser un
// botón de nivel superior separado en el Topbar) — ahora es el primer
// tab dentro de "Mi cuenta". Orden refleja docs/SUBSCRIPTIONS_V1.md §1.2.
export const ACCOUNT_SETTINGS_PAGES = [
  'ProfileSettingsPage',
  'ContactDetailsPage',
  'PasswordChangePage',
  'StripePayoutPage',
  'PaymentMethodsPage',
  'ManageStorePage',
  'SubscriptionPage',
  'LegalDocsPage',
  'ManageAccountPage'
];

// https://en.wikipedia.org/wiki/Universally_unique_identifier#Nil_UUID
const draftId = '00000000-0000-0000-0000-000000000000';
const draftSlug = 'draft';

const RedirectToLandingPage = () => <NamedRedirect name="LandingPage" />;

// NOTE: Most server-side endpoints are prefixed with /api. Requests to those
// endpoints are indended to be handled in the server instead of the browser and
// they will not render the application. So remember to avoid routes starting
// with /api and if you encounter clashing routes see server/index.js if there's
// a conflicting route defined there.

// Our routes are exact by default.
// See behaviour from Routes.js where Route is created.
const routeConfiguration = (layoutConfig, accessControlConfig) => {
  const isSearchPageWithMap = layoutConfig.searchPage?.variantType === 'map';
  const SearchPage = isSearchPageWithMap ? SearchPageWithMap : SearchPageWithGrid;
  const ListingPage = layoutConfig.listingPage?.variantType === 'carousel' 
    ? ListingPageCarousel 
    : ListingPageCoverPhoto;

  const isPrivateMarketplace = accessControlConfig?.marketplace?.private === true;
  const authForPrivateMarketplace = isPrivateMarketplace ? { auth: true } : {};
  
  return [
    {
      path: '/',
      name: 'LandingPage',
      component: LandingPage,
      loadData: pageDataLoadingAPI.LandingPage.loadData,
    },
    {
      path: '/buscar-ia',
      name: 'SmartSearchPage',
      component: SmartSearchPage,
    },
    // XOLOLO feature #28 · F1: cotizador público de guías de paquetería.
    // Accesible sin login. La compra (F2) añadirá un flujo de checkout.
    {
      path: '/cotizar-envio',
      name: 'CotizarEnvioPage',
      component: CotizarEnvioPage,
    },
    // XOLOLO: directorio público de tiendas Xololo Verified™.
    // El CTA "Ver tiendas" de VerifiedBand aterriza aquí. Fetch
    // client-side de /api/featured-stores?verified=true.
    {
      path: '/tiendas-verified',
      name: 'TiendasVerifiedPage',
      component: TiendasVerifiedPage,
    },
    // XOLOLO: página explicativa del programa Xololo Verified. Post-
    // reunión Mario (2026-11-06): los CTAs del landing banner y del
    // footer apuntaban a /p/verified (ruta CMS inexistente) → 404.
    // Esta es la página real.
    {
      path: '/verified',
      name: 'VerifiedPage',
      component: VerifiedPage,
    },
    // XOLOLO 2026-11-14: página pública /nosotros. Misión, visión,
    // valores y los 3 objetivos (vida del seller + tejido social +
    // economía del equipo Xololo). Copy editable directo en el .js
    // (no viene de hosted config — queda versionado en git).
    {
      path: '/nosotros',
      name: 'NosotrosPage',
      component: NosotrosPage,
    },
    // XOLOLO: página pública /planes con tabla comparativa de los 3
    // tipos de seller (Segunda Mano, Starter, Empresarial) + CTAs que
    // llevan a signup con sellerMode y plan pre-seleccionados.
    {
      path: '/planes',
      name: 'PlanesPage',
      component: PlanesPage,
    },
    // XOLOLO 2026-11-29 — páginas explicativas públicas. /xololear
    // explica la herramienta de viralización + sync META + diseños.
    // /vende-usado explica por qué Xololo es mejor que un grupo de
    // FB para vender artículos usados (pago protegido, identidad,
    // envíos con seguro). Reemplazan los CTAs "Cómo funciona" que
    // antes iban a /p/* (CMS hosted → 404).
    {
      path: '/xololear',
      name: 'XololearPage',
      component: XololearPage,
    },
    {
      path: '/vende-usado',
      name: 'VendeUsadoPage',
      component: VendeUsadoPage,
    },
    // XOLOLO 2026-12-07 — Vista pública de un presupuesto (PR 3).
    // Sin loadData: se fetch client-side y se marca viewed al abrir.
    {
      path: '/presupuesto/:token',
      name: 'QuotePublicPage',
      component: QuotePublicPage,
    },
    // XOLOLO 2026-12-10 — Xololo CRM PR 1: página pública /contacto.
    // Sin loadData: form puro que POSTea a /api/contact/submit.
    {
      path: '/contacto',
      name: 'ContactPage',
      component: ContactPage,
    },
    // XOLOLO 2026-12-11 — Xololo CRM PR 6: scheduler propio. El prospecto
    // llega desde el CTA del ack email con su :token y agenda slot.
    {
      path: '/contacto/agendar/:token',
      name: 'SchedulerPage',
      component: SchedulerPage,
    },
    // XOLOLO 2026-12-11 — Xololo CRM PR 14: soporte del seller (login
    // required en el UI; el backend gatea con sdk.currentUser.show()).
    {
      path: '/soporte',
      name: 'SupportPage',
      component: SupportPage,
    },
    // XOLOLO 2026-12-14 — confirmación operator via magic link.
    {
      path: '/ops/confirmar/:token',
      name: 'OpsConfirmPage',
      component: OpsConfirmPage,
    },
    // XOLOLO 2026-11-18 — ADR-006 PR-6: landings de comunidad.
    // Los 3 prefijos resuelven al mismo componente; el endpoint
    // server acepta ?type= para desambiguar si en el futuro los
    // slugs colisionan entre types (V1 no colisionan).
    {
      path: '/comunidad/:slug',
      name: 'CommunityLandingPage',
      component: CommunityLandingPage,
      loadData: pageDataLoadingAPI.CommunityLandingPage.loadData,
    },
    {
      path: '/region/:slug',
      name: 'RegionLandingPage',
      component: CommunityLandingPage,
      loadData: pageDataLoadingAPI.CommunityLandingPage.loadData,
    },
    {
      path: '/programa/:slug',
      name: 'ProgramLandingPage',
      component: CommunityLandingPage,
      loadData: pageDataLoadingAPI.CommunityLandingPage.loadData,
    },
    {
      path: '/p/:pageId',
      name: 'CMSPage',
      component: CMSPage,
      loadData: pageDataLoadingAPI.CMSPage.loadData,
    },
    // NOTE: when the private marketplace feature is enabled, the '/s' route is disallowed by the robots.txt resource.
    // If you add new routes that start with '/s*' (e.g. /support), you should add them to the robotsPrivateMarketplace.txt file.
    {
      path: '/s',
      name: 'SearchPage',
      ...authForPrivateMarketplace,
      component: SearchPage,
      loadData: pageDataLoadingAPI.SearchPage.loadData,
      prioritizeLibraryLoading: {
        map: isSearchPageWithMap,
      },
    },
    {
      path: '/s/:listingType',
      name: 'SearchPageWithListingType',
      ...authForPrivateMarketplace,
      component: SearchPage,
      loadData: pageDataLoadingAPI.SearchPage.loadData,
      prioritizeLibraryLoading: {
        map: isSearchPageWithMap,
      },
    },
    {
      path: '/l',
      name: 'ListingBasePage',
      component: RedirectToLandingPage,
    },
    {
      path: '/l/:slug/:id',
      name: 'ListingPage',
      ...authForPrivateMarketplace,
      component: ListingPage,
      loadData: pageDataLoadingAPI.ListingPage.loadData,
      prioritizeLibraryLoading: {
        map: true,
      },
    },
    {
      path: '/l/:slug/:id/make-offer',
      name: 'MakeOfferPage',
      auth: true,
      component: MakeOfferPage,
      loadData: pageDataLoadingAPI.MakeOfferPage.loadData,
    },
    {
      path: '/l/:slug/:id/request-quote',
      name: 'RequestQuotePage',
      auth: true,
      component: RequestQuotePage,
      extraProps: { mode: 'request-quote' },
      loadData: pageDataLoadingAPI.RequestQuotePage.loadData,
    },
    {
      path: '/l/:slug/:id/checkout',
      name: 'CheckoutPage',
      auth: true,
      component: CheckoutPage,
      setInitialValues: pageDataLoadingAPI.CheckoutPage.setInitialValues,
      prioritizeLibraryLoading: {
        stripe: true,
      },
    },
    {
      path: '/l/:slug/:id/:variant',
      name: 'ListingPageVariant',
      auth: true,
      authPage: 'LoginPage',
      component: ListingPage,
      loadData: pageDataLoadingAPI.ListingPage.loadData,
      prioritizeLibraryLoading: {
        map: true,
      },
    },
    {
      path: '/l/new',
      name: 'NewListingPage',
      auth: true,
      component: () => (
        <NamedRedirect
          name="EditListingPage"
          params={{ slug: draftSlug, id: draftId, type: 'new', tab: 'details' }}
        />
      ),
    },
    {
      path: '/l/:slug/:id/:type/:tab',
      name: 'EditListingPage',
      auth: true,
      // XOLOLO Track A: "onboarding incompleto" — sólo gatea la
      // creación de una listing NUEVA (type 'new'), nunca editar una
      // ya existente. Ver src/components/RequireSellerOnboarding.
      component: props =>
        props.params?.type === 'new' ? (
          <RequireSellerOnboarding>
            <EditListingPage {...props} />
          </RequireSellerOnboarding>
        ) : (
          <EditListingPage {...props} />
        ),
      loadData: pageDataLoadingAPI.EditListingPage.loadData,
      prioritizeLibraryLoading: {
        stripe: true,
        // XOLOLO: el wizard incluye tab Ubicación con autocomplete
        // de Mapbox. Si lo cargamos diferido, el colaborador que entra
        // directo al wizard ve el input sin sugerencias hasta que el
        // script termine de cargar. Priorizarlo evita ese estado.
        map: true,
      },
    },
    {
      path: '/l/:slug/:id/:type/:tab/:returnURLType',
      name: 'EditListingStripeOnboardingPage',
      auth: true,
      component: EditListingPage,
      loadData: pageDataLoadingAPI.EditListingPage.loadData,
      prioritizeLibraryLoading: {
        stripe: true,
      },
    },

    // Canonical path should be after the `/l/new` path since they
    // conflict and `new` is not a valid listing UUID.
    {
      path: '/l/:id',
      name: 'ListingPageCanonical',
      ...authForPrivateMarketplace,
      component: ListingPage,
      loadData: pageDataLoadingAPI.ListingPage.loadData,
      prioritizeLibraryLoading: {
        map: true,
      },
    },
    {
      path: '/u',
      name: 'ProfileBasePage',
      component: RedirectToLandingPage,
    },
    {
      path: '/u/:id',
      name: 'ProfilePage',
      ...authForPrivateMarketplace,
      component: ProfilePage,
      loadData: pageDataLoadingAPI.ProfilePage.loadData,
    },
    {
      path: '/u/:id/:variant',
      name: 'ProfilePageVariant',
      auth: true,
      component: ProfilePage,
      loadData: pageDataLoadingAPI.ProfilePage.loadData,
    },
    {
      path: '/profile-settings',
      name: 'ProfileSettingsPage',
      auth: true,
      authPage: 'LoginPage',
      component: ProfileSettingsPage,
    },

    // Note: authenticating with IdP (e.g. Facebook) expects that /login path exists
    // so that in the error case users can be redirected back to the LoginPage
    // In case you change this, remember to update the route in server/api/auth/loginWithIdp.js
    {
      path: '/login',
      name: 'LoginPage',
      component: AuthenticationPage,
      extraProps: { tab: 'login' },
    },
    {
      path: '/signup',
      name: 'SignupPage',
      component: AuthenticationPage,
      extraProps: { tab: 'signup' },
      loadData: pageDataLoadingAPI.AuthenticationPage.loadData,
    },
    {
      path: '/signup/:userType',
      name: 'SignupForUserTypePage',
      component: AuthenticationPage,
      extraProps: { tab: 'signup' },
      loadData: pageDataLoadingAPI.AuthenticationPage.loadData,
    },
    {
      path: '/confirm',
      name: 'ConfirmPage',
      component: AuthenticationPage,
      extraProps: { tab: 'confirm' },
      loadData: pageDataLoadingAPI.AuthenticationPage.loadData,
    },
    {
      path: '/recover-password',
      name: 'PasswordRecoveryPage',
      component: PasswordRecoveryPage,
    },
    {
      path: '/inbox',
      name: 'InboxBasePage',
      auth: true,
      authPage: 'LoginPage',
      component: () => <NamedRedirect name="InboxPage" params={{ tab: 'sales' }} />,
    },
    {
      path: '/inbox/:tab',
      name: 'InboxPage',
      auth: true,
      authPage: 'LoginPage',
      component: InboxPage,
      loadData: pageDataLoadingAPI.InboxPage.loadData,
    },
    {
      // XOLOLO F3: dashboard de analytics para sellers.
      path: '/dashboard',
      name: 'DashboardPage',
      auth: true,
      authPage: 'LoginPage',
      component: DashboardPage,
    },
    {
      // XOLOLO F3 · Fase 3: panel interno /admin para Ops de Xololo.
      // Gate real vive server-side (XOLOLO_ADMIN_EMAILS). El cliente
      // sólo requiere auth para que exista sesión — si el user no es
      // admin, los fetches responden 403 y la UI lo comunica.
      path: '/admin',
      name: 'AdminPage',
      auth: true,
      authPage: 'LoginPage',
      component: AdminPage,
    },
    {
      // XOLOLO Fase 1C.5: panel /ops para operadores Xololo (RBAC +
      // MFA propio con dominio corporativo xololo.mx). SEPARADO del
      // /admin legacy que usa auth del user marketplace. Gate real
      // vive 100% server-side (operatorAuth middleware); el cliente
      // sólo renderiza y hace fetch — si la cookie operator no es
      // válida, el /api/admin/auth/me devuelve 401 y la UI muestra
      // el LoginForm.
      path: '/ops',
      name: 'OpsConsolePage',
      component: OpsConsolePage,
    },
    {
      path: '/ops/mfa-enroll',
      name: 'OpsMfaEnrollPage',
      component: OpsConsolePage,
    },
    {
      path: '/ops/operators',
      name: 'OpsOperatorsPage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO Gate antifraude fiscal (task #39): cola de clasificaciones
      // fiscales declaradas por sellers que esperan revisión humana.
      path: '/ops/tax-reviews',
      name: 'OpsTaxReviewsPage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO Track #27 Fase 2: cola de sellers con dinero retenido en Xololo.
      path: '/ops/payout-queue',
      name: 'OpsPayoutQueuePage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO: cola de moderación de legalidad — listings bloqueados
      // por IA (ilegales) o flagueados como dual-use.
      path: '/ops/legal-moderation',
      name: 'OpsLegalModerationPage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO Task #22: backfill del badge Xololo Verified para
      // sellers activos (re-sincroniza publicData.xololoVerified).
      path: '/ops/backfill-verified',
      name: 'OpsBackfillVerifiedPage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO Task #40: Users 360 — vista maestra de todos los users con
      // filtros, drawer drilldown, membresía/catálogo/moderación.
      path: '/ops/users',
      name: 'OpsUsersPage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO Task #41 (Fase C): audit log global de acciones OPS.
      path: '/ops/audit-log',
      name: 'OpsAuditLogPage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO 2026-11-18: módulo Notificaciones OPS — envío de
      // emails ad-hoc a sellers/users desde plantillas.
      path: '/ops/notifications',
      name: 'OpsNotificationsPage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO 2026-11-18 — ADR-006 PR-9: admin de comunidades.
      path: '/ops/communities',
      name: 'OpsCommunitiesPage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO 2026-12-10 — Xololo CRM PR 2: inbox de contacto + roster
      // de consultores.
      path: '/ops/contact',
      name: 'OpsContactPage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO 2026-12-11 — Xololo CRM PR 8: dashboard del consultor.
      // Gateado por requireOperator; dentro se verifica que el operator
      // logueado tenga perfil de consultor activo.
      path: '/ops/consultor',
      name: 'OpsConsultorPage',
      component: OpsConsolePage,
    },
    {
      // XOLOLO: puente para que un buyer logueado se convierta en
      // vendedor casual con 1 click + aceptación de T&C. Después de
      // activar, redirige a /l/new.
      path: '/promote-to-casual',
      name: 'PromoteToCasualPage',
      auth: true,
      component: PromoteToCasualPage,
    },
    {
      // XOLOLO Tier Empresarial · E4: página que acepta invitaciones
      // al equipo de otro seller. Lee ?token= del email de invitación.
      path: '/accept-invite',
      name: 'AcceptInvitePage',
      auth: true,
      component: AcceptInvitePage,
    },
    {
      // XOLOLO: página de check-in de eventos. Seller logueado escanea
      // QR del asistente con cámara nativa → se abre esta URL con
      // ?token=JWT, el server verifica y marca xololoEventCheckedIn.
      path: '/event-check-in',
      name: 'EventCheckInPage',
      auth: true,
      component: EventCheckInPage,
    },
    {
      // XOLOLO Cart.4: página del carrito del seller identificado por
      // sellerId. Los items viven en localStorage (cart.duck) — la
      // page los lee del store y permite editar cantidades, remover
      // o ir a checkout multi-item.
      path: '/cart/:sellerId',
      name: 'CartPage',
      component: CartPage,
    },
    {
      path: '/order/:id',
      name: 'OrderDetailsPage',
      auth: true,
      authPage: 'LoginPage',
      component: TransactionPage,
      extraProps: { transactionRole: 'customer' },
      loadData: (params, ...rest) =>
        pageDataLoadingAPI.TransactionPage.loadData({ ...params, transactionRole: 'customer' }, ...rest),
      setInitialValues: pageDataLoadingAPI.TransactionPage.setInitialValues,
    },
    {
      path: '/order/:id/details',
      name: 'OrderDetailsPageRedirect',
      auth: true,
      authPage: 'LoginPage',
      component: props => <NamedRedirect name="OrderDetailsPage" params={{ id: props.params?.id }} />,
    },
    {
      path: '/sale/:id',
      name: 'SaleDetailsPage',
      auth: true,
      authPage: 'LoginPage',
      component: TransactionPage,
      extraProps: { transactionRole: 'provider' },
      loadData: pageDataLoadingAPI.TransactionPage.loadData,
    },
    {
      path: '/sale/:id/details',
      name: 'SaleDetailsPageRedirect',
      auth: true,
      authPage: 'LoginPage',
      component: props => <NamedRedirect name="SaleDetailsPage" params={{ id: props.params?.id }} />,
    },
    {
      path: '/listings',
      name: 'ManageListingsPage',
      auth: true,
      authPage: 'LoginPage',
      // XOLOLO Track A: "onboarding incompleto" — un seller nuevo (sin
      // listings todavía) que intenta gestionar su catálogo se manda
      // primero a terminar "Mi cuenta". Un seller establecido nunca
      // se toca. Ver src/components/RequireSellerOnboarding.
      component: props => (
        <RequireSellerOnboarding>
          <ManageListingsPage {...props} />
        </RequireSellerOnboarding>
      ),
      loadData: pageDataLoadingAPI.ManageListingsPage.loadData,
    },
    {
      path: '/account',
      name: 'AccountSettingsPage',
      auth: true,
      authPage: 'LoginPage',
      // XOLOLO: primer tab de "Mi cuenta" ahora es Datos personales
      // (antes redirigía a ContactDetailsPage).
      component: () => <NamedRedirect name="ProfileSettingsPage" />,
    },
    {
      path: '/account/contact-details',
      name: 'ContactDetailsPage',
      auth: true,
      authPage: 'LoginPage',
      component: ContactDetailsPage,
      loadData: pageDataLoadingAPI.ContactDetailsPage.loadData,
    },
    {
      path: '/account/change-password',
      name: 'PasswordChangePage',
      auth: true,
      authPage: 'LoginPage',
      component: PasswordChangePage,
    },
    {
      path: '/account/payments',
      name: 'StripePayoutPage',
      auth: true,
      authPage: 'LoginPage',
      component: StripePayoutPage,
      loadData: pageDataLoadingAPI.StripePayoutPage.loadData,
      prioritizeLibraryLoading: {
        stripe: true,
      },
    },
    {
      path: '/account/payments/:returnURLType',
      name: 'StripePayoutOnboardingPage',
      auth: true,
      authPage: 'LoginPage',
      component: StripePayoutPage,
      loadData: pageDataLoadingAPI.StripePayoutPage.loadData,
      prioritizeLibraryLoading: {
        stripe: true,
      },
    },
    {
      path: '/account/payment-methods',
      name: 'PaymentMethodsPage',
      auth: true,
      authPage: 'LoginPage',
      component: PaymentMethodsPage,
      loadData: pageDataLoadingAPI.PaymentMethodsPage.loadData,
      prioritizeLibraryLoading: {
        stripe: true,
      },
    },
    {
      path: '/account/manage',
      name: 'ManageAccountPage',
      auth: true,
      authPage: 'LoginPage',
      component: ManageAccountPage,
    },
    {
      // XOLOLO: dashboard del seller para editar su storefront (S5b)
      path: '/account/store',
      name: 'ManageStorePage',
      auth: true,
      authPage: 'LoginPage',
      component: ManageStorePage,
    },
    {
      // XOLOLO Track C: suscripción del seller (docs/SUBSCRIPTIONS_V1.md §3)
      path: '/account/subscription',
      name: 'SubscriptionPage',
      auth: true,
      authPage: 'LoginPage',
      component: SubscriptionPage,
    },
    {
      // XOLOLO Track B: documentos legales del seller (docs/SUBSCRIPTIONS_V1.md §2)
      path: '/account/legal-docs',
      name: 'LegalDocsPage',
      auth: true,
      authPage: 'LoginPage',
      component: LegalDocsPage,
    },
    {
      path: '/terms-of-service',
      name: 'TermsOfServicePage',
      component: TermsOfServicePage,
      loadData: pageDataLoadingAPI.TermsOfServicePage.loadData,
    },
    {
      path: '/privacy-policy',
      name: 'PrivacyPolicyPage',
      component: PrivacyPolicyPage,
      loadData: pageDataLoadingAPI.PrivacyPolicyPage.loadData,
    },
    {
      path: '/styleguide',
      name: 'Styleguide',
      ...authForPrivateMarketplace,
      component: StyleguidePage,
    },
    {
      path: '/styleguide/g/:group',
      name: 'StyleguideGroup',
      ...authForPrivateMarketplace,
      component: StyleguidePage,
    },
    {
      path: '/styleguide/c/:component',
      name: 'StyleguideComponent',
      ...authForPrivateMarketplace,
      component: StyleguidePage,
    },
    {
      path: '/styleguide/c/:component/:example',
      name: 'StyleguideComponentExample',
      ...authForPrivateMarketplace,
      component: StyleguidePage,
    },
    {
      path: '/styleguide/c/:component/:example/raw',
      name: 'StyleguideComponentExampleRaw',
      ...authForPrivateMarketplace,
      component: StyleguidePage,
      extraProps: { raw: true },
    },
    {
      path: '/no-:missingAccessRight',
      name: 'NoAccessPage',
      component: NoAccessPage,
    },
    {
      path: '/notfound',
      name: 'NotFoundPage',
      component: props => <NotFoundPage {...props} />,
    },

    // Do not change this path!
    //
    // The API expects that the application implements /reset-password endpoint
    {
      path: '/reset-password',
      name: 'PasswordResetPage',
      component: PasswordResetPage ,
    },

    // Do not change this path!
    //
    // The API expects that the application implements /verify-email endpoint
    {
      path: '/verify-email',
      name: 'EmailVerificationPage',
      auth: true,
      authPage: 'LoginPage',
      component: EmailVerificationPage,
      loadData: pageDataLoadingAPI.EmailVerificationPage.loadData,
    },
    // Do not change this path!
    //
    // The API expects that the application implements /preview endpoint
    {
      path: '/preview',
      name: 'PreviewResolverPage',
      component: PreviewResolverPage ,
    },
  ];
};

export default routeConfiguration;
