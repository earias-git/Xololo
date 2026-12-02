import React, { useState, useEffect } from 'react';
import { useCallback } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import classNames from 'classnames';

// Utils
import { FormattedMessage } from '../../util/reactIntl';
import { LISTING_STATE_CLOSED, propTypes } from '../../util/types';
import { OFFER, REQUEST } from '../../transactions/transaction';

// Global ducks (for Redux actions and thunks)
import { getMarketplaceEntities } from '../../ducks/marketplaceData.duck';
import { manageDisableScrolling, isScrollingDisabled } from '../../ducks/ui.duck';
import { initializeCardPaymentData } from '../../ducks/stripe.duck.js';

// Shared components
import {
  H2,
  H3,
  H4,
  Page,
  NamedLink,
  OrderPanel,
  LayoutSingleColumn,
  SectionText,
  AddToCartCta,
  ShareListingButton,
} from '../../components';

// Related components and modules
import TopbarContainer from '../TopbarContainer/TopbarContainer';
import FooterContainer from '../FooterContainer/FooterContainer';
import NotFoundPage from '../NotFoundPage/NotFoundPage';

import {
  sendInquiry,
  setInitialValues,
  fetchTimeSlots,
  fetchTransactionLineItems,
} from './ListingPage.duck';

import {
  LoadingPage,
  ErrorPage,
  handleContactUser,
  handleSubmitInquiry,
  handleNavigateToMakeOfferPage,
  handleNavigateToRequestQuotePage,
  handleSubmit,
  priceForSchemaMaybe,
  getDerivedRenderData,
} from './ListingPage.shared';
import Notifications from './Notifications/Notifications';
import SectionReviews from './SectionReviews';
import SectionAuthorMaybe from './SectionAuthorMaybe';
import WorkspaceBuyBlockedNotice from './WorkspaceBuyBlockedNotice';
import SectionMapMaybe from './SectionMapMaybe';
import SectionEventMaybe from './SectionEventMaybe';
import SectionEventAttendeesMaybe from './SectionEventAttendeesMaybe';
import SectionGallery from './SectionGallery';
import CustomListingFields from './CustomListingFields';
import SectionXololoAttributes from './SectionXololoAttributes';
// XOLOLO 2026-12-02 — ADR-008 PR 2: tabla de descuentos por volumen.
import SectionPricingTiers from './SectionPricingTiers';
import ListingPageAccessWrapper from './ListingPageAccessWrapper';
import VariantSelector from './VariantSelector';
import {
  isVariantMaster,
  getVariantAxes,
  getVariantValues,
  findSiblingBySelection,
  // XOLOLO LOCKED — ADR-003 Fase 3: foto por color (lectura pull del master)
  isFashionCategory,
  getColorImageIdForValue,
} from '../../util/variants';

import css from './ListingPage.module.css';

const MIN_LENGTH_FOR_LONG_WORDS_IN_TITLE = 16;

