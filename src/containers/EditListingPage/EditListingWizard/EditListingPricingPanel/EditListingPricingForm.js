import React from 'react';
import { Form as FinalForm } from 'react-final-form';
import arrayMutators from 'final-form-arrays';
import classNames from 'classnames';

// Import configs and util modules
import appSettings from '../../../../config/settings';
import { FormattedMessage, useIntl } from '../../../../util/reactIntl';
import * as validators from '../../../../util/validators';
import { formatMoney } from '../../../../util/currency';
import { types as sdkTypes } from '../../../../util/sdkLoader';
import { FIXED, isBookingProcess } from '../../../../transactions/transaction';

// Import shared components
import {
  Button,
  FieldRadioButton,
  FieldSelect,
  Form,
  FieldCurrencyInput,
  TaxClassificationField,
} from '../../../../components';
import XoloPayoutPreview from '../../../../components/XoloPayoutPreview/XoloPayoutPreview';
import { getClassificationByCode } from '../../../../util/xololoTaxClassification';
import {
  LISTING_CONDITIONS,
  LISTING_CONDITION_OPTIONS,
  SELLER_MODES,
  getUsedGoodsNotice,
  isManualOverrideStillValidForRegimen,
  resolveUsedGoodsOverride,
} from '../../../../util/xololoSellerMode';
import { getEffectivePersonType } from '../../../../util/xololoRegimenFiscal';
import {
  NOTICE as USED_CONDITION_NOTICE,
  USED_CONDITION_OPTIONS,
} from '../../../../util/xololoUsedCondition';

import BookingPriceVariants from './BookingPriceVariants';
import StartTimeInterval from './StartTimeInverval';
// XOLOLO 2026-12-02 — ADR-008: wizard de precios escalonados.
// Montado detrás de feature flag pricingTiersEnabledCategories.
import { useConfiguration } from '../../../../context/configurationContext';
import PricingTiersSection from './PricingTiersSection';

// Import modules from this directory
import css from './EditListingPricingForm.module.css';

const { Money } = sdkTypes;

const getPriceValidators = (listingMinimumPriceSubUnits, marketplaceCurrency, intl) => {
  const priceRequiredMsgId = { id: 'EditListingPricingForm.priceRequired' };
  const priceRequiredMsg = intl.formatMessage(priceRequiredMsgId);
  const priceRequired = validators.required(priceRequiredMsg);

  const minPriceRaw = new Money(listingMinimumPriceSubUnits, marketplaceCurrency);
  const minPrice = formatMoney(intl, minPriceRaw);
  const priceTooLowMsgId = { id: 'EditListingPricingForm.priceTooLow' };
  const priceTooLowMsg = intl.formatMessage(priceTooLowMsgId, { minPrice });
  const minPriceRequired = validators.moneySubUnitAmountAtLeast(
    priceTooLowMsg,
    listingMinimumPriceSubUnits
  );

  return listingMinimumPriceSubUnits
    ? validators.composeValidators(priceRequired, minPriceRequired)
    : priceRequired;
};

const ErrorMessages = props => {
  const { fetchErrors } = props;
  const { updateListingError, showListingsError } = fetchErrors || {};

  return (
    <>
      {updateListingError ? (
        <p className={css.error}>
          <FormattedMessage id="EditListingPricingForm.updateFailed" />
        </p>
      ) : null}
      {showListingsError ? (
        <p className={css.error}>
          <FormattedMessage id="EditListingPricingForm.showListingFailed" />
        </p>
      ) : null}
    </>
  );
};

/**
 * The EditListingPricingForm component.
 *
 * @component
 * @param {Object} props
 * @param {string} [props.formId] - The form id
 * @param {string} [props.className] - Custom class that extends the default class for the root element
 * @param {string} [props.rootClassName] - Custom class that overrides the default class for the root element
 * @param {string} props.unitType - The unitType from listing.attributes.publicData
 * @param {Object} [props.listingTypeConfig] - The listing type config that matches with listingType on publicData.
 * @param {Object} [props.listingTypeConfig.priceVariations] - The price variations config.
 * @param {boolean} props.listingTypeConfig.priceVariations.enabled - Whether the price variations are enabled.
 * @param {Object} [props.listingTypeConfig.transactionType] - The transaction type config.
 * @param {string} props.listingTypeConfig.transactionType.process - The transaction process config.
 * @param {string} props.marketplaceCurrency - The marketplace currency
 * @param {number} [props.listingMinimumPriceSubUnits] - The listing minimum price sub units
 * @param {boolean} [props.autoFocus] - Whether the input should be focused
 * @param {boolean} [props.disabled] - Whether the form is disabled
 * @param {boolean} [props.ready] - Whether the form is ready
 * @param {Function} props.onSubmit - The submit function
 * @param {boolean} [props.invalid] - Whether the form is invalid
 * @param {boolean} [props.pristine] - Whether the form is pristine
 * @param {string} props.saveActionMsg - The save action message
 * @param {boolean} [props.updated] - Whether the form is updated
 * @param {boolean} [props.updateInProgress] - Whether the form is updating
 * @param {Object} [props.fetchErrors] - The fetch errors
 * @returns {JSX.Element}
 */
