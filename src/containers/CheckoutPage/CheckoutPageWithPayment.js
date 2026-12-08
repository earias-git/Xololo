import React, { useState } from 'react';

// Import contexts and util modules
import { FormattedMessage, intlShape } from '../../util/reactIntl';
import { pathByRouteName } from '../../util/routes';
import {
  isValidCurrencyForTransactionProcess,
  pickTransactionFieldsData,
} from '../../util/fieldHelpers.js';
import { propTypes } from '../../util/types';
import { ensureTransaction } from '../../util/data';
import { createSlug } from '../../util/urlHelpers';
import { isTransactionInitiateListingNotFoundError } from '../../util/errors';
import {
  getProcess,
  isBookingProcessAlias,
  resolveLatestProcessName,
  BOOKING_PROCESS_NAME,
  NEGOTIATION_PROCESS_NAME,
  PURCHASE_PROCESS_NAME,
} from '../../transactions/transaction';

// Import shared components
import {
  H3,
  H4,
  NamedLink,
  OrderBreakdown,
  Page,
  TopbarSimplified,
  SellerBrandFrame,
} from '../../components';

import {
  bookingDatesMaybe,
  getBillingDetails,
  getFormattedTotalPrice,
  getShippingDetailsMaybe,
  getTransactionTypeData,
  hasDefaultPaymentMethod,
  hasPaymentExpired,
  hasTransactionPassedPendingPayment,
  processCheckoutWithPayment,
  setOrderPageInitialValues,
} from './CheckoutPageTransactionHelpers.js';
import { clearSellerCart, removeItem } from '../../ducks/cart.duck';
import { getShippingMethodsFromListing } from '../../util/xololoShippingMethods';
import { formatMoney } from '../../util/currency';
import { types as sdkTypes } from '../../util/sdkLoader';

import { getErrorMessages } from './ErrorMessages';

import StripePaymentForm from './StripePaymentForm/StripePaymentForm';
import DetailsSideCard from './DetailsSideCard';
import MobileListingImage from './MobileListingImage';
import MobileOrderBreakdown from './MobileOrderBreakdown';

import css from './CheckoutPage.module.css';

// Stripe PaymentIntent statuses, where user actions are already completed
// https://stripe.com/docs/payments/payment-intents/status
const STRIPE_PI_USER_ACTIONS_DONE_STATUSES = ['processing', 'requires_capture', 'succeeded'];

// Payment charge options
const ONETIME_PAYMENT = 'ONETIME_PAYMENT';
const PAY_AND_SAVE_FOR_LATER_USE = 'PAY_AND_SAVE_FOR_LATER_USE';
const USE_SAVED_CARD = 'USE_SAVED_CARD';

const paymentFlow = (selectedPaymentMethod, saveAfterOnetimePayment) => {
  // Payment mode could be 'replaceCard', but without explicit saveAfterOnetimePayment flag,
  // we'll handle it as one-time payment
  return selectedPaymentMethod === 'defaultCard'
    ? USE_SAVED_CARD
    : saveAfterOnetimePayment
    ? PAY_AND_SAVE_FOR_LATER_USE
    : ONETIME_PAYMENT;
};

const capitalizeString = s => `${s.charAt(0).toUpperCase()}${s.substr(1)}`;

/**
 * Prefix the properties of the chosen price variant as first level properties for the protected data of the transaction
 *
 * @example
 * const priceVariant = {
 *   name: 'something',
 * }
 *
 * will be returned as:
 * const priceVariant = {
 *   priceVariantName: 'something',
 * }
 *
 * @param {Object} priceVariant - The price variant object
 * @returns {Object} The price variant object with the properties prefixed with priceVariant*
 */
const prefixPriceVariantProperties = priceVariant => {
  if (!priceVariant) {
    return {};
  }

  const entries = Object.entries(priceVariant).map(([key, value]) => {
    return [`priceVariant${capitalizeString(key)}`, value];
  });
  return Object.fromEntries(entries);
};

/**
 * Construct orderParams object using pageData from session storage, shipping details, and optional payment params.
 * Note: This is used for both speculate transition and real transition
 *       - Speculate transition is called, when the the component is mounted. It's used to test if the data can go through the API validation
 *       - Real transition is made, when the user submits the StripePaymentForm.
 *
 * @param {Object} pageData data that's saved to session storage.
 * @param {Object} shippingDetails shipping address if applicable.
 * @param {Object} optionalPaymentParams (E.g. paymentMethod or setupPaymentMethodForSaving)
 * @param {Object} config app-wide configs. This contains hosted configs too.
 * @returns orderParams.
 */
