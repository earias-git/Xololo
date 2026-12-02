import React from 'react';
import { IntlProvider } from 'react-intl';
import { render, screen } from '@testing-library/react';

import { types as sdkTypes } from '../../util/sdkLoader';
import SectionPricingTiers from './SectionPricingTiers';

const { Money } = sdkTypes;

const messages = {
  'SectionPricingTiers.title': 'Descuentos por volumen',
  'SectionPricingTiers.colQty': 'Cantidad',
  'SectionPricingTiers.colPrice': 'Precio por unidad',
  'SectionPricingTiers.colSavings': 'Ahorro',
  'SectionPricingTiers.perUnit': ' / unidad',
  'SectionPricingTiers.tierB2C': 'Público',
  'SectionPricingTiers.tierMedioMayoreo': 'Medio-mayoreo',
  'SectionPricingTiers.tierMayoreo': 'Mayoreo',
  'SectionPricingTiers.rangeAny': 'Cualquier cantidad',
  'SectionPricingTiers.rangeFrom': '{from} o más',
  'SectionPricingTiers.rangeBetween': '{from} – {to}',
  'SectionPricingTiers.rangeSingle': '{qty}',
  'SectionPricingTiers.discountPct': '−{pct}%',
  'SectionPricingTiers.flatNote': 'Plano.',
};

const wrap = node => (
  <IntlProvider locale="es-MX" messages={messages}>
    {node}
  </IntlProvider>
);

describe('SectionPricingTiers', () => {
  const basePrice = new Money(3500, 'MXN');
  const fullTiers = {
    enabled: true,
    basePrice: 3500,
    medioMayoreo: { enabled: true, minQty: 100, discountPct: 10, unitPrice: 3150 },
    mayoreo: { enabled: true, minQty: 501, discountPct: 15, unitPrice: 2975 },
  };

  it('renderiza la tabla con los 3 rangos cuando ambos tiers están on', () => {
    render(wrap(<SectionPricingTiers pricingTiers={fullTiers} basePrice={basePrice} />));
    expect(screen.getByText('Descuentos por volumen')).toBeTruthy();
    expect(screen.getByText('Público')).toBeTruthy();
    expect(screen.getByText('Medio-mayoreo')).toBeTruthy();
    expect(screen.getByText('Mayoreo')).toBeTruthy();
    expect(screen.getByText('−10%')).toBeTruthy();
    expect(screen.getByText('−15%')).toBeTruthy();
  });

  it('no renderiza nada cuando pricingTiers es null', () => {
    const { container } = render(
      wrap(<SectionPricingTiers pricingTiers={null} basePrice={basePrice} />)
    );
    expect(container.firstChild).toBeNull();
  });

  it('no renderiza cuando pricingTiers.enabled === false', () => {
    const { container } = render(
      wrap(
        <SectionPricingTiers
          pricingTiers={{ enabled: false }}
          basePrice={basePrice}
        />
      )
    );
    expect(container.firstChild).toBeNull();
  });

  it('no renderiza si basePrice no es un Money válido', () => {
    const { container } = render(
      wrap(<SectionPricingTiers pricingTiers={fullTiers} basePrice={null} />)
    );
    expect(container.firstChild).toBeNull();
  });

  it('solo medio-mayoreo enabled → 2 filas (público + medio)', () => {
    const onlyMedio = {
      enabled: true,
      basePrice: 3500,
      medioMayoreo: { enabled: true, minQty: 50, discountPct: 8, unitPrice: 3220 },
      mayoreo: { enabled: false },
    };
    render(wrap(<SectionPricingTiers pricingTiers={onlyMedio} basePrice={basePrice} />));
    expect(screen.getByText('Medio-mayoreo')).toBeTruthy();
    expect(screen.queryByText('Mayoreo')).toBeNull();
    expect(screen.getByText('−8%')).toBeTruthy();
  });

  it('solo mayoreo enabled → 2 filas (público + mayoreo)', () => {
    const onlyMayoreo = {
      enabled: true,
      basePrice: 3500,
      medioMayoreo: { enabled: false },
      mayoreo: { enabled: true, minQty: 100, discountPct: 20, unitPrice: 2800 },
    };
    render(wrap(<SectionPricingTiers pricingTiers={onlyMayoreo} basePrice={basePrice} />));
    expect(screen.getByText('Mayoreo')).toBeTruthy();
    expect(screen.queryByText('Medio-mayoreo')).toBeNull();
    expect(screen.getByText('−20%')).toBeTruthy();
  });
});
