const sharetribeSdk = require('sharetribe-flex-sdk');
const { transactionLineItems } = require('../api-util/lineItems');
const {
  addOfferToMetadata,
  getAmountFromPreviousOffer,
  isIntentionToMakeCounterOffer,
  isIntentionToMakeOffer,
  isIntentionToRevokeCounterOffer,
  isIntentionToUpdateOffer,
  throwErrorIfNegotiationOfferHasInvalidHistory,
} = require('../api-util/negotiation');
const {
  getSdk,
  getTrustedSdk,
  handleError,
  serialize,
  fetchCommission,
} = require('../api-util/sdk');
const { sendShippingCoordinationMessage } = require('../api-util/shippingCoordinationMessage');
const { getIntegrationSdk } = require('../api-util/integrationSdk');
const { getPacClient, isPacConfigured } = require('../api-util/billing');
const { ensureReceiptForTransaction } = require('../api-util/orderReceipts');
const {
  isWithholdingEnabled,
  appendWithholdingLineItems,
  saveWithholdingSnapshot,
} = require('../api-util/withholdingLineItems');

const { Money } = sharetribeSdk.types;

const transactionPromise = (sdk, id) =>
  // XOLOLO Nov 2026: incluir listing.author.profilePublicData para que
  // transactionLineItems reciba sellerMode y aplique la comisión casual.
  sdk.transactions.show({ id, include: ['listing', 'listing.author'] });
const getListingRelationShip = transactionShowAPIData => {
  const { data, included } = transactionShowAPIData;
  const { relationships } = data;
  const { listing: listingRef } = relationships;
  return included.find(i => i.id.uuid === listingRef.data.id.uuid);
};
const getListingAuthorPublicData = transactionShowAPIData => {
  const { data, included } = transactionShowAPIData || {};
  if (!data || !included) return null;
  const listingRef = data.relationships?.listing?.data;
  const listingEntity = included.find(
    i => i.type === 'listing' && i.id?.uuid === listingRef?.id?.uuid
  );
  const authorRef = listingEntity?.relationships?.author?.data;
  const authorEntity = authorRef
    ? included.find(i => i.type === 'user' && i.id?.uuid === authorRef.id?.uuid)
    : null;
  return authorEntity?.attributes?.profile?.publicData || null;
};

// When a provider is making an offer, make sure that customer related
// protected data is not being saved
const getRoleBasedBodyParams = (orderData, bodyParams) => {
  const { offerInSubunits } = orderData || {};
  const transitionName = bodyParams?.transition;
  const isProviderOffer =
    isIntentionToMakeOffer(offerInSubunits, transitionName) ||
    isIntentionToUpdateOffer(offerInSubunits, transitionName);

  if (!isProviderOffer) {
    return bodyParams;
  } else {
    const protectedData = bodyParams?.params?.protectedData || {};

    const filteredProtectedData = Object.entries(protectedData).reduce(
      (validEntries, [key, value]) => {
        if (key === 'customerDefaultMessage' || key.startsWith('customer_')) {
          return validEntries;
        } else {
          return { ...validEntries, [key]: value };
        }
      },
      {}
    );

    return {
      ...bodyParams,
      params: {
        ...bodyParams.params,
        protectedData: filteredProtectedData,
      },
    };
  }
};

const getFullOrderData = (orderData, bodyParams, currency, offers) => {
  const { offerInSubunits } = orderData || {};
  const transitionName = bodyParams.transition;

  const roleBasedBodyParams = getRoleBasedBodyParams(orderData, bodyParams);
  const orderDataAndParams = { ...orderData, ...roleBasedBodyParams.params, currency };

  const isNewOffer =
    isIntentionToMakeOffer(offerInSubunits, transitionName) ||
    isIntentionToMakeCounterOffer(offerInSubunits, transitionName) ||
    isIntentionToUpdateOffer(offerInSubunits, transitionName);

  return isNewOffer
    ? {
        ...orderDataAndParams,
        offer: new Money(offerInSubunits, currency),
      }
    : isIntentionToRevokeCounterOffer(transitionName)
    ? {
        ...orderDataAndParams,
        offer: new Money(getAmountFromPreviousOffer(offers), currency),
      }
    : orderDataAndParams;
};

const getUpdatedMetadata = (orderData, transition, existingMetadata) => {
  const { actor, offerInSubunits } = orderData || {};
  // NOTE: for default-negotiation process, the actor is always "provider" when making an offer.
  const hasActor = ['provider', 'customer'].includes(actor);
  const by = hasActor ? actor : null;

  const isNewOffer =
    isIntentionToMakeOffer(offerInSubunits, transition) ||
    isIntentionToMakeCounterOffer(offerInSubunits, transition) ||
    isIntentionToUpdateOffer(offerInSubunits, transition);

  return isNewOffer
    ? addOfferToMetadata(existingMetadata, {
        offerInSubunits,
        by,
        transition,
      })
    : isIntentionToRevokeCounterOffer(transition)
    ? addOfferToMetadata(existingMetadata, {
        offerInSubunits: getAmountFromPreviousOffer(existingMetadata.offers),
        by,
        transition,
      })
    : addOfferToMetadata(existingMetadata, null);
};