const getOrderParams = (
  pageData,
  shippingDetails,
  optionalPaymentParams,
  config,
  transactionFieldProtectedData,
  customerDefaultMessage,
  // XOLOLO: rate seleccionado en el form del checkout (widget
  // ShippingRateSelector). Se propaga hasta orderData server-side para
  // calcular el shipping fee dinámicamente (Skydropx).
  selectedShippingRate,
  shippingQuotationId,
  // XOLOLO Envíos v2: uno de los 3 métodos ('pickup'|'localDelivery'|'freight').
  selectedShippingMethod
) => {
  const quantity = pageData.orderData?.quantity;
  const quantityMaybe = quantity ? { quantity } : {};
  const seats = pageData.orderData?.seats;
  const seatsMaybe = seats ? { seats } : {};
  const deliveryMethod = pageData.orderData?.deliveryMethod;
  const deliveryMethodMaybe = deliveryMethod ? { deliveryMethod } : {};
  // XOLOLO: el rate + id de cotización viajan a orderParams como top-level
  // para que CheckoutPage.duck.js los pueda mover a `orderData` (parámetro
  // que llega al server como snapshot de la intención del cliente).
  const selectedShippingRateMaybe = selectedShippingRate ? { selectedShippingRate } : {};
  const shippingQuotationIdMaybe = shippingQuotationId ? { shippingQuotationId } : {};
  // XOLOLO Envíos v2: si el caller no pasó explícitamente
  // selectedShippingMethod, caemos al que venga en pageData.orderData
  // (viene desde CartPage.doCheckout o desde el OrderPanel del
  // ListingPage). Sin este fallback, el INITIAL speculate iba con
  // selectedShippingMethod=undefined y el server defaulteaba a pickup
  // (=$0 envío), aunque el buyer hubiera elegido localDelivery/skydropx.
  const effectiveShippingMethod =
    selectedShippingMethod || pageData?.orderData?.selectedShippingMethod || null;
  const selectedShippingMethodMaybe = effectiveShippingMethod
    ? { selectedShippingMethod: effectiveShippingMethod }
    : {};
  // XOLOLO Cart.5: additionalCartItems se guarda en pageData.orderData
  // desde CartPage.handleCheckout. Aquí solo lo propagamos a orderParams.
  const additionalCartItems = pageData.orderData?.additionalCartItems;
  const additionalCartItemsMaybe =
    Array.isArray(additionalCartItems) && additionalCartItems.length > 0
      ? { additionalCartItems }
      : {};
  // XOLOLO 2026-12-08 — Enviar Presupuesto PR 4: cuando el buyer llega a
  // /l/.../checkout?quote=TOKEN desde la hoja membretada, el token se lee
  // del URL y viaja a server; ahí se recomputa el descuento (nunca
  // confiar en el cliente).
  const quoteTokenFromUrl =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('quote')
      : null;
  const xololoQuoteToken = quoteTokenFromUrl || pageData.orderData?.xololoQuoteToken || null;
  const xololoQuoteTokenMaybe = xololoQuoteToken ? { xololoQuoteToken } : {};
  const { listingType, unitType, priceVariants } = pageData?.listing?.attributes?.publicData || {};

  // price variant data for fixed duration bookings
  const priceVariantName = pageData.orderData?.priceVariantName;
  const priceVariantNameMaybe = priceVariantName ? { priceVariantName } : {};
  const priceVariant = priceVariants?.find(pv => pv.name === priceVariantName);
  const priceVariantMaybe = priceVariant ? prefixPriceVariantProperties(priceVariant) : {};

  const customerDefaultMessageMaybe = customerDefaultMessage ? { customerDefaultMessage } : {};

  const protectedDataMaybe = {
    protectedData: {
      ...getTransactionTypeData(listingType, unitType, config),
      ...deliveryMethodMaybe,
      ...shippingDetails,
      ...priceVariantMaybe,
      ...transactionFieldProtectedData,
      ...customerDefaultMessageMaybe,
    },
  };

  // Note: Avoid misinterpreting the following logic as allowing arbitrary mixing of `quantity` and `seats`.
  // You can only pass either quantity OR seats and units to the orderParams object
  // Quantity represents the total booked units for the line item (e.g. days, hours).
  // When quantity is not passed, we pass seats and units.
  // If `bookingDatesMaybe` is provided, it determines `units`, and `seats` defaults to 1
  // (implying quantity = units)

  // These are the order parameters for the first payment-related transition
  // which is either initiate-transition or initiate-transition-after-enquiry
  const orderParams = {
    listingId: pageData?.listing?.id,
    ...deliveryMethodMaybe,
    ...quantityMaybe,
    ...seatsMaybe,
    ...bookingDatesMaybe(pageData.orderData?.bookingDates),
    ...priceVariantNameMaybe,
    ...selectedShippingRateMaybe,
    ...shippingQuotationIdMaybe,
    ...selectedShippingMethodMaybe,
    ...additionalCartItemsMaybe,
    ...xololoQuoteTokenMaybe,
    ...protectedDataMaybe,
    ...optionalPaymentParams,
  };
  return orderParams;
};

