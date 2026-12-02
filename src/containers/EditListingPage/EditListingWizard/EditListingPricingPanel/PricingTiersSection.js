// XOLOLO 2026-12-02 — ADR-008: Sub-componente wizard de precios escalonados.
//
// Se monta dentro de EditListingPricingForm SOLO cuando:
//   1. sellerMode === 'store' (nunca casual_reseller)
//   2. categoryLevel1 ∈ config.listing.pricingTiersEnabledCategories
//      (vacío por default → invisible a todos hasta PR 3 del ADR)
//   3. No es booking process (precios fijos / productos)
//
// El wizard pide dos preguntas independientes: "¿Quieres vender a
// medio-mayoreo?" + "¿Quieres vender a mayoreo?". Cada una on/off
// con sub-inputs minQty + discountPct cuando está activa.
//
// LOCKED (ADR-008):
//   - El gate seller_mode + feature flag NO se puede soltar sin
//     actualizar el ADR. Casual reseller nunca ve este wizard.
//   - Max 2 tiers (medio + mayoreo). No agregar un tercero sin
//     actualizar el ADR y el motor.

import React from 'react';
import { Field } from 'react-final-form';
import classNames from 'classnames';

import { FormattedMessage, useIntl } from '../../../../util/reactIntl';
import { formatMoney } from '../../../../util/currency';
import { types as sdkTypes } from '../../../../util/sdkLoader';
import {
  VALIDATION_ERRORS,
  buildPricingTiers,
  validatePricingTiers,
} from '../../../../util/pricingTiers';
import { FieldTextInput, ValidationError } from '../../../../components';

import css from './PricingTiersSection.module.css';

const { Money } = sdkTypes;

const parseIntOrNull = v => {
  if (v === null || v === undefined || v === '') return null;
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? null : n;
};

// Convierte el error code del motor en un mensaje i18n listo.
const errorCodeToMessageId = code => {
  switch (code) {
    case VALIDATION_ERRORS.MIN_QTY_INVALID:
      return 'EditListingPricingForm.pricingTiers.errors.minQtyInvalid';
    case VALIDATION_ERRORS.DISCOUNT_OUT_OF_RANGE:
      return 'EditListingPricingForm.pricingTiers.errors.discountOutOfRange';
    case VALIDATION_ERRORS.MAYOREO_MIN_QTY_NOT_GREATER:
      return 'EditListingPricingForm.pricingTiers.errors.mayoreoMinQtyNotGreater';
    case VALIDATION_ERRORS.MAYOREO_DISCOUNT_SMALLER:
      return 'EditListingPricingForm.pricingTiers.errors.mayoreoDiscountSmaller';
    case VALIDATION_ERRORS.NO_TIER_ENABLED:
      return 'EditListingPricingForm.pricingTiers.errors.noTierEnabled';
    default:
      return null;
  }
};

/**
 * Renderiza el preview del precio por unidad en vivo mientras
 * el seller tipea minQty/discount.
 */
const TierPricePreview = ({ basePrice, discountPct, marketplaceCurrency, intl }) => {
  if (!basePrice || !discountPct || discountPct < 1 || discountPct > 99) return null;
  const effective = Math.round(basePrice * (100 - discountPct) / 100);
  const money = new Money(effective, marketplaceCurrency);
  return (
    <span className={css.tierPreview}>
      <FormattedMessage
        id="EditListingPricingForm.pricingTiers.pricePerUnit"
        values={{ price: formatMoney(intl, money) }}
      />
    </span>
  );
};

