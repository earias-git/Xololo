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
import { Field, useForm } from 'react-final-form';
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
 * XOLOLO 2026-12-03 — iteración UX:
 * El seller piensa en precio por unidad, no en porcentaje de descuento.
 * - Input visible: "Precio por unidad" en pesos (soporta decimales).
 * - Campo persistido: `discountPct` (sigue siendo la fuente canónica
 *   en publicData.pricingTiers, LOCKED en ADR-008).
 * - Sync: al tipear precio, se calcula y actualiza el discountPct
 *   invisible vía form.change(). Si el seller no ha definido precio
 *   base (basePriceSubUnits=0), el input queda deshabilitado.
 * - Hint derivado: "≈ 5% de descuento" debajo del input.
 */
const pctFromUnitPrice = (basePriceSubUnits, unitPriceInPesos) => {
  if (!basePriceSubUnits || basePriceSubUnits <= 0) return null;
  const n = parseFloat(unitPriceInPesos);
  if (Number.isNaN(n) || n <= 0) return null;
  const baseInPesos = basePriceSubUnits / 100;
  if (n >= baseInPesos) return null; // precio igual o mayor → no es descuento
  const pct = Math.round((1 - n / baseInPesos) * 100);
  if (pct < 1 || pct > 99) return null;
  return pct;
};

const unitPriceFromPct = (basePriceSubUnits, pct) => {
  if (!basePriceSubUnits || !pct || pct < 1 || pct > 99) return '';
  const effectiveSubUnits = Math.round((basePriceSubUnits * (100 - pct)) / 100);
  return (effectiveSubUnits / 100).toFixed(2);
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
  const form = useForm();
  const enabled = !!values[enabledFieldName];
  const discountPct = parseIntOrNull(values[discountFieldName]);
  const minQtyError = errorsByField[`${tierKey}.minQty`];
  const discountError = errorsByField[`${tierKey}.discountPct`];
  const hasBasePrice = basePriceSubUnits > 0;

  // XOLOLO 2026-12-03 — input de precio por unidad con estado local
  // para evitar el bucle controlled: si el input estuviera controlado
  // directamente por unitPriceFromPct(discountPct), al tipear dígitos
  // intermedios (ej. "1" en un precio base de $1950) el pct resulta 99+
  // → inválido → form se queda sin pct → unitPriceDisplay vuelve a ""
  // → se borra lo que el user tipeó en ese mismo tick. Para resolverlo:
  //   - Estado local `inputText` guarda exactamente lo tipeado.
  //   - Solo sincronizamos desde el pct canónico cuando NO ha tipeado
  //     el user (hidratación inicial / cambios externos al basePrice).
  //   - Al tipear, actualizamos el pct solo si es válido; si no, lo
  //     dejamos como estaba (el input mantiene lo tipeado para que el
  //     user pueda seguir escribiendo dígitos).
  //   - En blur normalizamos: input muestra el valor canónico del pct
  //     (con decimales), sin ambigüedades.
  const canonicalUnitPrice = unitPriceFromPct(basePriceSubUnits, discountPct);
  const [inputText, setInputText] = React.useState(canonicalUnitPrice);
  const userTypingRef = React.useRef(false);

  React.useEffect(() => {
    // Re-sync desde el pct cuando no está tipeando (hidratación inicial
    // del form, o si el basePrice cambió desde fuera).
    if (!userTypingRef.current) {
      setInputText(canonicalUnitPrice);
    }
  }, [canonicalUnitPrice]);

  const onUnitPriceChange = e => {
    userTypingRef.current = true;
    const raw = e.target.value;
    setInputText(raw);
    if (!raw) {
      form.change(discountFieldName, null);
      return;
    }
    const pct = pctFromUnitPrice(basePriceSubUnits, raw);
    // Solo propaga el pct cuando es válido (1-99). Los dígitos
    // intermedios no destruyen el pct ya guardado; permiten seguir
    // tipeando sin que el input se auto-vacíe.
    if (pct !== null) {
      form.change(discountFieldName, pct);
    }
  };

  const onUnitPriceBlur = () => {
    userTypingRef.current = false;
    // Al salir del input, normalizamos al valor canónico del pct. Si
    // el usuario dejó algo inválido, el input muestra vacío (y la
    // validación inline ya marca el error).
    setInputText(unitPriceFromPct(basePriceSubUnits, discountPct));
  };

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
            <FormattedMessage id="EditListingPricingForm.pricingTiers.unitPriceLabel" />
            <span className={css.tierCurrencySymbol}>$</span>
            <input
              id={`${tierKey}_unitPrice`}
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              className={classNames(css.tierNumberInput, css.tierUnitPriceInput)}
              value={inputText || ''}
              onChange={onUnitPriceChange}
              onBlur={onUnitPriceBlur}
              disabled={!hasBasePrice}
              placeholder={
                hasBasePrice
                  ? unitPriceFromPct(basePriceSubUnits, tierKey === 'mayoreo' ? 15 : 5) ||
                    '0.00'
                  : '—'
              }
            />
            <span className={css.tierUnitSuffix}>
              <FormattedMessage
                id="EditListingPricingForm.pricingTiers.perUnitSuffix"
                defaultMessage="/ unidad"
              />
            </span>
            {discountPct ? (
              <span className={css.tierDiscountHint}>
                <FormattedMessage
                  id="EditListingPricingForm.pricingTiers.discountHint"
                  defaultMessage="≈ {pct}% de descuento"
                  values={{ pct: discountPct }}
                />
              </span>
            ) : null}
          </div>
          {!hasBasePrice ? (
            <p className={css.tierHelpInline}>
              <FormattedMessage
                id="EditListingPricingForm.pricingTiers.needBasePrice"
                defaultMessage="Define primero el precio público arriba."
              />
            </p>
          ) : null}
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
          {/* Campo invisible: discountPct es la fuente canónica persistida
              en publicData.pricingTiers. El input visible de arriba lo
              deriva. Mantenemos el Field aquí para que Final Form lo tenga
              registrado y los helpers (initialValues + submit) lo lean. */}
          <Field name={discountFieldName}>
            {({ input }) => <input type="hidden" {...input} value={input.value ?? ''} />}
          </Field>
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