const fetchSpeculatedTransactionIfNeeded = (orderParams, pageData, fetchSpeculatedTransaction) => {
  const tx = pageData ? pageData.transaction : null;
  const pageDataListing = pageData.listing;
  const processName =
    tx?.attributes?.processName ||
    pageDataListing?.attributes?.publicData?.transactionProcessAlias?.split('/')[0];
  const process = processName ? getProcess(processName) : null;

  // If transaction has passed payment-pending state, speculated tx is not needed.
  const shouldFetchSpeculatedTransaction =
    !!pageData?.listing?.id &&
    !!pageData.orderData &&
    !!process &&
    !hasTransactionPassedPendingPayment(tx, process);

  if (shouldFetchSpeculatedTransaction) {
    const processAlias = pageData.listing.attributes.publicData?.transactionProcessAlias;
    const transactionId = tx ? tx.id : null;
    const isInquiryInPaymentProcess =
      tx?.attributes?.lastTransition === process.transitions.INQUIRE;
    const resolvedProcessName = resolveLatestProcessName(processName);
    const isOfferPendingInNegotiationProcess =
      resolvedProcessName === NEGOTIATION_PROCESS_NAME &&
      tx.attributes.state === `state/${process.states.OFFER_PENDING}`;

    const requestTransition = isInquiryInPaymentProcess
      ? process.transitions.REQUEST_PAYMENT_AFTER_INQUIRY
      : isOfferPendingInNegotiationProcess
      ? process.transitions.REQUEST_PAYMENT_TO_ACCEPT_OFFER
      : process.transitions.REQUEST_PAYMENT;
    const isPrivileged = process.isPrivileged(requestTransition);

    fetchSpeculatedTransaction(
      orderParams,
      processAlias,
      transactionId,
      requestTransition,
      isPrivileged
    );
  }
};

/**
 * Load initial data for the page
 *
 * Since the data for the checkout is not passed in the URL (there
 * might be lots of options in the future), we must pass in the data
 * some other way. Currently the ListingPage sets the initial data
 * for the CheckoutPage's Redux store.
 *
 * For some cases (e.g. a refresh in the CheckoutPage), the Redux
 * store is empty. To handle that case, we store the received data
 * to window.sessionStorage and read it from there if no props from
 * the store exist.
 *
 * This function also sets of fetching the speculative transaction
 * based on this initial data.
 */
export const loadInitialDataForStripePayments = ({
  pageData,
  fetchSpeculatedTransaction,
  fetchStripeCustomer,
  config,
}) => {
  // Fetch currentUser with stripeCustomer entity
  // Note: since there's need for data loading in "componentWillMount" function,
  //       this is added here instead of loadData static function.
  fetchStripeCustomer();

  // Fetch speculated transaction for showing price in order breakdown
  // NOTE: if unit type is line-item/item, quantity needs to be added.
  // The way to pass it to checkout page is through pageData.orderData
  const shippingDetails = {};
  const optionalPaymentParams = {};
  const orderParams = getOrderParams(pageData, shippingDetails, optionalPaymentParams, config);

  fetchSpeculatedTransactionIfNeeded(orderParams, pageData, fetchSpeculatedTransaction);
};

