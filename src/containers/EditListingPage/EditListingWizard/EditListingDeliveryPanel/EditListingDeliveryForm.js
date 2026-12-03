import React, { useEffect } from 'react';
import { Form as FinalForm } from 'react-final-form';
import classNames from 'classnames';

// Import configs and util modules
import appSettings from '../../../../config/settings';
import { composeValidators, required } from '../../../../util/validators';

// XOLOLO 2026-11-12: validador inline — entero entre 1 y 70 kg. El
// campo pide KILOS, no gramos, para evitar errores de dedo (típico:
// escribir 150 pensando "150 g" cuando son 1.5 kg → Skydropx penaliza
// si el peso real supera lo declarado).
const integerKg = message => value => {
  if (value == null || value === '') return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > 70) {
    return message;
  }
  return undefined;
};
import { MX_STATES } from '../../../../util/mxStates';
import { municipiosByEstado } from '../../../../util/mxMunicipios';
import {
  getVolumetricWeightKg,
  getChargeableWeightKg,
  MAX_WEIGHT_KG_PER_BOX,
  MAX_LONGEST_SIDE_CM,
} from '../../../../util/xololoShippingMethods';

// Import shared components
import {
  Form,
  Button,
  FieldCurrencyInput,
  FieldTextInput,
  FieldCheckbox,
} from '../../../../components';
import XoloPayoutPreview from '../../../../components/XoloPayoutPreview/XoloPayoutPreview';

// Import modules from this directory
import css from './EditListingDeliveryForm.module.css';

/**
 * The EditListingDeliveryForm component.
 *
 * @component
 * @param {Object} props - The component props
 * @param {string} props.formId - The form ID
 * @param {string} [props.className] - Custom class that extends the default class for the root element
 * @param {Function} props.onSubmit - The submit function
 * @param {string} props.saveActionMsg - The save action message
 * @param {Object} props.selectedPlace - The selected place
 * @param {string} props.marketplaceCurrency - The marketplace currency
 * @param {boolean} props.hasStockInUse - Whether the stock is in use
 * @param {boolean} props.disabled - Whether the form is disabled
 * @param {boolean} props.ready - Whether the form is ready
 * @param {boolean} props.updated - Whether the form is updated
 * @param {boolean} props.updateInProgress - Whether the form is in progress
 * @param {Object} props.fetchErrors - The fetch errors
 * @param {propTypes.error} [props.fetchErrors.showListingsError] - The show listings error
 * @param {propTypes.error} [props.fetchErrors.updateListingError] - The update listing error
 * @param {boolean} props.autoFocus - Whether the form is auto focused
 * @returns {JSX.Element} The EditListingDeliveryForm component
 */