export const EditListingPricingForm = props => (
  <FinalForm
    mutators={{ ...arrayMutators }}
    {...props}
    render={formRenderProps => {
      const {
        formId = 'EditListingPricingForm',
        form: formApi,
        autoFocus,
        className,
        rootClassName,
        disabled,
        ready,
        handleSubmit,
        marketplaceCurrency,
        unitType,
        listingTypeConfig,
        isPriceVariationsInUse,
        listingMinimumPriceSubUnits = 0,
        invalid,
        pristine,
        saveActionMsg,
        updated,
        updateInProgress = false,
        fetchErrors,
        initialValues: formInitialValues,
        values: formValues,
        categoryId,
        sellerTaxProfile,
        sellerMode,
        // XOLOLO 2026-12-02 — ADR-008 PR 3: ids planos de las comunidades
        // del listing (mirror del profile del seller, ADR-006).
        listingCommunityIds = [],
      } = formRenderProps;

      const isCasual = sellerMode === SELLER_MODES.CASUAL_RESELLER;
      // XOLOLO: para casual, condición siempre 'used' (única permitida).
      // Forzado para que la auto-selección de Art. 9 IV + payout sin IVA
      // funcionen incluso en listings viejos sin publicData.condition.
      const effectiveCondition = isCasual ? 'used' : formValues?.condition;

      const intl = useIntl();
      const priceValidators = getPriceValidators(
        listingMinimumPriceSubUnits,
        marketplaceCurrency,
        intl
      );

      const classes = classNames(rootClassName || css.root, className);
      const submitReady = (updated && pristine) || ready;
      const submitInProgress = updateInProgress;
      const submitDisabled = invalid || disabled || submitInProgress;
      const { transactionType } = listingTypeConfig || {};
      const { process } = transactionType || {};
      const isBooking = isBookingProcess(process);

      const isFixedLengthBooking = isBooking && unitType === FIXED;
      const isBookingPriceVariationsInUse = isBooking && isPriceVariationsInUse;
      const isUsingPriceVariants = isFixedLengthBooking || isBookingPriceVariationsInUse;

      // XOLOLO 2026-12-02 — ADR-008: gate del wizard de precios escalonados.
      // Visible cuando:
      //   - sellerMode === 'store' (nunca casual_reseller)
      //   - No es booking ni price-variants
      //   - Y CUALQUIERA de los dos gates pasa:
      //       (a) seller pertenece a alguna comunidad en
      //           pricingTiersEnabledCommunities (gate preferido —
      //           sector verde = OPF)
      //       (b) categoryLevel1 ∈ pricingTiersEnabledCategories
      //           (fallback explícito por categoría)
      // LOCKED (ADR-008 PR 3): mover cualquiera de estas listas exige
      // ADR update.
      const config = useConfiguration();
      const pricingTiersCategories =
        config?.listing?.pricingTiersEnabledCategories || [];
      const pricingTiersCommunities =
        config?.listing?.pricingTiersEnabledCommunities || [];
      const matchesCommunity =
        pricingTiersCommunities.length > 0 &&
        Array.isArray(listingCommunityIds) &&
        listingCommunityIds.some(cid => pricingTiersCommunities.includes(cid));
      const matchesCategory =
        !!categoryId && pricingTiersCategories.includes(categoryId);
      const canShowPricingTiers =
        !isCasual &&
        !isBooking &&
        !isUsingPriceVariants &&
        (matchesCommunity || matchesCategory);
      const basePriceSubUnits =
        formValues?.price instanceof Money ? formValues.price.amount : 0;

      return (
        <Form onSubmit={handleSubmit} className={classes}>
          <ErrorMessages fetchErrors={fetchErrors} />

          {isUsingPriceVariants ? (
            <BookingPriceVariants
              formId={formId}
              formApi={formApi}
              autoFocus={autoFocus}
              className={css.input}
              marketplaceCurrency={marketplaceCurrency}
              unitType={unitType}
              isPriceVariationsInUse={isBookingPriceVariationsInUse}
              initialLengthOfPriceVariants={formInitialValues?.priceVariants?.length || 0}
              listingMinimumPriceSubUnits={listingMinimumPriceSubUnits}
            />
          ) : (
            <FieldCurrencyInput
              id={`${formId}price`}
              name="price"
              className={css.input}
              autoFocus={autoFocus}
              label={intl.formatMessage(
                { id: 'EditListingPricingForm.pricePerProduct' },
                { unitType }
              )}
              placeholder={intl.formatMessage({
                id: 'EditListingPricingForm.priceInputPlaceholder',
              })}
              currencyConfig={appSettings.getCurrencyFormatting(marketplaceCurrency)}
              validate={priceValidators}
            />
          )}

          {/* XOLOLO 2026-12-02 — ADR-008: wizard de precios escalonados
              (medio-mayoreo / mayoreo). Gate arriba (canShowPricingTiers)
              asegura que casual_reseller y categorías no habilitadas no
              vean nada. Con feature flag vacío (default), esta sección
              es INVISIBLE para todos. */}
          {canShowPricingTiers ? (
            <PricingTiersSection
              basePriceSubUnits={basePriceSubUnits}
              marketplaceCurrency={marketplaceCurrency}
              values={formValues}
            />
          ) : null}

          {/* XOLOLO: condición del artículo. Sólo tiene sentido para bienes
              — los servicios (booking) nunca se publican como 'nuevo' o
              'usado'. También oculta para casual (siempre 'used' forzado). */}
          {!isCasual && !isBooking ? (
            <fieldset className={css.conditionFieldset}>
              <legend className={css.conditionLegend}>Condición del artículo</legend>
              <div className={css.conditionRow}>
                {LISTING_CONDITION_OPTIONS.map(opt => (
                  <FieldRadioButton
                    key={opt.key}
                    id={`${formId}_condition_${opt.key}`}
                    name="condition"
                    value={opt.key}
                    label={opt.label}
                  />
                ))}
              </div>
            </fieldset>
          ) : null}

          {/* XOLOLO: nivel de estado del artículo usado — no aplica a servicios. */}
          {!isBooking && effectiveCondition === 'used' ? (
            <>
              <FieldSelect
                id={`${formId}.usedCondition`}
                name="usedCondition"
                className={css.input}
                label="Nivel de estado del artículo usado"
              >
                <option value="">Selecciona cómo está tu artículo…</option>
                {USED_CONDITION_OPTIONS.map(opt => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </FieldSelect>
              <p className={css.usedConditionNotice}>{USED_CONDITION_NOTICE}</p>
            </>
          ) : null}

          {/* XOLOLO: clasificación fiscal especial. También para casual:
              el componente auto-selecciona Art. 9 IV + manifiesto cuando
              condition='used' (siempre para casual). Sin este bloque el
              casual pagaría IVA 16% default por falta de clasificación. */}
          <TaxClassificationField
            formId={formId}
            values={formValues}
            condition={effectiveCondition}
            sellerMode={sellerMode}
            regimenFiscal={sellerTaxProfile?.regimenFiscal}
          />

          {/* XOLOLO: preview del payout del seller. Client-only,
              se auto-oculta hasta que hay precio. categoryId resuelve
              el default fiscal (ivaMode + taxActivity) vía
              xololoTaxCategories; sin categoría, usa el default
              conservador 16% + enajenacion. */}
          {(() => {
            // Precedencia de override fiscal:
            //  1) Clasificación especial declarada manualmente (en revisión)
            //  2) Resolución automática por condición usado + particular
            //  3) Default de la categoría (lo computa el preview)
            // ADR-010: invalidamos EXENTO_9_IV manual aunque esté
            // aprobado en OPS, si el régimen es empresarial.
            const hasSpecial = !!formValues?.hasTaxSpecialClassification;
            const manualRaw = hasSpecial
              ? getClassificationByCode(formValues?.taxClassificationCode)
              : null;
            const manual = isManualOverrideStillValidForRegimen(
              formValues?.taxClassificationCode,
              { regimenFiscal: sellerTaxProfile?.regimenFiscal, sellerMode }
            )
              ? manualRaw
              : null;
            // ADR-010: derivamos del régimen fiscal + sellerMode.
            const auto = !manual
              ? resolveUsedGoodsOverride({
                  condition: effectiveCondition,
                  sellerMode,
                  regimenFiscal: sellerTaxProfile?.regimenFiscal,
                })
              : null;
            const override = manual || auto;
            const notice = getUsedGoodsNotice({
              condition: effectiveCondition,
              sellerMode,
              regimenFiscal: sellerTaxProfile?.regimenFiscal,
            });
            return (
              <XoloPayoutPreview
                price={formValues?.price}
                currency={marketplaceCurrency}
                heading="Cuánto recibirás por esta venta"
                categoryId={categoryId}
                ivaMode={override?.ivaMode}
                taxActivity={override?.taxActivity}
                ivaArticle={override?.ivaArticle}
                personType={getEffectivePersonType({
                  sellerMode,
                  regimenFiscal: sellerTaxProfile?.regimenFiscal,
                })}
                hasRfc={sellerTaxProfile?.hasRfc}
                usedGoodsNotice={notice}
                sellerMode={sellerMode}
                applyWithholdings={true}
              />
            );
          })()}

          {isFixedLengthBooking ? (
            <StartTimeInterval
              name="startTimeInterval"
              idPrefix={`${formId}_startTimeInterval`}
              formValues={formValues}
              pristine={pristine}
            />
          ) : null}

          <Button
            className={css.submitButton}
            type="submit"
            inProgress={submitInProgress}
            disabled={submitDisabled}
            ready={submitReady}
          >
            {saveActionMsg}
          </Button>
        </Form>
      );
    }}
  />
);

export default EditListingPricingForm;