const handleSubmit = (values, process, props, stripe, submitting, setSubmitting) => {
  if (submitting) {
    return;
  }
  setSubmitting(true);

  const {
    history,
    config,
    routeConfiguration,
    speculatedTransaction,
    currentUser,
    stripeCustomerFetched,
    paymentIntent,
    dispatch,
    onInitiateOrder,
    onConfirmCardPayment,
    onConfirmPayment,
    onSavePaymentMethod,
    onSubmitCallback,
    pageData,
    setPageData,
    sessionStorageKey,
    transactionFieldConfigs = [],
  } = props;
  const { card, message, paymentMethod: selectedPaymentMethod, formValues } = values;
  const { saveAfterOnetimePayment: saveAfterOnetimePaymentRaw } = formValues;

  const transactionFieldsProtectedData = {
    ...pickTransactionFieldsData(formValues, 'protected', true, transactionFieldConfigs),
  };

  const saveAfterOnetimePayment =
    Array.isArray(saveAfterOnetimePaymentRaw) && saveAfterOnetimePaymentRaw.length > 0;
  const selectedPaymentFlow = paymentFlow(selectedPaymentMethod, saveAfterOnetimePayment);
  const hasDefaultPaymentMethodSaved = hasDefaultPaymentMethod(stripeCustomerFetched, currentUser);
  const stripePaymentMethodId = hasDefaultPaymentMethodSaved
    ? currentUser?.stripeCustomer?.defaultPaymentMethod?.attributes?.stripePaymentMethodId
    : null;

  // If paymentIntent status is not waiting user action,
  // confirmCardPayment has been called previously.
  const hasPaymentIntentUserActionsDone =
    paymentIntent && STRIPE_PI_USER_ACTIONS_DONE_STATUSES.includes(paymentIntent.status);

  const requestPaymentParams = {
    pageData,
    speculatedTransaction,
    stripe,
    card,
    billingDetails: getBillingDetails(formValues, currentUser),
    paymentIntent,
    hasPaymentIntentUserActionsDone,
    stripePaymentMethodId,
    process,
    onInitiateOrder,
    onConfirmCardPayment,
    onConfirmPayment,
    onSavePaymentMethod,
    sessionStorageKey,
    stripeCustomer: currentUser?.stripeCustomer,
    isPaymentFlowUseSavedCard: selectedPaymentFlow === USE_SAVED_CARD,
    isPaymentFlowPayAndSaveCard: selectedPaymentFlow === PAY_AND_SAVE_FOR_LATER_USE,
    setPageData,
  };

  const shippingDetails = getShippingDetailsMaybe(formValues);
  // Note: optionalPaymentParams contains Stripe paymentMethod,
  // but that can also be passed on Step 2
  // stripe.confirmCardPayment(stripe, { payment_method: stripePaymentMethodId })
  const optionalPaymentParams =
    selectedPaymentFlow === USE_SAVED_CARD && hasDefaultPaymentMethodSaved
      ? { paymentMethod: stripePaymentMethodId }
      : selectedPaymentFlow === PAY_AND_SAVE_FOR_LATER_USE
      ? { setupPaymentMethodForSaving: true }
      : {};

  // These are the order parameters for the first payment-related transition
  // which is either initiate-transition or initiate-transition-after-enquiry
  // XOLOLO: extraer el rate seleccionado del form (widget ShippingRateSelector).
  // Si el listing no es carrier, este campo será undefined y no se propaga.
  const selectedShippingRate = formValues?.selectedShippingRate;
  const shippingQuotationId = formValues?.shippingQuotationId;
  // XOLOLO Envíos v2: método elegido por el buyer entre los que el
  // seller habilitó en publicData.xololoShippingMethods.
  const selectedShippingMethod = formValues?.selectedShippingMethod;

  const orderParams = getOrderParams(
    pageData,
    shippingDetails,
    optionalPaymentParams,
    config,
    transactionFieldsProtectedData,
    message,
    selectedShippingRate,
    shippingQuotationId,
    selectedShippingMethod
  );

  // There are multiple XHR calls that needs to be made against Stripe API and Sharetribe Marketplace API on checkout with payments
  processCheckoutWithPayment(orderParams, requestPaymentParams)
    .then(response => {
      const { orderId, paymentMethodSaved } = response;
      setSubmitting(false);

      // XOLOLO Envíos v2 (grupos): pago confirmado → quitar SÓLO los
      // items que se pagaron en esta orden. Antes clarábamos TODO el
      // carrito del seller (bug 2b original), pero en el modelo de
      // grupos por compatibilidad eso destruía los productos de otros
      // grupos aún no pagados — el buyer los perdía y tenía que
      // re-agregarlos. Ahora removemos sólo los IDs que iban en esta
      // transacción (primary + additionalCartItems). Si por alguna
      // razón no hay lista de IDs (ej. flujo legacy sin grupos),
      // caemos al comportamiento viejo de clearSellerCart.
      const primarySellerId = pageData?.listing?.author?.id?.uuid;
      const paidListingIds = [
        pageData?.listing?.id?.uuid,
        ...(pageData?.orderData?.additionalCartItems || []).map(x => x?.listingId).filter(Boolean),
      ].filter(Boolean);
      if (primarySellerId) {
        try {
          if (paidListingIds.length > 0) {
            paidListingIds.forEach(listingId => {
              dispatch(removeItem({ sellerId: primarySellerId, listingId }));
            });
          } else {
            dispatch(clearSellerCart({ sellerId: primarySellerId }));
          }
        } catch (e) {
          // eslint-disable-next-line no-console
          console.warn('[checkout] limpiar cart post-pago falló:', e?.message);
        }
      }

      const orderDetailsPath = pathByRouteName('OrderDetailsPage', routeConfiguration, {
        id: orderId.uuid,
      });
      const initialValues = {
        savePaymentMethodFailed: !paymentMethodSaved,
      };

      setOrderPageInitialValues(initialValues, routeConfiguration, dispatch);
      onSubmitCallback();
      history.push(orderDetailsPath);
    })
    .catch(err => {
      console.error(err);
      setSubmitting(false);
    });
};

const onStripeInitialized = (stripe, process, props) => {
  const { paymentIntent, onRetrievePaymentIntent, pageData } = props;
  const tx = pageData?.transaction || null;

  // We need to get up to date PI, if payment is pending but it's not expired.
  const shouldFetchPaymentIntent =
    stripe &&
    !paymentIntent &&
    tx?.id &&
    process?.getState(tx) === process?.states.PENDING_PAYMENT &&
    !hasPaymentExpired(tx, process);

  if (shouldFetchPaymentIntent) {
    const { stripePaymentIntentClientSecret } =
      tx.attributes.protectedData?.stripePaymentIntents?.default || {};

    // Fetch up to date PaymentIntent from Stripe
    onRetrievePaymentIntent({ stripe, stripePaymentIntentClientSecret });
  }
};

/**
 * A component that renders the checkout page with payment.
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.scrollingDisabled - Whether the page should scroll
 * @param {string} props.speculateTransactionError - The error message for the speculate transaction
 * @param {propTypes.transaction} props.speculatedTransaction - The speculated transaction
 * @param {boolean} props.isClockInSync - Whether the clock is in sync
 * @param {string} props.initiateOrderError - The error message for the initiate order
 * @param {string} props.confirmPaymentError - The error message for the confirm payment
 * @param {intlShape} props.intl - The intl object
 * @param {propTypes.currentUser} props.currentUser - The current user
 * @param {string} props.confirmCardPaymentError - The error message for the confirm card payment
 * @param {propTypes.paymentIntent} props.paymentIntent - The Stripe's payment intent
 * @param {boolean} props.stripeCustomerFetched - Whether the stripe customer has been fetched
 * @param {Object} props.pageData - The page data
 * @param {propTypes.listing} props.pageData.listing - The listing entity
 * @param {boolean} props.showListingImage - A boolean indicating whether images are enabled with this listing type
 * @param {propTypes.transaction} props.pageData.transaction - The transaction entity
 * @param {Object} props.pageData.orderData - The order data
 * @param {string} props.processName - The process name
 * @param {string} props.listingTitle - The listing title
 * @param {string} props.title - The title
 * @param {Function} props.onInitiateOrder - The function to initiate the order
 * @param {Function} props.onConfirmCardPayment - The function to confirm the card payment
 * @param {Function} props.onConfirmPayment - The function to confirm the payment after Stripe call is made
 * @param {Function} props.onSavePaymentMethod - The function to save the payment method for later use
 * @param {Function} props.onSubmitCallback - The function to submit the callback
 * @param {propTypes.error} props.initiateOrderError - The error message for the initiate order
 * @param {propTypes.error} props.confirmPaymentError - The error message for the confirm payment
 * @param {propTypes.error} props.confirmCardPaymentError - The error message for the confirm card payment
 * @param {propTypes.paymentIntent} props.paymentIntent - The Stripe's payment intent
 * @param {boolean} props.stripeCustomerFetched - Whether the stripe customer has been fetched
 * @param {Object} props.config - The config
 * @param {Object} props.routeConfiguration - The route configuration
 * @param {Object} props.history - The history object
 * @param {Object} props.history.push - The push state function of the history object
 * @returns {JSX.Element}
 */
