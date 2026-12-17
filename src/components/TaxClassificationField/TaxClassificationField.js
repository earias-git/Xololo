import React, { useEffect } from 'react';
import { useForm } from 'react-final-form';

import { FieldCheckbox, FieldSelect } from '../index';
import {
  CLASSIFICATION_GROUPS,
  TAX_CLASSIFICATIONS,
  getClassificationByCode,
} from '../../util/xololoTaxClassification';
import { isArt9IVCompatibleWithRegimen } from '../../util/xololoRegimenFiscal';

import css from './TaxClassificationField.module.css';

// XOLOLO: campo de clasificación fiscal especial para el form de Pricing.
//
// COHERENCIA condition ↔ clasificación fiscal:
//   - condition === 'used': el componente NO renderiza el checkbox manual;
//     Art. 9 IV se auto-aplica desde xololoSellerMode.resolveUsedGoodsOverride
//     cuando también personType='individual'. Muestra una nota informativa
//     con el manifiesto bajo protesta.
//   - condition === 'new': se renderiza el checkbox + dropdown normal, pero
//     el catálogo filtra las clasificaciones con `requiresUsed: true` (hoy
//     sólo Art. 9 IV) porque son incompatibles con producto nuevo.
//
// Datos persistidos (al submit del form):
//   publicData.taxClassification = {
//     code: 'exento_9_iv' | 'tasa_cero_...' | ...,
//     declaredAt: ISO timestamp,
//     declarationAccepted: true,                       // manifiesto bajo protesta
//     declarationTermsVersion: 'v1-2026-10',
//     reviewStatus: 'pending',                         // gate antifraude #39
//   }
//
// Mientras reviewStatus !== 'approved', el preview sigue mostrando el default
// conservador. Al aprobarse en /ops, el override toma efecto.
//
// Props:
//   formId: prefix para IDs de los fields.
//   checkboxName: nombre del field del checkbox (default 'hasTaxSpecialClassification').
//   codeName: nombre del field del dropdown (default 'taxClassificationCode').
//   acceptanceName: nombre del field del checkbox de manifiesto (default 'taxClassificationAccepted').
//   values: form values (necesarios para el render condicional).
//   condition: 'new' | 'used' — se usa para filtrar el catálogo o esconder la UI.
//   sellerMode + regimenFiscal: ADR-010. Art. 9-IV SÓLO aplica a quien
//     NO enajena como empresa. El régimen fiscal SAT es la fuente de
//     verdad (hoy auto-declarado por el seller; mañana validado con
//     Constancia SAT por Gigstack). Se deriva el personType efectivo
//     internamente; `personType` auto-declarado se ignora.
const DECLARATION_TERMS_VERSION = 'v1-2026-10';

