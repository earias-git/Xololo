import React from 'react';
import { Field, Form as FinalForm } from 'react-final-form';
import arrayMutators from 'final-form-arrays';
import classNames from 'classnames';

// Import configs and util modules
import appSettings from '../../../../config/settings';
import { FormattedMessage, useIntl } from '../../../../util/reactIntl';
import { STOCK_INFINITE_ITEMS, STOCK_MULTIPLE_ITEMS, propTypes } from '../../../../util/types';
import { isOldTotalMismatchStockError } from '../../../../util/errors';
import * as validators from '../../../../util/validators';
import { formatMoney } from '../../../../util/currency';
import { types as sdkTypes } from '../../../../util/sdkLoader';

// Import shared components
import {
  Button,
  Form,
  FieldCurrencyInput,
  FieldCheckboxGroup,
  FieldRadioButton,
  FieldSelect,
  FieldTextInput,
  TaxClassificationField,
} from '../../../../components';
import XoloPayoutPreview from '../../../../components/XoloPayoutPreview/XoloPayoutPreview';
import { getClassificationByCode } from '../../../../util/xololoTaxClassification';
import {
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
import { useConfiguration } from '../../../../context/configurationContext';

// Import modules from sibling directories
// XOLOLO 2026-12-03 — ADR-008: el wizard de precios escalonados vive
// en la carpeta hermana EditListingPricingPanel; lo importamos para
// reutilizar. El gate (categoría / comunidad / sellerMode / stock)
// decide si se renderiza.
import PricingTiersSection from '../EditListingPricingPanel/PricingTiersSection';

// Import modules from this directory
import css from './EditListingPricingAndStockForm.module.css';

const { Money } = sdkTypes;
const MILLION = 1000000;

const getPriceValidators = (listingMinimumPriceSubUnits, marketplaceCurrency, intl) => {
  const priceRequiredMsgId = { id: 'EditListingPricingAndStockForm.priceRequired' };
  const priceRequiredMsg = intl.formatMessage(priceRequiredMsgId);
  const priceRequired = validators.required(priceRequiredMsg);

  const minPriceRaw = new Money(listingMinimumPriceSubUnits, marketplaceCurrency);
  const minPrice = formatMoney(intl, minPriceRaw);
  const priceTooLowMsgId = { id: 'EditListingPricingAndStockForm.priceTooLow' };
  const priceTooLowMsg = intl.formatMessage(priceTooLowMsgId, { minPrice });
  const minPriceRequired = validators.moneySubUnitAmountAtLeast(
    priceTooLowMsg,
    listingMinimumPriceSubUnits
  );

  return listingMinimumPriceSubUnits
    ? validators.composeValidators(priceRequired, minPriceRequired)
    : priceRequired;
};

/**
 * If stock type is changed to infinity (on the fly),
 * we show checkbox for providers to update their current stock to infinity.
 * This is created to avoid overselling problem, if operator changes stock type
 * from finite to infinite. I.e. the provider notices, if stock management configuration has changed.
 *
 * Note 1: infinity is faked using billiard aka 10^15
 * Note 2: If stock is less than a million (10^6) items, we show this checkbox component.
 *
 * @param {Object} props contains { hasInfiniteStock, currentStock, formId, intl }
 * @returns a component containing checkbox group (stockTypeInfinity) with one key: infinity
 */
const UpdateStockToInfinityCheckboxMaybe = ({ hasInfiniteStock, currentStock, formId, intl }) => {
  return hasInfiniteStock && currentStock != null && currentStock < MILLION ? (
    <div className={css.input}>
      <p>
        <FormattedMessage
          id="EditListingPricingAndStockForm.updateToInfiniteInfo"
          values={{
            currentStock,
            b: msgFragment => <b>{msgFragment}</b>,
          }}
        />
      </p>
      <FieldCheckboxGroup
        id={`${formId}.stockTypeInfinity`}
        name="stockTypeInfinity"
        options={[
          {
            key: 'infinity',
            label: intl.formatMessage({
              id: 'EditListingPricingAndStockForm.updateToInfinite',
            }),
          },
        ]}
        validate={validators.requiredFieldArrayCheckbox(
          intl.formatMessage({
            id: 'EditListingPricingAndStockForm.updateToInfiniteRequired',
          })
        )}
      />
    </div>
  ) : null;
};

/**
 * The EditListingPricingAndStockForm component.
 *
 * @component
 * @param {Object} props
 * @param {string} [props.formId] - The form id
 * @param {string} [props.className] - Custom class that extends the default class for the root element
 * @param {string} [props.rootClassName] - Custom class that overrides the default class for the root element
 * @param {propTypes.ownListing} props.listing - The listing object
 * @param {propTypes.listingType} props.listingType - The listing types config
 * @param {string} props.unitType - The unit type (e.g. 'item')
 * @param {string} props.marketplaceCurrency - The marketplace currency (e.g. 'USD')
 * @param {number} props.listingMinimumPriceSubUnits - The listing minimum price sub units
 * @param {boolean} [props.autoFocus] - Whether the form should autofocus
 * @param {boolean} props.disabled - Whether the form is disabled
 * @param {boolean} props.ready - Whether the form is ready
 * @param {boolean} props.updated - Whether the form is updated
 * @param {boolean} props.updateInProgress - Whether the form is updating
 * @param {Object} props.fetchErrors - The fetch errors
 * @param {propTypes.error} [props.fetchErrors.showListingsError] - The show listings error
 * @param {propTypes.error} [props.fetchErrors.updateListingError] - The update listing error
 * @param {Function} props.onSubmit - The submit function
 * @param {string} props.saveActionMsg - The save action message
 * @returns {JSX.Element}
 */
export const EditListingPricingAndStockForm = props => (
  <FinalForm
    {...props}
    mutators={{ ...arrayMutators }}
    render={formRenderProps => {
      const {
        formId = 'EditListingPricingAndStockForm',
        autoFocus,
        className,
        rootClassName,
        disabled,
        ready,
        handleSubmit,
        invalid,
        pristine,
        marketplaceCurrency,
        unitType,
        listingMinimumPriceSubUnits = 0,
        listingType,
        saveActionMsg,
        updated,
        updateInProgress,
        fetchErrors,
        values,
        categoryId,
        sellerTaxProfile,
        sellerMode,
        isEvent,
        eventCapacity,
        isVariantMaster,
        listingCommunityIds,
      } = formRenderProps;

      const isCasual = sellerMode === SELLER_MODES.CASUAL_RESELLER;

      // XOLOLO 2026-12-03 — ADR-008: gate del wizard de precios escalonados
      // (medio-mayoreo / mayoreo). Visible cuando:
      //   - sellerMode === 'store' (nunca casual_reseller)
      //   - No es evento (boletos no tienen tiers por volumen)
      //   - No es variant master (los tiers van en el master pero no
      //     dentro del panel stock del master — se editan en /pricing)
      //   - Y CUALQUIERA de los dos gates pasa:
      //       (a) categoryLevel1 ∈ pricingTiersEnabledCategories
      //       (b) seller en alguna comunidad en pricingTiersEnabledCommunities
      // LOCKED (ADR-008): mover estas listas exige ADR update.
      const configApp = useConfiguration();
      const pricingTiersCategories =
        configApp?.listing?.pricingTiersEnabledCategories || [];
      const pricingTiersCommunities =
        configApp?.listing?.pricingTiersEnabledCommunities || [];
      const matchesCategoryPT =
        !!categoryId && pricingTiersCategories.includes(categoryId);
      const matchesCommunityPT =
        pricingTiersCommunities.length > 0 &&
        Array.isArray(listingCommunityIds) &&
        listingCommunityIds.some(cid => pricingTiersCommunities.includes(cid));
      const canShowPricingTiers =
        !isCasual && !isEvent && (matchesCategoryPT || matchesCommunityPT);
      const basePriceSubUnitsPT =
        values?.price instanceof Money ? values.price.amount : 0;
      // XOLOLO: para casual, la condición es SIEMPRE 'used' (único modo
      // que puede publicar). Lo forzamos aquí para que la lógica de
      // auto-selección (Art. 9 IV + manifiesto) y el payout funcionen
      // incluso si publicData.condition no está persistido (listings
      // viejos) o si react-final-form aún no hidrató values.condition.
      // Para eventos, la condición no aplica — es ticket a una fecha.
      const effectiveCondition = isEvent ? null : isCasual ? 'used' : values?.condition;

      const intl = useIntl();
      const priceValidators = getPriceValidators(
        listingMinimumPriceSubUnits,
        marketplaceCurrency,
        intl
      );
      // Note: outdated listings don't have listingType!
      // I.e. listings that are created with previous listing type setup.
      const hasStockManagement = listingType?.stockType === STOCK_MULTIPLE_ITEMS;
      const stockValidator = validators.numberAtLeast(
        intl.formatMessage({ id: 'EditListingPricingAndStockForm.stockIsRequired' }),
        0
      );
      const hasInfiniteStock = STOCK_INFINITE_ITEMS.includes(listingType?.stockType);
      const currentStock = values.stock;

      const classes = classNames(rootClassName || css.root, className);
      const submitReady = (updated && pristine) || ready;
      const submitInProgress = updateInProgress;
      const submitDisabled = invalid || disabled || submitInProgress;
      const { updateListingError, showListingsError, setStockError } = fetchErrors || {};

      const stockErrorMessage = isOldTotalMismatchStockError(setStockError)
        ? intl.formatMessage({ id: 'EditListingPricingAndStockForm.oldStockTotalWasOutOfSync' })
        : intl.formatMessage({ id: 'EditListingPricingAndStockForm.stockUpdateFailed' });

      return (
        <Form onSubmit={handleSubmit} className={classes}>
          {updateListingError ? (
            <p className={css.error}>
              <FormattedMessage id="EditListingPricingAndStockForm.updateFailed" />
            </p>
          ) : null}
          {showListingsError ? (
            <p className={css.error}>
              <FormattedMessage id="EditListingPricingAndStockForm.showListingFailed" />
            </p>
          ) : null}
          <FieldCurrencyInput
            id={`${formId}.price`}
            name="price"
            className={css.input}
            autoFocus={autoFocus}
            label={intl.formatMessage(
              { id: 'EditListingPricingAndStockForm.pricePerProduct' },
              { unitType }
            )}
            placeholder={intl.formatMessage({
              id: 'EditListingPricingAndStockForm.priceInputPlaceholder',
            })}
            currencyConfig={appSettings.getCurrencyFormatting(marketplaceCurrency)}
            validate={priceValidators}
          />

          {/* XOLOLO 2026-12-03 — ADR-008: wizard de precios escalonados
              (medio-mayoreo / mayoreo). Gate arriba (canShowPricingTiers)
              asegura que casual, eventos y categorías/comunidades no
              habilitadas no vean nada. Con flags vacíos es invisible. */}
          {canShowPricingTiers ? (
            <PricingTiersSection
              basePriceSubUnits={basePriceSubUnitsPT}
              marketplaceCurrency={marketplaceCurrency}
              values={values}
            />
          ) : null}

          {/* XOLOLO: condición del artículo. Para seller casual el modo
              es siempre 'usado' (se persiste en el panel) y no se muestra
              el selector para no confundir. Para store, se puede alternar
              nuevo/usado y, si usado + personType=individual, auto-aplica
              Art. 9 IV LIVA sin revisión manual.
              Para eventos (boletos a fecha fija) NO aplica — no hay
              estado "nuevo/usado". Se oculta. */}
          {!isCasual && !isEvent ? (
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

          {/* XOLOLO: nivel de estado del artículo usado. Visible cuando
              condition='used' (siempre para casual, condicional para store).
              Se persiste en publicData.usedCondition y el buyer lo ve en
              la ListingPage al lado del título. */}
          {effectiveCondition === 'used' ? (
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
              el componente auto-selecciona Art. 9 IV + checkbox de
              manifiesto bajo protesta cuando condition='used' (siempre
              para casual). Para store funciona igual con used y, si new,
              muestra el dropdown filtrado (sin Art. 9 IV).
              Para eventos aplica igual — un evento educativo con RVOE
              puede marcar exento_15_iv, un retiro espiritual puede
              marcar enajenación distinta, etc. La IA de /ops/tax-reviews
              revisa cada declaración con el mismo gate antifraude. */}
          <TaxClassificationField
            formId={formId}
            values={values}
            condition={effectiveCondition}
            sellerMode={sellerMode}
            regimenFiscal={sellerTaxProfile?.regimenFiscal}
          />

          {/* XOLOLO: preview del payout del seller. Client-only,
              se auto-oculta hasta que hay precio. categoryId resuelve
              el default fiscal (ivaMode + taxActivity) vía
              xololoTaxCategories; si el seller eligió una clasificación
              especial, se pasa como override en vivo (educativo). */}
          {(() => {
            // Precedencia: clasificación manual > auto (usado+particular) > default categoría.
            // ADR-010: invalidamos la clasificación manual EXENTO_9_IV
            // cuando el régimen fiscal del seller es empresarial, aunque
            // haya sido aprobada en OPS. El régimen manda.
            const hasSpecial = !!values?.hasTaxSpecialClassification;
            const manualRaw = hasSpecial
              ? getClassificationByCode(values?.taxClassificationCode)
              : null;
            const manual = isManualOverrideStillValidForRegimen(
              values?.taxClassificationCode,
              { regimenFiscal: sellerTaxProfile?.regimenFiscal, sellerMode }
            )
              ? manualRaw
              : null;
            // ADR-010: el override automático se deriva del régimen
            // fiscal SAT + sellerMode, no del personType auto-declarado.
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
                price={values?.price}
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

          {/* XOLOLO: para eventos, el "cupo" ya se declaró en Características
              (publicData.event.capacity). Mostramos un notice visible y
              seteamos el stock del listing a ese valor automáticamente al
              submit (ver EditListingPricingAndStockPanel). El seller NO
              re-captura inventario aquí para evitar divergencia. */}
          {isEvent ? (
            <div className={css.eventStockNotice}>
              🎫 Cupo del evento: <strong>{eventCapacity || '—'} personas</strong>
              <br />
              <small>
                Lo declaraste en Características. Se usa automáticamente como cantidad de boletos a
                la venta — no necesitas registrarlo aquí.
              </small>
            </div>
          ) : null}

          {!isEvent ? (
            <UpdateStockToInfinityCheckboxMaybe
              formId={formId}
              hasInfiniteStock={hasInfiniteStock}
              currentStock={currentStock}
              intl={intl}
            />
          ) : null}

          {/* XOLOLO LOCKED — ADR-004 Fase 4: banner preventivo si
              el listing es master de variantes. El stock se
              gestiona desde el tab Variantes (la fila del matrix
              que matchea los atributos del master pisa este
              valor). Evita confusión del seller. */}
          {hasStockManagement && !isEvent && isVariantMaster ? (
            <div
              style={{
                marginTop: 16,
                marginBottom: 8,
                padding: 12,
                background: '#eef2ff',
                border: '1px solid #c7d2fe',
                borderRadius: 8,
                color: '#1e3a8a',
                fontSize: 13,
                lineHeight: 1.4,
              }}
            >
              <strong>ℹ️ Este producto tiene variantes activas.</strong>{' '}
              El inventario se gestiona desde el tab <strong>Variantes</strong>;
              la fila que coincide con los atributos de este anuncio principal
              (talla + color) pisa el valor que pongas aquí.
            </div>
          ) : null}

          {hasStockManagement && !isEvent ? (
            <FieldTextInput
              className={css.input}
              id={`${formId}.stock`}
              name="stock"
              label={intl.formatMessage({ id: 'EditListingPricingAndStockForm.stockLabel' })}
              placeholder={intl.formatMessage({
                id: 'EditListingPricingAndStockForm.stockPlaceholder',
              })}
              type="number"
              min={0}
              validate={stockValidator}
              disabled={isVariantMaster}
              onWheel={e => {
                // fix: number input should not change value on scroll
                if (e.target === document.activeElement) {
                  // Prevent the input value change, because we prefer page scrolling
                  e.target.blur();

                  // Refocus immediately, on the next tick (after the current function is done)
                  setTimeout(() => {
                    e.target.focus();
                  }, 0);
                }
              }}
            />
          ) : (
            <Field id="stock" name="stock" type="hidden" className={css.unitTypeHidden}>
              {fieldRenderProps => <input {...fieldRenderProps?.input} />}
            </Field>
          )}
          {setStockError ? <p className={css.error}>{stockErrorMessage}</p> : null}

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

export default EditListingPricingAndStockForm;