const TierBlock = ({
  tierKey,
  titleId,
  enabledFieldName,
  minQtyFieldName,
  discountFieldName,
  basePriceSubUnits,
  marketplaceCurrency,
  intl,
  values,
  errorsByField,
}) => {
  const enabled = !!values[enabledFieldName];
  const discountPct = parseIntOrNull(values[discountFieldName]);
  const minQtyError = errorsByField[`${tierKey}.minQty`];
  const discountError = errorsByField[`${tierKey}.discountPct`];

  return (
    <div className={classNames(css.tierBlock, enabled ? css.tierBlockActive : null)}>
      <div className={css.tierQuestion}>
        <FormattedMessage id={titleId} />
      </div>
      <div className={css.tierRadios}>
        <label className={css.radioOption}>
          <Field
            name={enabledFieldName}
            component="input"
            type="radio"
            value="false"
            format={v => (v ? 'true' : 'false')}
            parse={v => v === 'true'}
          />
          <FormattedMessage id="EditListingPricingForm.pricingTiers.optionNo" />
        </label>
        <label className={css.radioOption}>
          <Field
            name={enabledFieldName}
            component="input"
            type="radio"
            value="true"
            format={v => (v ? 'true' : 'false')}
            parse={v => v === 'true'}
          />
          <FormattedMessage id="EditListingPricingForm.pricingTiers.optionYes" />
        </label>
      </div>
      {enabled ? (
        <div className={css.tierInputs}>
          <div className={css.tierInputRow}>
            <FormattedMessage id="EditListingPricingForm.pricingTiers.fromQtyLabel" />
            <FieldTextInput
              id={minQtyFieldName}
              name={minQtyFieldName}
              className={css.tierNumberInput}
              type="number"
              min="2"
              step="1"
              inputMode="numeric"
              placeholder="100"
            />
            <FormattedMessage id="EditListingPricingForm.pricingTiers.unitsLabel" />
          </div>
          <div className={css.tierInputRow}>
            <FormattedMessage id="EditListingPricingForm.pricingTiers.discountLabel" />
            <FieldTextInput
              id={discountFieldName}
              name={discountFieldName}
              className={css.tierNumberInput}
              type="number"
              min="1"
              max="99"
              step="1"
              inputMode="numeric"
              placeholder="10"
            />
            <span>%</span>
            <TierPricePreview
              basePrice={basePriceSubUnits}
              discountPct={discountPct}
              marketplaceCurrency={marketplaceCurrency}
              intl={intl}
            />
          </div>
          {minQtyError ? (
            <p className={css.tierError}>
              <FormattedMessage id={errorCodeToMessageId(minQtyError)} />
            </p>
          ) : null}
          {discountError ? (
            <p className={css.tierError}>
              <FormattedMessage id={errorCodeToMessageId(discountError)} />
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

/**
 * Hook-shaped component (recibe values del form vía render-prop pattern
 * típico de Final Form). Expone ningún estado propio.
 *
 * El consumidor (EditListingPricingForm) ya está dentro de <FinalForm>
 * y nos pasa los valores leídos de `values`. No agregamos nuevo
 * <FinalForm> aquí.
 *
 * @param {Object} props
 * @param {number} props.basePriceSubUnits - listing.attributes.price.amount
 *     (o el value activo en el form si lo están editando). Fallback 0.
 * @param {string} props.marketplaceCurrency
 * @param {Object} props.values - values de Final Form (para preview + validation en vivo)
 */
const PricingTiersSection = ({
  basePriceSubUnits,
  marketplaceCurrency,
  values,
}) => {
  const intl = useIntl();

  // Snapshot de los campos propios del wizard. Se persisten como top-level
  // del form y el fold al submit los convierte en publicData.pricingTiers.
  const snapshot = {
    enabledFieldName_medio: 'pricingTiers_medioEnabled',
    enabledFieldName_mayoreo: 'pricingTiers_mayoreoEnabled',
  };

  // Validación en vivo: construimos el shape y lo validamos para mostrar
  // errores inline. No bloquea submit (el submit valida de nuevo en el
  // helper de fold + server side).
  const draft = buildPricingTiers({
    basePriceSubUnits: basePriceSubUnits || 0,
    medioMayoreo: {
      enabled: !!values.pricingTiers_medioEnabled,
      minQty: parseIntOrNull(values.pricingTiers_medioMinQty),
      discountPct: parseIntOrNull(values.pricingTiers_medioDiscountPct),
    },
    mayoreo: {
      enabled: !!values.pricingTiers_mayoreoEnabled,
      minQty: parseIntOrNull(values.pricingTiers_mayoreoMinQty),
      discountPct: parseIntOrNull(values.pricingTiers_mayoreoDiscountPct),
    },
  });

  const errors = validatePricingTiers(draft);
  const errorsByField = errors.reduce((acc, e) => ({ ...acc, [e.field]: e.code }), {});
  const rootError = errorsByField.root;

  return (
    <section className={css.root}>
      <h3 className={css.sectionTitle}>
        <FormattedMessage id="EditListingPricingForm.pricingTiers.title" />
      </h3>
      <p className={css.sectionHelp}>
        <FormattedMessage id="EditListingPricingForm.pricingTiers.help" />
      </p>

      <TierBlock
        tierKey="medioMayoreo"
        titleId="EditListingPricingForm.pricingTiers.medioQuestion"
        enabledFieldName="pricingTiers_medioEnabled"
        minQtyFieldName="pricingTiers_medioMinQty"
        discountFieldName="pricingTiers_medioDiscountPct"
        basePriceSubUnits={basePriceSubUnits}
        marketplaceCurrency={marketplaceCurrency}
        intl={intl}
        values={values}
        errorsByField={errorsByField}
      />

      <TierBlock
        tierKey="mayoreo"
        titleId="EditListingPricingForm.pricingTiers.mayoreoQuestion"
        enabledFieldName="pricingTiers_mayoreoEnabled"
        minQtyFieldName="pricingTiers_mayoreoMinQty"
        discountFieldName="pricingTiers_mayoreoDiscountPct"
        basePriceSubUnits={basePriceSubUnits}
        marketplaceCurrency={marketplaceCurrency}
        intl={intl}
        values={values}
        errorsByField={errorsByField}
      />

      {rootError ? (
        <p className={css.tierError}>
          <FormattedMessage id={errorCodeToMessageId(rootError)} />
        </p>
      ) : null}
    </section>
  );
};

export default PricingTiersSection;

/**
 * Helper exportado para el panel: convierte los valores planos del
 * wizard en el shape publicData.pricingTiers listo para persistir.
 *
 * Se usa en EditListingPricingPanel al submit. Devuelve null cuando
 * el seller deshabilitó ambos tiers (el panel debe limpiar la key
 * de publicData en ese caso).
 */
export const getInitialValuesForPricingTiers = (listing) => {
  const existing = listing?.attributes?.publicData?.pricingTiers;
  if (!existing || !existing.enabled) return {};
  return {
    pricingTiers_medioEnabled: !!existing.medioMayoreo?.enabled,
    pricingTiers_medioMinQty: existing.medioMayoreo?.minQty ?? '',
    pricingTiers_medioDiscountPct: existing.medioMayoreo?.discountPct ?? '',
    pricingTiers_mayoreoEnabled: !!existing.mayoreo?.enabled,
    pricingTiers_mayoreoMinQty: existing.mayoreo?.minQty ?? '',
    pricingTiers_mayoreoDiscountPct: existing.mayoreo?.discountPct ?? '',
  };
};

/**
 * Lee los valores del wizard del submit y devuelve lo que debe
 * guardarse en publicData.pricingTiers. Retorna:
 *   { pricingTiers: shape }  → persistir el shape
 *   { pricingTiers: null }   → limpiar (si antes había y ahora no)
 *   {}                       → no tocar la key (nunca hubo configuración)
 */
export const handleSubmitValuesForPricingTiers = (values, listing, basePriceSubUnits) => {
  const existing = listing?.attributes?.publicData?.pricingTiers;
  const draft = buildPricingTiers({
    basePriceSubUnits: basePriceSubUnits || 0,
    medioMayoreo: {
      enabled: !!values.pricingTiers_medioEnabled,
      minQty: parseIntOrNull(values.pricingTiers_medioMinQty),
      discountPct: parseIntOrNull(values.pricingTiers_medioDiscountPct),
    },
    mayoreo: {
      enabled: !!values.pricingTiers_mayoreoEnabled,
      minQty: parseIntOrNull(values.pricingTiers_mayoreoMinQty),
      discountPct: parseIntOrNull(values.pricingTiers_mayoreoDiscountPct),
    },
  });

  // Si el draft no tiene tiers habilitados...
  if (!draft.enabled) {
    // ...pero antes sí había, limpiamos la key.
    if (existing && existing.enabled) {
      return { pricingTiers: null };
    }
    // ...y nunca hubo nada, no tocamos la key.
    return {};
  }

  // Validación final: si hay errores no persistimos (el client-side
  // debería haber bloqueado; server-side es el último filtro).
  const errors = validatePricingTiers(draft);
  if (errors.length > 0) {
    // No persistimos tiers inválidos. El form debería haber mostrado
    // los errores; aquí es defensive.
    return existing ? { pricingTiers: existing } : {};
  }

  return { pricingTiers: draft };
};