export const ListingPageComponent = props => {
  const [inquiryModalOpen, setInquiryModalOpen] = useState(
    props.inquiryModalOpenForListingId === props.params.id
  );
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // XOLOLO F3 Sprint 2: dispara listing.viewed una vez por sesión por
  // listing. Con source auto-detectado (referrer + utm_source). Fire-
  // and-forget — nunca bloquea render. El dedupe (sessionStorage)
  // evita spam si el seller ve su propio listing varias veces.
  const listingIdForTracking = props.params?.id;
  useEffect(() => {
    if (!listingIdForTracking) return;
    // eslint-disable-next-line global-require
    const { trackEvent, detectSource } = require('../../util/tracking');
    trackEvent('listing.viewed', {
      listingId: listingIdForTracking,
      source: detectSource(),
    });
  }, [listingIdForTracking]);

  const {
    isAuthenticated,
    currentUser,
    getListing,
    getOwnListing,
    intl,
    onManageDisableScrolling,
    params: rawParams,
    location,
    scrollingDisabled,
    showListingError,
    reviews = [],
    fetchReviewsError,
    sendInquiryInProgress,
    sendInquiryError,
    history,
    callSetInitialValues,
    onSendInquiry,
    onInitializeCardPaymentData,
    config,
    routeConfiguration,
    showOwnListingsOnly,
    ...restOfProps
  } = props;

  const derivedData = getDerivedRenderData({
    rawParams,
    getListing,
    getOwnListing,
    showOwnListingsOnly,
    currentUser,
    config,
    intl,
    location,
    longWordMinLength: MIN_LENGTH_FOR_LONG_WORDS_IN_TITLE,
    longWordClassName: css.longWord,
    payoutDetailsWarningClassName: css.payoutDetailsWarning,
  });
  const {
    listingConfig,
    listingId,
    isVariant,
    currentListing,
    listingSlug,
    params,
    listingPathParamType,
    listingTab,
    description,
    geolocation,
    price,
    title,
    publicData,
    metadata,
    richTitle,
    isOwnListing,
    isBuyingBlocked,
    isBlockedByWorkspace,
    showListingImage,
    showDescription,
    processType,
    ensuredAuthor,
    noPayoutDetailsSetWithOwnListing,
    payoutDetailsWarning,
    authorDisplayName,
    schemaTitle,
    facebookImages,
    twitterImages,
    schemaImages,
    productURL,
    availabilityMaybe,
    noIndexMaybe,
    hasInvalidListingData,
  } = derivedData;

  const topbar = <TopbarContainer />;

  // XOLOLO (variantes · PR 3 — fix 2026-11-09): TODOS los hooks DEBEN
  // llamarse antes de cualquier early return. Antes estaban después y
  // provocaba React #310 (hooks order mismatch) cuando currentListing
  // se cargaba async.
  const isMaster = isVariantMaster(currentListing);
  const variantSiblingIdsRaw = useSelector(state => state.ListingPage.variantSiblingIds || []);
  const siblingsFromStore = useSelector(state => {
    if (!isMaster || variantSiblingIdsRaw.length === 0) return [];
    const refs = variantSiblingIdsRaw.map(id => ({ id, type: 'listing' }));
    return getMarketplaceEntities(state, refs).filter(Boolean);
  });

  // XOLOLO LOCKED — ADR-003 Fase 3: si el listing actual es SIBLING,
  // buscar el master de su grupo en el store. El master viene del
  // fetchVariantSiblings disparado desde loadData. Lectura pull — no
  // mutamos el sibling ni el master.
  const groupListings = useSelector(state => {
    const ids = state.ListingPage.variantSiblingIds || [];
    if (ids.length === 0) return [];
    const refs = ids.map(id => ({ id, type: 'listing' }));
    return getMarketplaceEntities(state, refs).filter(Boolean);
  });
  const variantMaster = React.useMemo(() => {
    const currentPd = currentListing?.attributes?.publicData || {};
    if (!currentPd.variantGroupId) return null;
    if (currentPd.isVariantMaster === true) return currentListing;
    return (
      groupListings.find(
        l =>
          l?.attributes?.publicData?.variantGroupId === currentPd.variantGroupId &&
          l?.attributes?.publicData?.isVariantMaster === true
      ) || null
    );
  }, [currentListing, groupListings]);
  const [variantSelection, setVariantSelection] = useState(() =>
    isMaster ? getVariantValues(currentListing) : {}
  );
  const masterIdForEffect = isMaster ? currentListing?.id?.uuid : null;
  useEffect(() => {
    if (masterIdForEffect) {
      setVariantSelection(getVariantValues(currentListing));
    } else {
      setVariantSelection({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [masterIdForEffect]);

  if (showListingError && showListingError.status === 404) {
    // 404 listing not found
    return <NotFoundPage staticContext={props.staticContext} />;
  } else if (showListingError) {
    // Other error in fetching listing
    return <ErrorPage topbar={topbar} scrollingDisabled={scrollingDisabled} intl={intl} />;
  } else if (!currentListing.id) {
    // Still loading the listing
    return <LoadingPage topbar={topbar} scrollingDisabled={scrollingDisabled} intl={intl} />;
  }

  if (hasInvalidListingData) {
    // Listing should always contain listingType, transactionProcessAlias and unitType)
    return (
      <ErrorPage topbar={topbar} scrollingDisabled={scrollingDisabled} intl={intl} invalidListing />
    );
  }
  const unitType = publicData.unitType;
  const isNegotiation = processType === 'negotiation';

  // XOLOLO (variantes · PR 3): deriva valores NO-hook de la selección
  // de variantes. Los hooks ya se llamaron arriba (antes de early returns).
  const allSiblings = isMaster
    ? (() => {
        const hasMaster = siblingsFromStore.some(l => l.id?.uuid === currentListing.id?.uuid);
        return hasMaster ? siblingsFromStore : [currentListing, ...siblingsFromStore];
      })()
    : [];
  const masterAxes = isMaster ? getVariantAxes(currentListing) : [];
  const activeSibling = isMaster
    ? findSiblingBySelection(allSiblings, variantSelection) || currentListing
    : currentListing;
  const listingForOrderPanel = activeSibling;

  const commonParams = { params, history, routes: routeConfiguration };
  const onContactUser = handleContactUser({
    ...commonParams,
    currentUser,
    callSetInitialValues,
    setInitialValues, // from ListingPage.duck.js (set initial values for the listing page)
    location,
    setInquiryModalOpen,
  });
  // Note: this is for inquire transition to inquiry state in booking, purchase and negotiation processes.
  // Inquiry process is handled through handleSubmit.
  const onSubmitInquiry = handleSubmitInquiry({
    ...commonParams,
    getListing,
    onSendInquiry,
    setInquiryModalOpen,
  });

  const handleOrderSubmit = values => {
    const isCurrentlyClosed = currentListing.attributes.state === LISTING_STATE_CLOSED;
    if (isBuyingBlocked || isCurrentlyClosed) {
      window.scrollTo(0, 0);
    } else if (isNegotiation && unitType === REQUEST) {
      // This is to navigate to MakeOfferPage when InvokeNegotiationForm is submitted
      const onNavigateToMakeOfferPage = handleNavigateToMakeOfferPage({
        ...commonParams,
        getListing,
      });
      onNavigateToMakeOfferPage(values);
    } else if (isNegotiation && unitType === OFFER) {
      // This is to navigate to MakeOfferPage when InvokeNegotiationForm is submitted
      const onNavigateToRequestQuotePage = handleNavigateToRequestQuotePage({
        ...commonParams,
        getListing,
      });
      onNavigateToRequestQuotePage(values);
    } else {
      const onSubmit = handleSubmit({
        ...commonParams,
        currentUser,
        callSetInitialValues,
        getListing,
        onInitializeCardPaymentData,
      });
      onSubmit(values);
    }
  };

  return (
    <Page
      title={schemaTitle}
      scrollingDisabled={scrollingDisabled}
      author={authorDisplayName}
      description={description}
      facebookImages={facebookImages}
      twitterImages={twitterImages}
      {...noIndexMaybe}
      schema={{
        '@context': 'http://schema.org',
        '@type': 'Product',
        description: description,
        name: schemaTitle,
        image: schemaImages,
        offers: {
          '@type': 'Offer',
          url: productURL,
          ...priceForSchemaMaybe(price),
          ...availabilityMaybe,
        },
      }}
    >
      <LayoutSingleColumn className={css.pageRoot} topbar={topbar} footer={<FooterContainer />}>
        <div className={css.contentWrapperForProductLayout}>
          <div className={css.mainColumnForProductLayout}>
            <Notifications
              mounted={mounted}
              listing={currentListing}
              isOwnListing={isOwnListing}
              noPayoutDetailsSetWithOwnListing={noPayoutDetailsSetWithOwnListing}
              currentUser={currentUser}
              className={css.actionBarForProductLayout}
              editParams={{
                id: listingId.uuid,
                slug: listingSlug,
                type: listingPathParamType,
                tab: listingTab,
              }}
            />
            {showListingImage && (
              <SectionGallery
                listing={currentListing}
                variantPrefix={config.layout.listingImage.variantPrefix}
                /* XOLOLO LOCKED — ADR-004 Fase 3: siblings de
                   variantes no heredan imageIds del master
                   (Sharetribe los rechaza). Si el sibling no tiene
                   imágenes propias, usar las del master como base
                   de galería. */
                fallbackImages={!isMaster ? variantMaster?.images : undefined}
                /* XOLOLO LOCKED — ADR-003 Fase 3: foto por color.
                   Dos escenarios:
                   (a) El listing visible es SIBLING → el color viene
                       de currentListing.publicData.variantValues.color.
                   (b) El listing visible es MASTER → el color viene
                       de la selección interactiva del buyer
                       (variantSelection.color), que se sincroniza con
                       los chips del selector de variantes.
                   En ambos casos resolvemos el imageId desde el master
                   y lo pasamos a la galería para que se muestre primero.
                   Fallback silencioso en cualquier otro caso. */
                prependImage={(() => {
                  const flagOn =
                    process.env.REACT_APP_FEATURE_VARIANT_COLOR_IMAGES === 'true';
                  if (!flagOn) return null;
                  if (!variantMaster) return null;
                  if (!isFashionCategory(variantMaster)) return null;
                  const colorValue = isMaster
                    ? variantSelection?.color
                    : currentListing?.attributes?.publicData?.variantValues?.color;
                  if (!colorValue) return null;
                  const imageId = getColorImageIdForValue(variantMaster, colorValue);
                  if (!imageId) return null;
                  const masterImages = Array.isArray(variantMaster.images)
                    ? variantMaster.images
                    : [];
                  return (
                    masterImages.find(img => {
                      const uuid = img?.id?.uuid || img?.id;
                      return uuid === imageId;
                    }) || null
                  );
                })()}
              />
            )}
            <div
              className={showListingImage ? css.mobileHeading : css.noListingImageHeadingProduct}
            >
              {showListingImage ? (
                <H2 as="h1" className={css.orderPanelTitle}>
                  <FormattedMessage id="ListingPage.orderTitle" values={{ title: richTitle }} />
                </H2>
              ) : (
                <H3 as="h1" className={css.orderPanelTitle}>
                  <FormattedMessage id="ListingPage.orderTitle" values={{ title: richTitle }} />
                </H3>
              )}
            </div>
            {/* XOLOLO F3 Sprint 2B: botón compartir con tracking preciso
                por canal + UTMs en el link compartido. */}
            {currentListing?.id?.uuid ? (
              <div style={{ margin: '0 0 16px' }}>
                <ShareListingButton listingId={currentListing.id.uuid} listingTitle={title} />
              </div>
            ) : null}
            {/* XOLOLO: banner prominente para listings tipo Evento. Aparece
                ANTES de la descripción porque la fecha + lugar es lo primero
                que el buyer necesita saber. Se auto-oculta si !isEvent. */}
            <SectionEventMaybe
              publicData={publicData}
              currentStock={currentListing?.currentStock?.attributes?.quantity}
            />
            {/* XOLOLO: panel de asistentes para el seller dueño del evento.
                Se auto-oculta si !isEvent o !isOwnListing. */}
            <SectionEventAttendeesMaybe listing={currentListing} isOwner={isOwnListing} />
            {showDescription && <SectionText text={description} showAsIngress />}

            <CustomListingFields
              publicData={publicData}
              metadata={metadata}
              listingFieldConfigs={listingConfig.listingFields}
              categoryConfiguration={config.categoryConfiguration}
              intl={intl}
            />

            {/* XOLOLO 2026-11-10: características locales del catálogo
                (talla, color, material, género, temporada, etc.). Las
                de Console las muestra CustomListingFields arriba. */}
            <SectionXololoAttributes publicData={publicData} />

            <SectionMapMaybe
              geolocation={geolocation}
              publicData={publicData}
              listingId={currentListing.id}
              mapsConfig={config.maps}
            />
            <SectionReviews reviews={reviews} fetchReviewsError={fetchReviewsError} />
            <SectionAuthorMaybe
              title={title}
              listing={currentListing}
              authorDisplayName={authorDisplayName}
              onContactUser={onContactUser}
              isInquiryModalOpen={isAuthenticated && inquiryModalOpen}
              onCloseInquiryModal={() => setInquiryModalOpen(false)}
              sendInquiryError={sendInquiryError}
              sendInquiryInProgress={sendInquiryInProgress}
              onSubmitInquiry={onSubmitInquiry}
              currentUser={currentUser}
              isBuyingBlocked={isBuyingBlocked}
              onManageDisableScrolling={onManageDisableScrolling}
            />
          </div>
          <div className={css.orderColumnForProductLayout}>
            {/* XOLOLO: wrapper sticky que agrupa OrderPanel + AddToCartCta
                para que viajen juntos al scrollear y no se encimen. */}
            <div className={css.productOrderStickyWrap}>
              {isMaster && masterAxes.length > 0 ? (
                <VariantSelector
                  masterListing={currentListing}
                  siblings={allSiblings}
                  selection={variantSelection}
                  onChange={setVariantSelection}
                />
              ) : null}
              {/* XOLOLO 2026-12-02 — ADR-008 PR 2: tabla de descuentos por
                  volumen. Solo se muestra cuando el master listing tiene
                  publicData.pricingTiers.enabled. Lee desde el master
                  para que un sibling de variante vea los mismos tiers.
                  ADR-003/004: siblings heredan vía pull, NO se replica. */}
              <SectionPricingTiers
                pricingTiers={currentListing?.attributes?.publicData?.pricingTiers}
                basePrice={currentListing?.attributes?.price}
              />
              <OrderPanel
                className={classNames(css.productOrderPanel, {
                  [css.imagesEnabled]: showListingImage,
                })}
                listing={listingForOrderPanel}
                isOwnListing={isOwnListing}
                onSubmit={handleOrderSubmit}
                authorLink={
                  <NamedLink
                    className={css.authorNameLink}
                    name={isVariant ? 'ListingPageVariant' : 'ListingPage'}
                    params={params}
                    to={{ hash: '#author' }}
                  >
                    {authorDisplayName}
                  </NamedLink>
                }
                title={
                  <FormattedMessage id="ListingPage.orderTitle" values={{ title: richTitle }} />
                }
                titleDesktop={
                  <H4 as="h1" className={css.orderPanelTitle}>
                    <FormattedMessage id="ListingPage.orderTitle" values={{ title: richTitle }} />
                  </H4>
                }
                payoutDetailsWarning={payoutDetailsWarning}
                author={ensuredAuthor}
                onManageDisableScrolling={onManageDisableScrolling}
                onContactUser={onContactUser}
                {...restOfProps}
                validListingTypes={config.listing.listingTypes}
                marketplaceCurrency={config.currency}
                dayCountAvailableForBooking={config.stripe.dayCountAvailableForBooking}
                marketplaceName={config.marketplaceName}
                showListingImage={showListingImage}
              />
              {/* XOLOLO: Cart.2b — botón "Agregar al carrito" bajo el
                OrderPanel. Complementa el "Buy now" con la opción de
                consolidar múltiples productos del mismo seller en un
                solo envío (Cart.4 hará el checkout multi-item). Sin
                Cart.4 aún, se acumula en localStorage pero al comprar
                se cierra con transacción individual — se soluciona en
                Cart.5. */}
              {/* XOLOLO · E9: aviso explícito del bloqueo cuando el user
                está en modo colaborador. */}
              {isBlockedByWorkspace ? <WorkspaceBuyBlockedNotice /> : null}
              {!isBuyingBlocked ? (
                <AddToCartCta
                  listing={listingForOrderPanel}
                  author={ensuredAuthor}
                  imageUrl={
                    currentListing?.images?.[0]?.attributes?.variants?.['listing-card']?.url
                  }
                />
              ) : null}
            </div>
          </div>
        </div>
      </LayoutSingleColumn>
    </Page>
  );
};

/**
 * The ListingPage component with carousel layout.
 *
 * @component
 * @param {Object} props
 * @param {Object} props.params - The path params object
 * @param {string} props.params.id - The listing id
 * @param {string} props.params.slug - The listing slug
 * @param {LISTING_PAGE_DRAFT_VARIANT | LISTING_PAGE_PENDING_APPROVAL_VARIANT} props.params.variant - The listing variant
 * @param {Function} props.onManageDisableScrolling - The on manage disable scrolling function
 * @param {boolean} props.isAuthenticated - Whether the user is authenticated
 * @param {Function} props.getListing - The get listing function
 * @param {Function} props.getOwnListing - The get own listing function
 * @param {Object} props.currentUser - The current user
 * @param {boolean} props.scrollingDisabled - Whether scrolling is disabled
 * @param {string} props.inquiryModalOpenForListingId - The inquiry modal open for the specific listing id
 * @param {propTypes.error} props.showListingError - The show listing error
 * @param {Function} props.callSetInitialValues - The call page-specific setInitialValues function, which is given to this function as a parameter
 * @param {Array<propTypes.review>} props.reviews - The reviews
 * @param {propTypes.error} props.fetchReviewsError - The fetch reviews error
 * @param {Object<string, Object>} props.monthlyTimeSlots - The monthly time slots. E.g. { '2019-11': { timeSlots: [], fetchTimeSlotsInProgress: false, fetchTimeSlotsError: null } }
 * @param {Object<string, Object>} props.timeSlotsForDate - The time slots for date. E.g. { '2019-11-01': { timeSlots: [], fetchedAt: 1572566400000, fetchTimeSlotsError: null, fetchTimeSlotsInProgress: false } }
 * @param {boolean} props.sendInquiryInProgress - Whether the send inquiry is in progress
 * @param {propTypes.error} props.sendInquiryError - The send inquiry error
 * @param {Function} props.onSendInquiry - The on send inquiry function
 * @param {Function} props.onInitializeCardPaymentData - The on initialize card payment data function
 * @param {Function} props.onFetchTimeSlots - The on fetch time slots function
 * @param {Function} props.onFetchTransactionLineItems - The on fetch transaction line items function
 * @param {Array<propTypes.transactionLineItem>} props.lineItems - The line items
 * @param {boolean} props.fetchLineItemsInProgress - Whether the fetch line items is in progress
 * @param {propTypes.error} props.fetchLineItemsError - The fetch line items error
 * @returns {JSX.Element} listing page component
 */
const ListingPage = props => {
  const dispatch = useDispatch();
  const store = useStore();

  const { isAuthenticated } = useSelector(state => state.auth);
  const {
    showListingError,
    reviews,
    fetchReviewsError,
    monthlyTimeSlots,
    timeSlotsForDate,
    sendInquiryInProgress,
    sendInquiryError,
    lineItems,
    fetchLineItemsInProgress,
    fetchLineItemsError,
    inquiryModalOpenForListingId,
  } = useSelector(state => state.ListingPage);
  const currentUser = useSelector(state => state.user?.currentUser);
  const scrollingDisabled = useSelector(state => isScrollingDisabled(state));

  const getListing = useCallback(
    id => {
      const state = store.getState();
      const ref = { id, type: 'listing' };
      const listings = getMarketplaceEntities(state, [ref]);
      return listings.length === 1 ? listings[0] : null;
    },
    [store]
  );
  const getOwnListing = useCallback(
    id => {
      const state = store.getState();
      const ref = { id, type: 'ownListing' };
      const listings = getMarketplaceEntities(state, [ref]);
      return listings.length === 1 ? listings[0] : null;
    },
    [store]
  );

  const onManageDisableScrolling = useCallback(
    (componentId, disableScrolling) =>
      dispatch(manageDisableScrolling(componentId, disableScrolling)),
    [dispatch]
  );
  const callSetInitialValues = useCallback(
    (setInitialValuesFn, values, saveToSessionStorage) =>
      dispatch(setInitialValuesFn(values, saveToSessionStorage)),
    [dispatch]
  );
  const onFetchTransactionLineItems = useCallback(
    params => dispatch(fetchTransactionLineItems(params)),
    [dispatch]
  );
  const onSendInquiry = useCallback((listing, message) => dispatch(sendInquiry(listing, message)), [
    dispatch,
  ]);
  const onInitializeCardPaymentData = useCallback(() => dispatch(initializeCardPaymentData()), [
    dispatch,
  ]);
  const onFetchTimeSlots = useCallback(
    (listingId, start, end, timeZone, options) =>
      dispatch(fetchTimeSlots(listingId, start, end, timeZone, options)),
    [dispatch]
  );

  return (
    <ListingPageAccessWrapper
      {...props}
      PageComponent={ListingPageComponent}
      isAuthenticated={isAuthenticated}
      currentUser={currentUser}
      getListing={getListing}
      getOwnListing={getOwnListing}
      scrollingDisabled={scrollingDisabled}
      inquiryModalOpenForListingId={inquiryModalOpenForListingId}
      showListingError={showListingError}
      reviews={reviews}
      fetchReviewsError={fetchReviewsError}
      monthlyTimeSlots={monthlyTimeSlots}
      timeSlotsForDate={timeSlotsForDate}
      lineItems={lineItems}
      fetchLineItemsInProgress={fetchLineItemsInProgress}
      fetchLineItemsError={fetchLineItemsError}
      sendInquiryInProgress={sendInquiryInProgress}
      sendInquiryError={sendInquiryError}
      onManageDisableScrolling={onManageDisableScrolling}
      callSetInitialValues={callSetInitialValues}
      onFetchTransactionLineItems={onFetchTransactionLineItems}
      onSendInquiry={onSendInquiry}
      onInitializeCardPaymentData={onInitializeCardPaymentData}
      onFetchTimeSlots={onFetchTimeSlots}
    />
  );
};

export default ListingPage;