module.exports = (req, res) => {
  const { isSpeculative, orderData, bodyParams, queryParams } = req.body || {};

  const sdk = getSdk(req, res);
  const transitionName = bodyParams.transition;
  let lineItems = null;
  let metadataMaybe = {};
  // XOLOLO 2026-12-23 — foto de la retención ISR/IVA (ADR-011).
  let withholdingSnapshot = null;

  Promise.all([transactionPromise(sdk, bodyParams?.id), fetchCommission(sdk)])
    .then(responses => {
      const [showTransactionResponse, fetchAssetsResponse] = responses;
      const transaction = showTransactionResponse.data.data;
      const listing = getListingRelationShip(showTransactionResponse.data);
      const authorPublicDataForFees = getListingAuthorPublicData(showTransactionResponse.data);
      const commissionAsset = fetchAssetsResponse.data.data[0];

      const existingMetadata = transaction?.attributes?.metadata;
      const existingOffers = existingMetadata?.offers || [];
      const transitions = transaction.attributes.transitions;

      // Check if the transition is related to negotiation offers and if the offers are valid
      throwErrorIfNegotiationOfferHasInvalidHistory(transitionName, existingOffers, transitions);

      const currency =
        transaction.attributes.payinTotal?.currency ||
        listing.attributes.price?.currency ||
        orderData.currency;
      const { providerCommission, customerCommission } =
        commissionAsset?.type === 'jsonAsset' ? commissionAsset.attributes.data : {};

      lineItems = transactionLineItems(
        listing,
        getFullOrderData(orderData, bodyParams, currency, existingOffers),
        providerCommission,
        customerCommission,
        authorPublicDataForFees
      );

      metadataMaybe = getUpdatedMetadata(orderData, transitionName, existingMetadata);

      // XOLOLO 2026-12-23 — retención ISR/IVA al recalcular partidas
      // (pago tras consulta / ofertas). Apagado hasta el registro SAT.
      if (isSpeculative || !isWithholdingEnabled()) {
        return getTrustedSdk(req);
      }
      return appendWithholdingLineItems({
        isdk: getIntegrationSdk(),
        lineItems,
        listing,
        currency,
      }).then(result => {
        lineItems = result.lineItems;
        withholdingSnapshot = result.snapshot;
        return getTrustedSdk(req);
      });
    })
    .then(trustedSdk => {
      // Pass role based params to make sure that protectedData only contains protected data
      // for the correct role.
      // - For the default-negotiation process, this removes any customer
      //   related protected data fields if the transition is from a provider
      // - If you customize the transaction process to allow customers to update protected data
      //   after a provider's offer, you can add that logic in this same function.
      const roleBasedBodyParams = getRoleBasedBodyParams(orderData, bodyParams);
      // Omit listingId from params (transition/request-payment-after-inquiry does not need it)
      const { listingId, ...restParams } = roleBasedBodyParams?.params || {};

      // Add lineItems to the body params
      const body = {
        ...bodyParams,
        params: {
          ...restParams,
          lineItems,
          ...metadataMaybe,
        },
      };

      if (isSpeculative) {
        return trustedSdk.transactions.transitionSpeculative(body, queryParams);
      }
      return trustedSdk.transactions.transition(body, queryParams).then(apiResponse => {
        if (withholdingSnapshot) {
          saveWithholdingSnapshot({
            isdk: getIntegrationSdk(),
            txId: apiResponse?.data?.data?.id,
            snapshot: withholdingSnapshot,
          });
        }
        // XOLOLO: al confirmar pago (orden concretada) disparamos un
        // mensaje automático al chat para coordinar entrega/recolección
        // en los métodos que lo requieren (pickup/localDelivery/freight).
        // Fire-and-forget: no bloqueamos la respuesta.
        if (transitionName === 'transition/confirm-payment') {
          try {
            const tx = apiResponse?.data?.data;
            const txId = tx?.id;
            const mode = tx?.attributes?.protectedData?.xololoShipping?.mode;
            if (txId && mode) {
              sendShippingCoordinationMessage(trustedSdk, txId, mode);
            }
          } catch (_e) {
            // Nada: nunca romper la respuesta por este mensaje opcional.
          }
          // XOLOLO 2026-12-23 — recibo de autofactura con el RFC del
          // Negocio. Fire-and-forget; el job cfdi-receipts es el respaldo.
          if (isPacConfigured()) {
            const txUuid = apiResponse?.data?.data?.id?.uuid;
            if (txUuid) {
              ensureReceiptForTransaction({
                isdk: getIntegrationSdk(),
                pac: getPacClient(),
                txId: txUuid,
              }).catch(e => {
                // eslint-disable-next-line no-console
                console.warn('[transition-privileged] recibo CFDI', e?.code, e?.message);
              });
            }
          }
        }
        return apiResponse;
      });
    })
    .then(apiResponse => {
      const { status, statusText, data } = apiResponse;
      res
        .status(status)
        .set('Content-Type', 'application/transit+json')
        .send(
          serialize({
            status,
            statusText,
            data,
          })
        )
        .end();
    })
    .catch(e => {
      handleError(res, e);
    });
};
