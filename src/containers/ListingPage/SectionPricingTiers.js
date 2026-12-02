// XOLOLO 2026-12-02 — ADR-008 PR 2: tabla de tiers del buyer.
//
// Se monta junto al OrderPanel en ListingPageCarousel /
// ListingPageCoverPhoto. Solo renderiza cuando el master tiene
// publicData.pricingTiers.enabled. Si no, retorna null (cero ruido).
//
// La tabla se calcula desde describeTierRanges() del motor cliente
// (src/util/pricingTiers.js), así los rangos siempre coinciden con
// los umbrales del seller.
//
// LOCKED (ADR-008):
//   - Visibilidad: SIEMPRE visible cuando el seller los haya configurado.
//   - Rangos derivados del motor, no re-implementar aquí.
//   - Toda la cantidad del tier paga el precio del tier (plano).

import React from 'react';

import { FormattedMessage, useIntl } from '../../util/reactIntl';
import { formatMoney } from '../../util/currency';
import { types as sdkTypes } from '../../util/sdkLoader';
import { describeTierRanges, TIER_IDS } from '../../util/pricingTiers';

import css from './SectionPricingTiers.module.css';

const { Money } = sdkTypes;

const tierLabelId = tierId => {
  switch (tierId) {
    case TIER_IDS.MEDIO_MAYOREO:
      return 'SectionPricingTiers.tierMedioMayoreo';
    case TIER_IDS.MAYOREO:
      return 'SectionPricingTiers.tierMayoreo';
    case TIER_IDS.B2C:
    default:
      return 'SectionPricingTiers.tierB2C';
  }
};

const renderRange = (range, intl) => {
  if (range.fromQty === 1 && range.toQty === null) {
    return <FormattedMessage id="SectionPricingTiers.rangeAny" />;
  }
  if (range.toQty === null) {
    return (
      <FormattedMessage
        id="SectionPricingTiers.rangeFrom"
        values={{ from: range.fromQty }}
      />
    );
  }
  if (range.fromQty === range.toQty) {
    return (
      <FormattedMessage
        id="SectionPricingTiers.rangeSingle"
        values={{ qty: range.fromQty }}
      />
    );
  }
  return (
    <FormattedMessage
      id="SectionPricingTiers.rangeBetween"
      values={{ from: range.fromQty, to: range.toQty }}
    />
  );
};

const SectionPricingTiers = props => {
  const { pricingTiers, basePrice } = props;
  const intl = useIntl();

  if (!pricingTiers || !pricingTiers.enabled) return null;
  if (!basePrice || !(basePrice instanceof Money)) return null;

  const ranges = describeTierRanges(pricingTiers, basePrice.amount);
  // Si solo hay un rango (B2C) no vale la pena mostrar la tabla.
  if (ranges.length < 2) return null;

  const currency = basePrice.currency;

  return (
    <section className={css.root}>
      <h3 className={css.title}>
        <FormattedMessage id="SectionPricingTiers.title" />
      </h3>
      <table className={css.table}>
        <thead>
          <tr>
            <th className={css.colQty}>
              <FormattedMessage id="SectionPricingTiers.colQty" />
            </th>
            <th className={css.colPrice}>
              <FormattedMessage id="SectionPricingTiers.colPrice" />
            </th>
            <th className={css.colSavings}>
              <FormattedMessage id="SectionPricingTiers.colSavings" />
            </th>
          </tr>
        </thead>
        <tbody>
          {ranges.map(range => {
            const unitMoney = new Money(range.unitPrice, currency);
            const isB2C = range.tierId === TIER_IDS.B2C;
            return (
              <tr
                key={range.tierId}
                className={isB2C ? css.rowB2C : css.rowDiscount}
              >
                <td className={css.colQty}>
                  <span className={css.tierLabel}>
                    <FormattedMessage id={tierLabelId(range.tierId)} />
                  </span>
                  <span className={css.tierRange}>
                    {renderRange(range, intl)}
                  </span>
                </td>
                <td className={css.colPrice}>
                  {formatMoney(intl, unitMoney)}
                  <span className={css.perUnit}>
                    <FormattedMessage id="SectionPricingTiers.perUnit" />
                  </span>
                </td>
                <td className={css.colSavings}>
                  {isB2C ? (
                    <span className={css.noDiscount}>—</span>
                  ) : (
                    <FormattedMessage
                      id="SectionPricingTiers.discountPct"
                      values={{ pct: range.discountPct }}
                    />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={css.footnote}>
        <FormattedMessage id="SectionPricingTiers.flatNote" />
      </p>
    </section>
  );
};

export default SectionPricingTiers;
