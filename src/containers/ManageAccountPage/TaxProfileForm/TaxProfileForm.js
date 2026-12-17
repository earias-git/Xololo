import React from 'react';
import { Form as FinalForm } from 'react-final-form';
import classNames from 'classnames';

import {
  Button,
  FieldCheckbox,
  FieldRadioButton,
  FieldSelect,
  FieldTextInput,
  Form,
  H4,
} from '../../../components';
import {
  PERSON_TYPES,
  PERSON_TYPE_OPTIONS,
  validateTaxProfilePayload,
} from '../../../util/xololoTaxProfile';
import { SELLER_MODES } from '../../../util/xololoSellerMode';
import {
  REGIMEN_FISCAL_OPTIONS,
  REGIMEN_FISCAL_ORDER,
} from '../../../config/satCfdiCatalogs';
import { isFronteraCandidate } from '../../../util/xololoFronteraCatalog';

import css from './TaxProfileForm.module.css';

// XOLOLO ADR-012 Fase A — 32 entidades federativas para el select de
// domicilio fiscal. Nombres oficiales conforme al catálogo CFDI 4.0 del
// SAT (c_Estado, Anexo 20).
const ESTADOS_MX = [
  'Aguascalientes',
  'Baja California',
  'Baja California Sur',
  'Campeche',
  'Chiapas',
  'Chihuahua',
  'Ciudad de México',
  'Coahuila',
  'Colima',
  'Durango',
  'Estado de México',
  'Guanajuato',
  'Guerrero',
  'Hidalgo',
  'Jalisco',
  'Michoacán',
  'Morelos',
  'Nayarit',
  'Nuevo León',
  'Oaxaca',
  'Puebla',
  'Querétaro',
  'Quintana Roo',
  'San Luis Potosí',
  'Sinaloa',
  'Sonora',
  'Tabasco',
  'Tamaulipas',
  'Tlaxcala',
  'Veracruz',
  'Yucatán',
  'Zacatecas',
];

// XOLOLO 2026-12-16 — labels de error reutilizables para los 4 campos
// CFDI 4.0 nuevos. Los valores vienen del motor
// validateTaxProfilePayload — si cambia ese contrato, actualizar aquí.
const ERROR_MESSAGES = {
  required: 'Requerido para timbrar CFDI',
  invalid_format: 'Formato inválido',
  inconsistent_with_person_type: 'Este régimen no corresponde al tipo de persona declarado',
};

const regimenesParaPersonType = personType =>
  REGIMEN_FISCAL_ORDER.filter(code => REGIMEN_FISCAL_OPTIONS[code].personType === personType);