export const EditListingDeliveryForm = props => (
  <FinalForm
    {...props}
    render={formRenderProps => {
      const {
        formId = 'EditListingDeliveryForm',
        form,
        className,
        disabled,
        ready,
        handleSubmit,
        pristine,
        invalid,
        marketplaceCurrency,
        saveActionMsg,
        updated,
        updateInProgress,
        values,
        categoryId,
        shippingFit,
      } = formRenderProps;

      // This is a bug fix for Final Form.
      // Without this, React will return a warning:
      //   "Cannot update a component (`ForwardRef(Field)`)
      //   while rendering a different component (`ForwardRef(Field)`)"
      // This seems to happen because validation calls listeneres and
      // that causes state to change inside final-form.
      // https://github.com/final-form/react-final-form/issues/751
      //
      // TODO: it might not be worth the trouble to show these fields as disabled,
      // if this fix causes trouble in future dependency updates.
      const { pauseValidation, resumeValidation } = form;
      pauseValidation(false);
      useEffect(() => resumeValidation(), [values]);

      const classes = classNames(css.root, className);
      const submitReady = (updated && pristine) || ready;
      const submitInProgress = updateInProgress;
      // XOLOLO Envíos v2: submit permitido cuando el seller marca AL
      // MENOS un método v2. FieldCheckbox con `value` guarda ['true']|[]
      // (array), y `!!array` es siempre true — hay que checar length.
      // Aceptamos también boolean true por defensa.
      const xoloIsOnRobust = v => (Array.isArray(v) ? v.length > 0 : v === true);
      const xoloMethods = values.xololoMethods || {};
      const xoloPickupOn = xoloIsOnRobust(xoloMethods.pickup?.enabled);
      const xoloLocalOn = xoloIsOnRobust(xoloMethods.localDelivery?.enabled);
      const xoloSkydropxOn = xoloIsOnRobust(xoloMethods.skydropxCarrier?.enabled);
      const xoloFreightOn = xoloIsOnRobust(xoloMethods.freight?.enabled);
      const xoloHasAny = xoloPickupOn || xoloLocalOn || xoloSkydropxOn || xoloFreightOn;
      // localDelivery exige al menos un estado de cobertura marcado —
      // sin eso el checkout no puede validar que la dirección del buyer
      // esté en la zona del seller (bug real reportado: seller de Morelos
      // recibió orden con dirección Querétaro sin bloqueo).
      const xoloLocalCoverage = xoloMethods.localDelivery?.coverageStates;
      const xoloLocalCoverageMissing =
        xoloLocalOn && (!Array.isArray(xoloLocalCoverage) || xoloLocalCoverage.length === 0);
      const submitDisabled =
        invalid || disabled || submitInProgress || !xoloHasAny || xoloLocalCoverageMissing;

      const currencyConfig = appSettings.getCurrencyFormatting(marketplaceCurrency);

      return (
        <Form className={classes} onSubmit={handleSubmit}>
          {/* ============================================================
              XOLOLO Envíos v2: 3 métodos configurables por listing.
              Reemplaza el modelo legacy shippingPricingMode/deliveryOptions.
              Ver src/util/xololoShippingMethods.js.
              ============================================================ */}
          <fieldset className={css.xxShippingModeGroup}>
            <legend className={css.xxShippingModeLegend}>Métodos de entrega (Xololo)</legend>
            <p className={css.xxHint}>
              Elige uno o más métodos para este producto. El comprador podrá seleccionar cualquiera
              de los que actives.
            </p>

            {/* Método 1: Pickup en domicilio del seller (siempre $0) */}
            <FieldCheckbox
              id={`${formId}.xoloPickup`}
              className={css.deliveryCheckbox}
              name="xololoMethods.pickup.enabled"
              label="Recolección en mi domicilio (sin costo)"
              value="true"
            />
            {xoloPickupOn ? (
              <div style={{ marginLeft: 28, marginBottom: 12 }}>
                <FieldTextInput
                  id={`${formId}.xoloPickupInstructions`}
                  name="xololoMethods.pickup.instructions"
                  className={css.input}
                  type="textarea"
                  label="Instrucciones para el cliente (opcional)"
                  placeholder="Ej. Recoger de 10am a 6pm en Av. Insurgentes 123, portón azul."
                />
              </div>
            ) : null}

            {/* Método 2: Envío en zona local con costo fijo */}
            <FieldCheckbox
              id={`${formId}.xoloLocalDelivery`}
              className={css.deliveryCheckbox}
              name="xololoMethods.localDelivery.enabled"
              label="Envío en zona local (costo fijo)"
              value="true"
            />
            {xoloLocalOn ? (
              <div style={{ marginLeft: 28, marginBottom: 12 }}>
                <FieldCurrencyInput
                  id={`${formId}.xoloLocalPrice`}
                  name="xololoMethods.localDelivery.price"
                  className={css.input}
                  label="Costo del envío local"
                  placeholder="$0.00"
                  currencyConfig={currencyConfig}
                  validate={required('El costo es requerido.')}
                />
                {/* XOLOLO: preview del payout del envío local. categoryId
                    resuelve el default fiscal (ivaMode + taxActivity)
                    vía xololoTaxCategories.
                    skipAdminFee: el cargo de Serv. administrativos
                    Xololo ($14+IVA) se cobra UNA SOLA VEZ por venta,
                    sobre el producto. Antes aparecía duplicado en este
                    preview del envío — fix post-reunión Mario 2026-11-06. */}
                <XoloPayoutPreview
                  price={xoloMethods.localDelivery?.price}
                  currency={marketplaceCurrency}
                  heading="Del cobro del envío recibirás"
                  categoryId={categoryId}
                  skipAdminFee
                />
                <FieldTextInput
                  id={`${formId}.xoloLocalZone`}
                  name="xololoMethods.localDelivery.zoneDescription"
                  className={css.input}
                  type="text"
                  label="Zona de cobertura (detalle)"
                  placeholder="Ej. CDMX Sur, Zona Metropolitana de Guadalajara, colonias específicas…"
                  validate={required('Describe la zona donde entregas.')}
                />
                <p className={css.xxHint} style={{ marginTop: 12 }}>
                  Estados donde entregas <strong>(obligatorio marcar al menos uno)</strong>. En el
                  checkout se ocultará esta opción si la dirección del comprador está fuera de estos
                  estados/municipios.
                </p>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
                    gap: '4px 12px',
                    marginTop: 8,
                  }}
                >
                  {MX_STATES.map(estado => (
                    <FieldCheckbox
                      key={estado}
                      id={`${formId}.xoloLocalCoverage.${estado}`}
                      name="xololoMethods.localDelivery.coverageStates"
                      label={estado}
                      value={estado}
                    />
                  ))}
                </div>

                {/* Por cada estado seleccionado, mostrar el sub-selector
                    de municipios (opcional). Si el seller no elige ningún
                    municipio dejamos coverageMunicipios[estado] vacío, y
                    el checkout interpreta "vacío = todos los municipios
                    del estado". Ver server/api-util/localDeliveryCoverage
                    y src/util/mxMunicipios. */}
                {(xoloMethods.localDelivery?.coverageStates || []).length > 0 ? (
                  <div style={{ marginTop: 16 }}>
                    {/* XOLOLO fix post-reunión Mario: hacer la leyenda muy
                        visible (rojo) porque confundía — un seller escribía
                        "Cuernavaca" + seleccionaba "Morelos" sin marcar
                        municipios y la cobertura quedaba en todo el estado
                        sin que lo notara. */}
                    <p
                      className={css.xxHint}
                      style={{
                        padding: '10px 12px',
                        background: '#fef2f2',
                        border: '1px solid #fecaca',
                        borderRadius: 8,
                        color: '#991b1b',
                        fontSize: 13.5,
                        lineHeight: 1.5,
                      }}
                    >
                      ⚠️ <strong>Municipios por estado</strong> (opcional). Si dejas{' '}
                      <strong>todos los municipios sin marcar</strong>, tu cobertura aplicará a{' '}
                      <strong>TODO el estado</strong>. Marca municipios específicos si quieres
                      limitar la entrega.
                    </p>
                    {(xoloMethods.localDelivery?.coverageStates || []).map(estado => {
                      const munis = municipiosByEstado(estado);
                      return (
                        <details
                          key={estado}
                          style={{
                            marginTop: 8,
                            padding: '8px 12px',
                            border: '1px solid #eee',
                            borderRadius: 6,
                          }}
                        >
                          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                            {estado} · {munis.length} municipios disponibles
                          </summary>
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
                              gap: '2px 12px',
                              marginTop: 8,
                              maxHeight: 300,
                              overflowY: 'auto',
                            }}
                          >
                            {munis.map(municipio => (
                              <FieldCheckbox
                                key={`${estado}:${municipio}`}
                                id={`${formId}.xoloLocalMuni.${estado}.${municipio}`}
                                name={`xololoMethods.localDelivery.coverageMunicipios.${estado}`}
                                label={municipio}
                                value={municipio}
                              />
                            ))}
                          </div>
                        </details>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* XOLOLO Junta 2026-10-26 §13: aviso de aptitud para paquetería */}
            {shippingFit?.verdict === 'prohibited' ? (
              <div
                style={{
                  margin: '8px 0 4px',
                  padding: '10px 12px',
                  background: '#fef2f2',
                  border: '1px solid #fca5a5',
                  borderRadius: 8,
                  color: '#991b1b',
                  fontSize: 13,
                }}
              >
                <strong>🚫 No apto para paquetería estándar</strong>
                <p style={{ margin: '4px 0 0', fontSize: 12, lineHeight: 1.4 }}>
                  Detectamos: {shippingFit.matched?.[0]?.label}. {shippingFit.matched?.[0]?.advice}
                </p>
                <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.4 }}>
                  <strong>Usa en su lugar</strong> pickup, entrega local o flete especializado.
                </p>
              </div>
            ) : shippingFit?.verdict === 'restricted' ? (
              <div
                style={{
                  margin: '8px 0 4px',
                  padding: '10px 12px',
                  background: '#fef3c7',
                  border: '1px solid #fcd34d',
                  borderRadius: 8,
                  color: '#78350f',
                  fontSize: 13,
                }}
              >
                <strong>⚠️ Paquetería con condiciones</strong>
                <p style={{ margin: '4px 0 0', fontSize: 12, lineHeight: 1.4 }}>
                  Detectamos: {shippingFit.matched?.[0]?.label}. {shippingFit.matched?.[0]?.advice}
                </p>
              </div>
            ) : null}

            {/* Método 3: Skydropx (cotización con paquetería al momento del checkout) */}
            <FieldCheckbox
              id={`${formId}.xoloSkydropx`}
              className={css.deliveryCheckbox}
              name="xololoMethods.skydropxCarrier.enabled"
              label="Cotizar con paquetería (Skydropx)"
              value="true"
              disabled={shippingFit?.verdict === 'prohibited'}
            />
            {xoloSkydropxOn ? (
              <div style={{ marginLeft: 28, marginBottom: 12 }}>
                <p className={css.xxHint}>
                  El buyer verá cotizaciones en vivo (Estafeta, FedEx, etc.) contra su CP. Requiere
                  peso y dimensiones del paquete cerrado.
                </p>
                <FieldTextInput
                  id={`${formId}.xoloWeightKg`}
                  name="xololoMethods.skydropxCarrier.weightKg"
                  className={css.input}
                  type="number"
                  min="1"
                  max="70"
                  step="1"
                  inputMode="numeric"
                  label="Peso del paquete (kilos)"
                  placeholder="Ej. 2"
                  validate={composeValidators(
                    required('El peso es requerido.'),
                    integerKg('Usa un número entero de kilos entre 1 y 70.')
                  )}
                />
                <p className={css.xxHint} style={{ marginTop: -8 }}>
                  Captura el peso <strong>en kilos enteros</strong> (1, 2, 3…). Si tu paquete pesa
                  1.2 kg, declara 2. Skydropx cobra penalizaciones si el peso real supera el
                  declarado, así que conviene redondear hacia arriba.{' '}
                  <strong>
                    Importante: cuando realices el envío, el paquete debe coincidir con el peso y
                    tamaño registrados. ¡Evita penalizaciones por parte de la paquetería!
                  </strong>
                </p>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <FieldTextInput
                    id={`${formId}.xoloDimLength`}
                    name="xololoMethods.skydropxCarrier.dimensionLengthCm"
                    className={css.input}
                    type="number"
                    label="Largo (cm)"
                    placeholder="Ej. 30"
                    validate={required('Requerido.')}
                  />
                  <FieldTextInput
                    id={`${formId}.xoloDimWidth`}
                    name="xololoMethods.skydropxCarrier.dimensionWidthCm"
                    className={css.input}
                    type="number"
                    label="Ancho (cm)"
                    placeholder="Ej. 20"
                    validate={required('Requerido.')}
                  />
                  <FieldTextInput
                    id={`${formId}.xoloDimHeight`}
                    name="xololoMethods.skydropxCarrier.dimensionHeightCm"
                    className={css.input}
                    type="number"
                    label="Alto (cm)"
                    placeholder="Ej. 15"
                    validate={required('Requerido.')}
                  />
                </div>
                {/* XOLOLO 2026-12-03 — PR 1 shipping cálculo: peso
                    volumétrico en vivo. Skydropx cobra el MAYOR entre
                    peso real y peso volumétrico (volumen / 5000).
                    Hacerlo visible le ayuda al seller a dimensionar
                    el empaque para bajar la tarifa. Cero cambio de
                    persistencia ni del motor. */}
                {(() => {
                  const skVals = xoloMethods.skydropxCarrier || {};
                  const vol = getVolumetricWeightKg(
                    skVals.dimensionLengthCm,
                    skVals.dimensionWidthCm,
                    skVals.dimensionHeightCm
                  );
                  const realKg = Number(skVals.weightKg);
                  const { chargeable, source } = getChargeableWeightKg(
                    realKg,
                    skVals.dimensionLengthCm,
                    skVals.dimensionWidthCm,
                    skVals.dimensionHeightCm
                  );
                  if (vol == null && !(Number.isFinite(realKg) && realKg > 0)) return null;
                  const chargeableDisplay = chargeable != null ? chargeable.toFixed(2) : '—';
                  return (
                    <div className={css.xoloWeightVolumetricPanel}>
                      <div className={css.xoloWeightVolumetricRow}>
                        <span className={css.xoloWeightLabel}>Peso real</span>
                        <span className={css.xoloWeightValue}>
                          {Number.isFinite(realKg) && realKg > 0 ? `${realKg.toFixed(2)} kg` : '—'}
                        </span>
                      </div>
                      <div className={css.xoloWeightVolumetricRow}>
                        <span className={css.xoloWeightLabel}>Peso volumétrico</span>
                        <span className={css.xoloWeightValue}>
                          {vol != null ? `${vol.toFixed(2)} kg` : '—'}
                          {vol != null ? (
                            <span className={css.xoloWeightFormula}>
                              {' '}
                              ({Number(skVals.dimensionLengthCm) || 0}×
                              {Number(skVals.dimensionWidthCm) || 0}×
                              {Number(skVals.dimensionHeightCm) || 0} / 5000)
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div
                        className={classNames(
                          css.xoloWeightVolumetricRow,
                          css.xoloWeightChargeableRow
                        )}
                      >
                        <span className={css.xoloWeightLabel}>
                          <strong>Skydropx cobra</strong>
                        </span>
                        <span className={css.xoloWeightChargeableValue}>
                          <strong>{chargeableDisplay} kg</strong>
                          {source ? (
                            <span className={css.xoloWeightChargeableSource}>
                              {' '}
                              (el mayor:{' '}
                              {source === 'volumetric' ? 'volumétrico' : 'real'})
                            </span>
                          ) : null}
                        </span>
                      </div>
                      {source === 'volumetric' ? (
                        <p className={css.xoloWeightHint}>
                          💡 Tu caja genera un volumen alto. Si usas menos relleno o una caja más
                          ajustada, el peso volumétrico baja y la tarifa también.
                        </p>
                      ) : null}
                    </div>
                  );
                })()}
                {/* XOLOLO 2026-12-03 — PR 2 ADR-008 cálculo: capacidad
                    por caja + peso del cartón. Opcionales; vacío =
                    comportamiento clásico (1 unidad por caja virtual,
                    0g de cartón). Útil para sellers que venden por lote
                    (artesanías de mayoreo, viveros con nochebuenas, etc.)
                    para que el carrito grande no apile 100 alturas
                    falsas y sobrecotice. */}
                <div className={css.xoloBoxCapacityPanel}>
                  <div className={css.xoloBoxCapacityHeader}>
                    📦 Capacidad por caja <span className={css.xoloBoxCapacityOpt}>opcional</span>
                  </div>
                  <p className={css.xoloBoxCapacityHelp}>
                    Si vendes por lote, declara cuántas piezas caben en una caja de envío.
                    Al pedir 50 piezas, el motor usa el número correcto de cajas en vez de apilar
                    altura falsa.
                  </p>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    <FieldTextInput
                      id={`${formId}.xoloItemsPerBox`}
                      name="xololoMethods.skydropxCarrier.itemsPerBox"
                      className={css.input}
                      type="number"
                      min="1"
                      step="1"
                      label="Piezas por caja"
                      placeholder="Ej. 10"
                    />
                    <FieldTextInput
                      id={`${formId}.xoloBoxWeight`}
                      name="xololoMethods.skydropxCarrier.boxWeightGrams"
                      className={css.input}
                      type="number"
                      min="0"
                      step="1"
                      label="Peso del cartón vacío (g)"
                      placeholder="Ej. 500"
                    />
                  </div>
                  {/* XOLOLO 2026-12-03 — PR 3: advertencias si la
                      declaración excede umbrales duros de paquetería.
                      - Lado > 120cm: no partible, el seller debe
                        corregir o usar Carga especializada.
                      - Caja llena > 25 kg: se divide automáticamente
                        en N guías al cotizar.
                      Ambos se calculan desde los valores del form. */}
                  {(() => {
                    const skVals = xoloMethods.skydropxCarrier || {};
                    const l = Number(skVals.dimensionLengthCm) || 0;
                    const w = Number(skVals.dimensionWidthCm) || 0;
                    const h = Number(skVals.dimensionHeightCm) || 0;
                    const longest = Math.max(l, w, h);
                    const wItemKg = Number(skVals.weightKg) || 0;
                    const ipb = Number(skVals.itemsPerBox) || 1;
                    const boxWkg = (Number(skVals.boxWeightGrams) || 0) / 1000;
                    const fullBoxKg = wItemKg * ipb + boxWkg;
                    const dimTooBig = longest > MAX_LONGEST_SIDE_CM;
                    const weightOverThreshold = fullBoxKg > MAX_WEIGHT_KG_PER_BOX;
                    if (!dimTooBig && !weightOverThreshold) return null;
                    return (
                      <div className={css.xoloCarrierLimitWarnings}>
                        {dimTooBig ? (
                          <p className={css.xoloCarrierLimitErr}>
                            ⚠️ Un lado mide <strong>{longest} cm</strong>, el máximo de paquetería
                            es {MAX_LONGEST_SIDE_CM} cm. Skydropx no podrá cotizar. Reduce las
                            medidas o usa el método "Carga especializada".
                          </p>
                        ) : null}
                        {weightOverThreshold ? (
                          <p className={css.xoloCarrierLimitInfo}>
                            ℹ️ Una caja llena pesaría <strong>{fullBoxKg.toFixed(2)} kg</strong>, por
                            arriba del límite de {MAX_WEIGHT_KG_PER_BOX} kg por paquete. El motor la
                            dividirá automáticamente en varias guías al cotizar.
                          </p>
                        ) : null}
                      </div>
                    );
                  })()}
                </div>
                <FieldCheckbox
                  id={`${formId}.xoloSellerCovers`}
                  name="xololoMethods.skydropxCarrier.sellerCoversShipping"
                  label="🎁 Yo absorbo el costo del envío (el cliente ve 'Envío gratis')"
                  value="true"
                />
              </div>
            ) : null}

            {/* Método 4: Flete por cotizar (Fase 1 = placeholder) */}
            <FieldCheckbox
              id={`${formId}.xoloFreight`}
              className={css.deliveryCheckbox}
              name="xololoMethods.freight.enabled"
              label="Envío por flete (cotizar después)"
              value="true"
            />
            {xoloFreightOn ? (
              <p className={css.xxHint} style={{ marginLeft: 28 }}>
                El buyer completa la compra pagando sólo los productos. Después, en el detalle del
                pedido, tú le cotizas el envío y él lo autoriza para pagarlo aparte.
              </p>
            ) : null}
          </fieldset>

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

export default EditListingDeliveryForm;