export const CheckoutPageWithPayment = props => {
  const [submitting, setSubmitting] = useState(false);
  // Initialized stripe library is saved to state - if it's needed at some point here too.
  const [stripe, setStripe] = useState(null);
  // XOLOLO Envíos v2: gate del checkout cuando el buyer eligió
  // localDelivery pero su dirección queda fuera de la cobertura del
  // listing. StripePaymentForm calcula el flag y lo empuja acá vía
  // onLocalDeliveryCoverageChange. `true` (default) = no bloquear.
  const [localDeliveryCovered, setLocalDeliveryCovered] = useState(true);
  // XOLOLO Envíos v2: la selección vive en el PADRE (EnhancedCheckoutPage)
  // porque este componente se desmonta durante speculateTransactionInProgress
  // y perdería useState local. Ver comentario en CheckoutPage.js:70.
  const xoloSelectedMethod = props.xoloSelectedMethod;
  const setXoloSelectedMethod = props.setXoloSelectedMethod;

  const {
    scrollingDisabled,
    speculateTransactionError,
    speculatedTransaction: speculatedTransactionMaybe,
    isClockInSync,
    initiateOrderError,
    confirmPaymentError,
    intl,
    currentUser,
    confirmCardPaymentError,
    showListingImage,
    paymentIntent,
    retrievePaymentIntentError,
    stripeCustomerFetched,
    pageData,
    processName,
    listingTitle,
    title,
    transactionFieldConfigs = [],
    showTransactionFields,
    config,
    // XOLOLO Envíos v2: para re-speculate cuando el buyer cambia el
    // método de envío (así el breakdown se actualiza al instante).
    fetchSpeculatedTransaction,
  } = props;

  // Since the listing data is already given from the ListingPage
  // and stored to handle refreshes, it might not have the possible
  // deleted or closed information in it. If the transaction
  // initiate or the speculative initiate fail due to the listing
  // being deleted or closed, we should dig the information from the
  // errors and not the listing data.
  const listingNotFound =
    isTransactionInitiateListingNotFoundError(speculateTransactionError) ||
    isTransactionInitiateListingNotFoundError(initiateOrderError);

  const { listing, transaction, orderData } = pageData;
  const existingTransaction = ensureTransaction(transaction);
  const speculatedTransaction = ensureTransaction(speculatedTransactionMaybe, {}, null);

  // If existing transaction has line-items, it has gone through one of the request-payment transitions.
  // Otherwise, we try to rely on speculatedTransaction for order breakdown data.
  const tx =
    existingTransaction?.attributes?.lineItems?.length > 0
      ? existingTransaction
      : speculatedTransaction;
  const timeZone = listing?.attributes?.availabilityPlan?.timezone;
  const transactionProcessAlias = listing?.attributes?.publicData?.transactionProcessAlias;
  const priceVariantName = tx.attributes.protectedData?.priceVariantName;

  const txBookingMaybe = tx?.booking?.id ? { booking: tx.booking, timeZone } : {};

  // Show breakdown only when (speculated?) transaction is loaded
  // (i.e. it has an id and lineItems)
  // XOLOLO Cart.5: títulos de items para el breakdown (primary + adicionales).
  // El orden debe empatar con el orden de los `line-item/item` en la
  // transacción — el server los emite en el mismo orden en que llegan
  // aquí (primary primero, luego additionalCartItems).
  // Sólo pasamos itemTitles cuando hay items adicionales — con un
  // único item, LineItemBasePriceMaybe cambiaría a "título + unitPrice
  // × qty" por recibir `title`, lo cual duplica info del header y
  // rompe tests que esperan la etiqueta estándar "Precio por artículo"
  // (OrderBreakdown.baseUnitQuantity).
  const additionalCartItemsForBreakdown = pageData?.orderData?.additionalCartItems || [];
  const itemTitles =
    additionalCartItemsForBreakdown.length > 0
      ? [
          pageData?.listing?.attributes?.title || null,
          ...additionalCartItemsForBreakdown.map(x => x?.title || null),
        ]
      : null;

  // XOLOLO Cart.C2-foto: items adicionales para mostrar en la sidebar
  // del checkout (miniaturas + título + cantidad). El title y el image
  // los pasa la CartPage al construir el initialValues del checkout
  // (ver src/containers/CartPage/CartPage.js).
  const additionalItemsForSidebar = additionalCartItemsForBreakdown.map(x => ({
    title: x?.title || null,
    imageUrl: x?.image || null,
    quantity: x?.quantity || 1,
  }));

  const breakdown =
    tx.id && tx.attributes.lineItems?.length > 0 ? (
      <OrderBreakdown
        className={css.orderBreakdown}
        userRole="customer"
        transaction={tx}
        {...txBookingMaybe}
        currency={config.currency}
        marketplaceName={config.marketplaceName}
        itemTitles={itemTitles}
      />
    ) : null;

  const totalPrice =
    tx?.attributes?.lineItems?.length > 0 ? getFormattedTotalPrice(tx, intl) : null;

  const process = processName ? getProcess(processName) : null;
  const transitions = process.transitions;
  const isPaymentExpired = hasPaymentExpired(existingTransaction, process, isClockInSync);

  // Allow showing page when currentUser is still being downloaded,
  // but show payment form only when user info is loaded.
  const showPaymentForm = !!(
    currentUser &&
    !listingNotFound &&
    !initiateOrderError &&
    !speculateTransactionError &&
    !retrievePaymentIntentError &&
    !isPaymentExpired
  );

  const firstImage = listing?.images?.length > 0 ? listing.images[0] : null;

  // XOLOLO Envíos v2: métodos habilitados por el seller en el primary
  // listing + formateador de moneda para el selector. Ver
  // src/components/XololoShippingMethodSelector/.
  const xoloMethodsForCheckout = pageData?.listing
    ? getShippingMethodsFromListing(pageData.listing)
    : null;
  const xoloCurrencyForFormatter =
    pageData?.listing?.attributes?.price?.currency || config.currency;
  const xoloCurrencyFormatter = subunits => {
    const n = Number(subunits) || 0;
    if (n === 0) return 'Gratis';
    try {
      return formatMoney(intl, new sdkTypes.Money(Math.round(n), xoloCurrencyForFormatter));
    } catch (e) {
      return `$${(n / 100).toFixed(2)}`;
    }
  };

  const listingLink = (
    <NamedLink
      name="ListingPage"
      params={{ id: listing?.id?.uuid, slug: createSlug(listingTitle) }}
    >
      <FormattedMessage id="CheckoutPage.errorlistingLinkText" />
    </NamedLink>
  );

  const errorMessages = getErrorMessages(
    listingNotFound,
    initiateOrderError,
    isPaymentExpired,
    retrievePaymentIntentError,
    speculateTransactionError,
    listingLink
  );

  const isBooking = processName === BOOKING_PROCESS_NAME;
  const isPurchase = processName === PURCHASE_PROCESS_NAME;
  const isNegotiation = processName === NEGOTIATION_PROCESS_NAME;

  const txTransitions = existingTransaction?.attributes?.transitions || [];
  const hasInquireTransition = txTransitions.find(tr => tr.transition === transitions.INQUIRE);
  const showInitialMessageInput = !hasInquireTransition && !isNegotiation;

  // Get first and last name of the current user and use it in the StripePaymentForm to autofill the name field
  const userName = currentUser?.attributes?.profile
    ? `${currentUser.attributes.profile.firstName} ${currentUser.attributes.profile.lastName}`
    : null;

  // If paymentIntent status is not waiting user action,
  // confirmCardPayment has been called previously.
  const hasPaymentIntentUserActionsDone =
    paymentIntent && STRIPE_PI_USER_ACTIONS_DONE_STATUSES.includes(paymentIntent.status);

  // If your marketplace works mostly in one country you can use initial values to select country automatically
  // e.g. {country: 'FI'}

  // XOLOLO Envíos v2: default para pre-seleccionar visualmente el
  // primer método habilitado (matching el default server-side de
  // lineItems.js). NO va en initialValues del form — si el default
  // cambia entre renders y FinalForm reinicializa, se pierde la
  // selección del buyer. En su lugar se pasa como prop suelto al
  // XololoShippingMethodSelector que decide qué radio marcar.
  const xoloDefaultMethod = xoloMethodsForCheckout
    ? xoloMethodsForCheckout.pickup?.enabled
      ? 'pickup'
      : xoloMethodsForCheckout.localDelivery?.enabled
      ? 'localDelivery'
      : xoloMethodsForCheckout.skydropxCarrier?.enabled
      ? 'skydropxCarrier'
      : xoloMethodsForCheckout.freight?.enabled
      ? 'freight'
      : null
    : null;
  const initialValuesForStripePayment = { name: userName, recipientName: userName };
  const askShippingDetails =
    orderData?.deliveryMethod === 'shipping' &&
    !hasTransactionPassedPendingPayment(existingTransaction, process);

  const showPickUpLocation = isPurchase && orderData?.deliveryMethod === 'pickup';

  // XOLOLO: para pickup el buyer necesita saber a DÓNDE recoger. El
  // publicData.location del listing suele venir vacío (no es su propósito);
  // la dirección real vive en el profile del seller en pickupAddress →
  // commercialAddress → legalAddress (ver ManageStoreForm). Preferimos esa
  // cadena de fallback y la convertimos al shape {address, building} que
  // consume LocationOrShippingDetails.
  const buildAddressString = a => {
    if (!a || typeof a !== 'object') return null;
    const parts = [a.street, a.exterior, a.interior, a.colonia, a.city, a.state, a.postalCode]
      .filter(Boolean)
      .map(String)
      .map(s => s.trim())
      .filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  };
  const sellerPd = listing?.author?.attributes?.profile?.publicData || {};
  const sellerPickupAddressStr =
    buildAddressString(sellerPd.pickupAddress) ||
    buildAddressString(sellerPd.commercialAddress) ||
    buildAddressString(sellerPd.legalAddress) ||
    null;
  const listingLocation =
    showPickUpLocation && sellerPickupAddressStr
      ? { address: sellerPickupAddressStr }
      : listing?.attributes?.publicData?.location;
  const showLocation = (isBooking || isNegotiation) && listingLocation?.address;

  const providerDisplayName = isNegotiation
    ? existingTransaction?.provider?.attributes?.profile?.displayName
    : listing?.author?.attributes?.profile?.displayName;

  // Check if the listing currency is compatible with Stripe for the specified transaction process.
  // This function validates the currency against the transaction process requirements and
  // ensures it is supported by Stripe, as indicated by the 'stripe' parameter.
  // If using a transaction process without any stripe actions, leave out the 'stripe' parameter.
  const currency =
    existingTransaction?.attributes?.payinTotal?.currency || listing.attributes.price?.currency;
  const isStripeCompatibleCurrency = isValidCurrencyForTransactionProcess(
    transactionProcessAlias,
    currency,
    'stripe'
  );

  // Render an error message if the listing is using a non Stripe supported currency
  // and is using a transaction process with Stripe actions (default-booking or default-purchase)
  if (!isStripeCompatibleCurrency) {
    return (
      <Page title={title} scrollingDisabled={scrollingDisabled}>
        <TopbarSimplified />
        <div className={css.contentContainer}>
          <section className={css.incompatibleCurrency}>
            <H4 as="h1" className={css.heading}>
              <FormattedMessage id="CheckoutPage.incompatibleCurrency" />
            </H4>
          </section>
        </div>
      </Page>
    );
  }

  // XOLOLO: aplicar branding del seller en el checkout. Si el listing
  // tiene author (seller) con brandPrimaryColor definido, todo el
  // checkout adopta sus colores + logo grande arriba + footer con
  // mensajes de compra protegida. TopbarSimplified corporativo de
  // Xololo solo aparece cuando el seller no tiene branding.
  const sellerHasBranding = !!listing?.author?.attributes?.profile?.publicData?.brandPrimaryColor;

  return (
    <Page title={title} scrollingDisabled={scrollingDisabled}>
      <SellerBrandFrame seller={listing?.author}>
        {sellerHasBranding ? null : <TopbarSimplified />}
        <div className={css.contentContainer}>
          <MobileListingImage
            listingTitle={listingTitle}
            author={listing?.author}
            firstImage={firstImage}
            layoutListingImageConfig={config.layout.listingImage}
            showListingImage={showListingImage}
            additionalItems={additionalItemsForSidebar}
          />
          <main className={css.orderFormContainer}>
            <div className={css.headingContainer}>
              <H3 as="h1" className={css.heading}>
                {title}
              </H3>
              <H4 as="h2" className={css.detailsHeadingMobile}>
                <FormattedMessage id="CheckoutPage.listingTitle" values={{ listingTitle }} />
              </H4>
            </div>
            <MobileOrderBreakdown
              speculateTransactionErrorMessage={errorMessages.speculateTransactionErrorMessage}
              breakdown={breakdown}
              priceVariantName={priceVariantName}
            />
            <section className={css.paymentContainer}>
              {errorMessages.initiateOrderErrorMessage}
              {errorMessages.listingNotFoundErrorMessage}
              {errorMessages.speculateErrorMessage}
              {errorMessages.retrievePaymentIntentErrorMessage}
              {errorMessages.paymentExpiredMessage}

              {showPaymentForm ? (
                <StripePaymentForm
                  className={css.paymentForm}
                  onSubmit={values => {
                    // XOLOLO Envíos v2: gate de cobertura. Si el buyer
                    // eligió localDelivery pero su dirección no está
                    // cubierta, el StripePaymentForm ya mostró el banner
                    // rojo — el submit debe fallar aquí (no llegar al
                    // handleSubmit que dispara el pago).
                    if (!localDeliveryCovered) return;
                    // XOLOLO Envíos v2: el método seleccionado vive en
                    // React state (no en el FinalForm). handleSubmit lee
                    // el método desde values.formValues.selectedShippingMethod,
                    // así que lo inyectamos DENTRO de formValues (nested)
                    // — no en top-level de values.
                    handleSubmit(
                      {
                        ...values,
                        formValues: {
                          ...(values.formValues || {}),
                          selectedShippingMethod:
                            xoloSelectedMethod || xoloDefaultMethod || undefined,
                        },
                      },
                      process,
                      props,
                      stripe,
                      submitting,
                      setSubmitting
                    );
                  }}
                  inProgress={submitting}
                  formId="CheckoutPagePaymentForm"
                  providerDisplayName={providerDisplayName}
                  showInitialMessageInput={showInitialMessageInput}
                  initialValues={initialValuesForStripePayment}
                  initiateOrderError={initiateOrderError}
                  confirmCardPaymentError={confirmCardPaymentError}
                  confirmPaymentError={confirmPaymentError}
                  hasHandledCardPayment={hasPaymentIntentUserActionsDone}
                  loadingData={!stripeCustomerFetched}
                  defaultPaymentMethod={
                    hasDefaultPaymentMethod(stripeCustomerFetched, currentUser)
                      ? currentUser.stripeCustomer.defaultPaymentMethod
                      : null
                  }
                  paymentIntent={paymentIntent}
                  onStripeInitialized={stripe => {
                    setStripe(stripe);
                    return onStripeInitialized(stripe, process, props);
                  }}
                  askShippingDetails={askShippingDetails}
                  showPickUpLocation={showPickUpLocation}
                  showLocation={showLocation}
                  listingLocation={listingLocation}
                  totalPrice={totalPrice}
                  locale={config.localization.locale}
                  stripePublishableKey={config.stripe.publishableKey}
                  marketplaceName={config.marketplaceName}
                  isBooking={isBookingProcessAlias(transactionProcessAlias)}
                  listingId={pageData?.listing?.id?.uuid}
                  listingShippingPricingMode={
                    pageData?.listing?.attributes?.publicData?.shippingPricingMode
                  }
                  listingSellerCoversShipping={
                    !!pageData?.listing?.attributes?.publicData?.sellerCoversShipping
                  }
                  primaryQuantity={pageData?.orderData?.quantity}
                  additionalCartItems={pageData?.orderData?.additionalCartItems}
                  xololoShippingMethods={xoloMethodsForCheckout}
                  xololoDefaultShippingMethod={xoloDefaultMethod}
                  xololoSelectedShippingMethod={xoloSelectedMethod}
                  xololoCurrencyFormatter={xoloCurrencyFormatter}
                  onLocalDeliveryCoverageChange={setLocalDeliveryCovered}
                  onShippingRateSelected={rate => {
                    // XOLOLO Envíos v2: al elegir una paquetería, re-speculate
                    // con el rate para que el shipping-fee aparezca en el
                    // breakdown + total. Sin esto el buyer veía sólo el precio
                    // de los productos aunque hubiera elegido FedEx/Estafeta.
                    const currentMethod = xoloSelectedMethod || xoloDefaultMethod || undefined;
                    const shippingDetails = {};
                    const optionalPaymentParams = {};
                    const nextOrderParams = getOrderParams(
                      {
                        ...pageData,
                        orderData: {
                          ...(pageData?.orderData || {}),
                          selectedShippingMethod: currentMethod,
                          selectedShippingRate: rate,
                        },
                      },
                      shippingDetails,
                      optionalPaymentParams,
                      config,
                      {},
                      null,
                      rate,
                      undefined,
                      currentMethod
                    );
                    fetchSpeculatedTransactionIfNeeded(
                      nextOrderParams,
                      pageData,
                      fetchSpeculatedTransaction
                    );
                  }}
                  onXololoShippingMethodSelected={methodKey => {
                    // XOLOLO Envíos v2:
                    // 1) Guarda selección en React state (fuente de verdad).
                    //    NO usamos formApi.change para evitar que el
                    //    reinicializado del FinalForm nos pise el valor.
                    // 2) Re-speculate la tx para que el breakdown refleje
                    //    el nuevo costo (pickup=$0, localDelivery=$XX,
                    //    freight=$0). Sin esto el buyer ve el default del
                    //    server pero al cambiar seguía viendo el anterior.
                    setXoloSelectedMethod(methodKey);
                    const shippingDetails = {};
                    const optionalPaymentParams = {};
                    const nextOrderParams = getOrderParams(
                      {
                        ...pageData,
                        orderData: {
                          ...(pageData?.orderData || {}),
                          selectedShippingMethod: methodKey,
                        },
                      },
                      shippingDetails,
                      optionalPaymentParams,
                      config,
                      {},
                      null,
                      undefined,
                      undefined,
                      methodKey
                    );
                    fetchSpeculatedTransactionIfNeeded(
                      nextOrderParams,
                      pageData,
                      fetchSpeculatedTransaction
                    );
                  }}
                  isFuzzyLocation={config.maps.fuzzy.enabled}
                  transactionFieldConfigs={transactionFieldConfigs}
                  showTransactionFields={showTransactionFields}
                />
              ) : null}
            </section>
          </main>

          <DetailsSideCard
            listing={listing}
            listingTitle={listingTitle}
            priceVariantName={priceVariantName}
            author={listing?.author}
            firstImage={firstImage}
            layoutListingImageConfig={config.layout.listingImage}
            speculateTransactionErrorMessage={errorMessages.speculateTransactionErrorMessage}
            isInquiryProcess={false}
            processName={processName}
            breakdown={breakdown}
            additionalItems={additionalItemsForSidebar}
            showListingImage={showListingImage}
            intl={intl}
          />
        </div>
      </SellerBrandFrame>
    </Page>
  );
};

export default CheckoutPageWithPayment;
