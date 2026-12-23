import React from 'react';

import { FormattedMessage, intlShape } from '../../util/reactIntl';
import { formatMoney } from '../../util/currency';
import {
  LINE_ITEM_XOLOLO_ISR_WITHHOLDING,
  LINE_ITEM_XOLOLO_IVA_WITHHOLDING,
  propTypes,
} from '../../util/types';

import css from './OrderBreakdown.module.css';

const ROWS = [
  [LINE_ITEM_XOLOLO_ISR_WITHHOLDING, 'OrderBreakdown.xololoIsrWithholding'],
  [LINE_ITEM_XOLOLO_IVA_WITHHOLDING, 'OrderBreakdown.xololoIvaWithholding'],
];

/**
 * XOLOLO 2026-12-23: retención ISR/IVA de plataforma (LISR 113-A, LIVA
 * 18-J, LIF 2027 Art. 25; ADR-011). Se descuenta del depósito del
 * Negocio y Xololo la entera al SAT; nunca se le cobra al Cliente. Solo
 * visible en la vista del provider.
 *
 * @component
 * @param {Object} props
 * @param {Array<propTypes.lineItem>} props.lineItems - The line items to render
 * @param {boolean} props.isProvider - Whether the current viewer is the provider
 * @param {intlShape} props.intl - The intl object
 * @returns {JSX.Element}
 */
const LineItemXololoWithholdingsMaybe = props => {
  const { lineItems, isProvider, intl } = props;
  if (!isProvider) return null;

  return ROWS.map(([code, messageId]) => {
    const item = lineItems.find(li => li.code === code && !li.reversal);
    return item ? (
      <div className={css.lineItem} key={code}>
        <span className={css.itemLabel}>
          <FormattedMessage id={messageId} />
        </span>
        <span className={css.itemValue}>{formatMoney(intl, item.lineTotal)}</span>
      </div>
    ) : null;
  });
};

export default LineItemXololoWithholdingsMaybe;