// XOLOLO: formulario del perfil fiscal del seller.
//
// Se declara en Account Settings y aplica a TODOS sus listings. Afecta cómo
// se calcula la retención de ISR 113-A y el 20%/16% extra por falta de RFC.
//
// Props:
//   initialValues: { personType, hasRfc }
//   onSubmit: handler que recibe los valores crudos y persiste en
//             profile.protectedData.xololoTaxProfile.
//   updateInProgress / ready / updateProfileError: para feedback de submit.
const TaxProfileForm = props => (
  <FinalForm
    {...props}
    validate={validateTaxProfilePayload}
    render={formRenderProps => {
      const {
        className,
        rootClassName,
        handleSubmit,
        values,
        pristine,
        invalid,
        updateInProgress = false,
        updateProfileError,
        ready = false,
      } = formRenderProps;

      const classes = classNames(rootClassName || css.root, className);
      const submitDisabled = invalid || pristine || updateInProgress;
      const submitReady = ready;
      const isCasual = values?.sellerMode === SELLER_MODES.CASUAL_RESELLER;
      // Si marcó modo casual, se trata como particular por definición
      // (Art. 9 IV LIVA sólo aplica a quien NO tiene actividad empresarial).
      const effectivePersonType = isCasual ? PERSON_TYPES.INDIVIDUAL : values?.personType;
      const needsRfc = effectivePersonType !== PERSON_TYPES.INDIVIDUAL;
      // Catálogo de regímenes filtrado por el personType declarado:
      // evita que PF intente registrar 601 (PM) o viceversa.
      const availableRegimenes = effectivePersonType
        ? regimenesParaPersonType(effectivePersonType)
        : [];

      return (
        <Form className={classes} onSubmit={handleSubmit}>
          <H4 as="h2" className={css.heading}>
            Tu perfil fiscal
          </H4>
          <p className={css.description}>
            Esta información nos permite calcular correctamente tu pago neto por cada venta. Se
            mantiene privada (sólo tú y los admins de Xololo la vemos). Al guardarla firmas una
            declaración bajo protesta de decir verdad.
          </p>

          {updateProfileError ? (
            <p className={css.error}>
              Hubo un error al guardar tu perfil fiscal. Intenta de nuevo.
            </p>
          ) : null}

          <div className={css.rfcBlock}>
            <FieldCheckbox
              id="taxProfile_sellerMode"
              name="sellerMode"
              value={SELLER_MODES.CASUAL_RESELLER}
              label="Soy vendedor casual: sólo vendo artículos usados ocasionalmente, no es mi negocio"
            />
            <p className={css.rfcHelper}>
              Si marcas esta casilla, Xololo te trata como particular bajo Art. 9 IV LIVA: tus
              ventas de usado no causan IVA y no te retiene ISR 113-A. No necesitas tienda ni pagas
              suscripción, pero conservas la protección del pago hasta recibir y las validaciones
              antifraude. Si en algún momento empiezas a vender como negocio (habitualmente, con
              actividad empresarial) debes desmarcarlo.
            </p>
          </div>

          {!isCasual ? (
            <fieldset className={css.fieldset}>
              <legend className={css.legend}>¿Cómo vendes en Xololo?</legend>
              {PERSON_TYPE_OPTIONS.map(opt => (
                <div key={opt.key} className={css.radioRow}>
                  <FieldRadioButton
                    id={`taxProfile_personType_${opt.key}`}
                    name="personType"
                    value={opt.key}
                    label={opt.label}
                  />
                  <p className={css.radioHelper}>{opt.helper}</p>
                </div>
              ))}
            </fieldset>
          ) : null}

          {needsRfc ? (
            <div className={css.rfcBlock}>
              <FieldCheckbox
                id="taxProfile_hasRfc"
                name="hasRfc"
                label="Ya tengo mi RFC vigente ante el SAT"
              />
              <p className={css.rfcHelper}>
                Si lo dejas sin marcar, por ley Xololo debe retener 20% de ISR y 16% de IVA extra
                sobre cada venta hasta que lo registres. En cuanto lo tengas, actualízalo aquí para
                dejar de pagar de más.
              </p>

              {/* XOLOLO 2026-12-16 — 4 campos CFDI 4.0 requeridos por
                  el PAC para timbrar el CFDI de Ingreso que emite el
                  seller al buyer. Solo visibles cuando marca hasRfc. */}
              {values?.hasRfc ? (
                <div className={css.cfdiBlock}>
                  <p className={css.cfdiIntro}>
                    Necesitamos estos datos para generar tu CFDI de Ingreso cuando te compren.
                    Deben coincidir exactamente con tu Constancia de Situación Fiscal del SAT.
                  </p>
                  <FieldTextInput
                    id="taxProfile_rfc"
                    name="rfc"
                    type="text"
                    label="RFC"
                    placeholder={
                      effectivePersonType === PERSON_TYPES.MORAL ? 'XXX010101XX0' : 'XXXX010101XX0'
                    }
                    format={v => (typeof v === 'string' ? v.toUpperCase() : v)}
                    formatOnBlur
                    validate={() => undefined}
                  />
                  <FieldTextInput
                    id="taxProfile_razonSocial"
                    name="razonSocial"
                    type="text"
                    label="Razón social / Nombre fiscal"
                    placeholder={
                      effectivePersonType === PERSON_TYPES.MORAL
                        ? 'XOLOLO TECNOLOGIAS SA DE CV'
                        : 'NOMBRE APELLIDO1 APELLIDO2'
                    }
                  />
                  <FieldSelect
                    id="taxProfile_regimenFiscal"
                    name="regimenFiscal"
                    label="Régimen fiscal"
                  >
                    <option value="">— Elige tu régimen —</option>
                    {availableRegimenes.map(code => (
                      <option key={code} value={code}>
                        {REGIMEN_FISCAL_OPTIONS[code].label}
                      </option>
                    ))}
                  </FieldSelect>
                  <FieldTextInput
                    id="taxProfile_cpFiscal"
                    name="cpFiscal"
                    type="text"
                    label="Código postal del domicilio fiscal"
                    placeholder="04000"
                    maxLength={5}
                  />
                  {/* XOLOLO ADR-012 Fase A — estado y municipio fiscal
                      (deben coincidir con tu Constancia). Usado hoy para
                      heurística de zona fronteriza; en Fase B OPS verifica
                      inscripción al Padrón de Beneficiarios + CSF. */}
                  <FieldSelect
                    id="taxProfile_estadoFiscal"
                    name="estadoFiscal"
                    label="Estado del domicilio fiscal"
                  >
                    <option value="">— Elige tu estado —</option>
                    {ESTADOS_MX.map(estado => (
                      <option key={estado} value={estado}>
                        {estado}
                      </option>
                    ))}
                  </FieldSelect>
                  <FieldTextInput
                    id="taxProfile_municipioFiscal"
                    name="municipioFiscal"
                    type="text"
                    label="Municipio o alcaldía del domicilio fiscal"
                    placeholder="Tijuana"
                  />
                  {isFronteraCandidate({
                    municipioFiscal: values?.municipioFiscal,
                    estadoFiscal: values?.estadoFiscal,
                  }) ? (
                    <div className={css.fronteraBanner}>
                      <strong>Posible zona fronteriza detectada.</strong>
                      <p>
                        Tu municipio aparece en el decreto de estímulo IVA 8% de región
                        fronteriza. Para aplicar la tasa reducida en tus ventas necesitas estar
                        inscrito al Padrón de Beneficiarios del Estímulo ante el SAT. Súbenos tu
                        CSF, comprobante de domicilio y acuse de inscripción desde el panel de
                        OPS para activarte. Mientras tanto, el IVA aplicable sigue en 16%.
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          <p className={css.declaration}>
            Al guardar, declaro bajo protesta de decir verdad que la información es correcta y
            acepto que Xololo la use para calcular las retenciones SAT que correspondan a mis
            ventas.
          </p>

          <Button
            type="submit"
            className={css.submitButton}
            inProgress={updateInProgress}
            disabled={submitDisabled}
            ready={submitReady}
          >
            Guardar perfil fiscal
          </Button>
        </Form>
      );
    }}
  />
);

export default TaxProfileForm;