const TaxClassificationField = props => {
  const {
    formId = 'TaxClassificationField',
    checkboxName = 'hasTaxSpecialClassification',
    codeName = 'taxClassificationCode',
    acceptanceName = 'taxClassificationAccepted',
    values = {},
    condition,
    sellerMode,
    regimenFiscal,
  } = props;

  const isUsed = condition === 'used';
  const isEnabled = !!values[checkboxName];
  const selectedCode = values[codeName];
  const selectedEntry = getClassificationByCode(selectedCode);
  const acceptanceChecked = !!values[acceptanceName];

  // ADR-010: ¿este seller puede siquiera declarar Art. 9-IV? Sólo si su
  // régimen efectivo lo compatibiliza (no es empresa). casual_reseller
  // siempre califica; en store se mira el régimen fiscal literal.
  // Art. 9-IV solo es ofrecible a quien no enajena como empresa.
  // casual_reseller siempre califica (declaración de ocasionalidad);
  // store depende del régimen fiscal del perfil.
  const art9IVAllowed =
    sellerMode === 'casual_reseller' || isArt9IVCompatibleWithRegimen(regimenFiscal);

  // XOLOLO: auto-selección al marcar 'Usado / segunda mano'.
  // Cuando `condition` pasa a 'used':
  //   1. Marca el checkbox 'hasTaxSpecialClassification' si no lo está.
  //   2. Setea el código a EXENTO_9_IV si no hay otro ya seleccionado.
  //   3. Pre-marca el manifiesto bajo protesta.
  // Cuando `condition` vuelve a 'new':
  //   - Si el código actual es EXENTO_9_IV (incompatible con nuevo), lo
  //     limpia y desmarca el checkbox + aceptación.
  //   - Si el código actual es OTRO (ej. tasa 0% Art. 2-A), lo conserva.
  const form = useForm();
  useEffect(() => {
    if (!form) return;
    if (isUsed && art9IVAllowed) {
      // Auto-marca Art. 9-IV solo si el régimen lo permite.
      if (!isEnabled) form.change(checkboxName, true);
      if (!selectedCode) form.change(codeName, TAX_CLASSIFICATIONS.EXENTO_9_IV);
      if (!acceptanceChecked) form.change(acceptanceName, true);
    } else {
      // condition !== 'used' O régimen empresarial — si estaba Art. 9
      // IV, limpiar. ADR-010: el régimen empresarial invalida un
      // override Art. 9-IV aunque haya sido aprobado antes por OPS.
      if (selectedCode === TAX_CLASSIFICATIONS.EXENTO_9_IV) {
        form.change(codeName, '');
        form.change(checkboxName, false);
        form.change(acceptanceName, false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isUsed, art9IVAllowed]);

  // Catálogo del dropdown. Art. 9-IV requiere condition=used Y régimen
  // no empresarial (ADR-010); cualquier otra combinación la oculta.
  const renderOption = code => {
    const entry = getClassificationByCode(code);
    if (!entry) return null;
    if (entry.requiresUsed && !isUsed) return null;
    if (code === TAX_CLASSIFICATIONS.EXENTO_9_IV && !art9IVAllowed) return null;
    return (
      <option key={code} value={code}>
        {entry.label}
      </option>
    );
  };

  return (
    <div className={css.root}>
      <FieldCheckbox
        id={`${formId}_${checkboxName}`}
        name={checkboxName}
        label="Mi producto tiene clasificación fiscal especial (tasa 0% o exento)"
      />

      {isEnabled ? (
        <div className={css.body}>
          <p className={css.help}>
            Por default aplicamos IVA 16% a tu producto. Si pertenece a los supuestos de la Ley del
            IVA (Art. 2-A o Art. 9) o es un servicio exento (Art. 15), elígelo aquí. Tu declaración
            entrará a revisión de Xololo para proteger a toda la plataforma de clasificaciones
            incorrectas ante el SAT.
          </p>

          <FieldSelect
            id={`${formId}_${codeName}`}
            name={codeName}
            label="Tipo de clasificación fiscal"
          >
            <option value="">— Elige una clasificación —</option>
            {CLASSIFICATION_GROUPS.map(group => {
              const items = group.items.map(renderOption).filter(Boolean);
              if (items.length === 0) return null;
              return (
                <optgroup key={group.label} label={group.label}>
                  {items}
                </optgroup>
              );
            })}
          </FieldSelect>

          {selectedEntry ? (
            <>
              <div className={css.description}>
                <strong>{selectedEntry.label}</strong>
                <p>{selectedEntry.description}</p>
              </div>
              <div className={css.reviewNotice}>
                <strong>Nota:</strong> esta clasificación entrará a revisión por Xololo antes de
                aplicarse. Mientras tanto tu listing se publica y se calcula con IVA 16% default. Al
                aprobarse recibirás una notificación y el payout mostrado abajo se recalculará.
              </div>
              <div className={css.acceptanceBlock}>
                <FieldCheckbox
                  id={`${formId}_${acceptanceName}`}
                  name={acceptanceName}
                  label={
                    'Declaro bajo protesta de decir verdad que esta clasificación fiscal es correcta y asumo ser el único responsable ante el SAT por esta manifestación. Acepto los Términos y Condiciones de Xololo (' +
                    DECLARATION_TERMS_VERSION +
                    ').'
                  }
                />
                {!acceptanceChecked ? (
                  <p className={css.acceptanceHint}>
                    Para publicar con clasificación especial, debes aceptar el manifiesto. Si no lo
                    marcas, el listing se publicará con IVA 16% default.
                  </p>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default TaxClassificationField;

// XOLOLO: expuesto para que los paneles usen el mismo string al guardar
// publicData.taxClassification.declarationTermsVersion.
export { DECLARATION_TERMS_VERSION };
