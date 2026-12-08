import React, { useState } from 'react';
import { Form as FinalForm, Field } from 'react-final-form';
import classNames from 'classnames';

import * as validators from '../../../util/validators';

import { Form, PrimaryButton, FieldTextInput, FieldSelect } from '../../../components';

import categoriesDefault from '../../../config/categories';

import ImageUploadField from './ImageUploadField';
import StorefrontPreview from '../StorefrontPreview/StorefrontPreview';
import ThemeSelector from '../ThemeSelector/ThemeSelector';
import css from './ManageStoreForm.module.css';

// XOLOLO 2026-12-08 — fuente de verdad en src/config/categories.js.
// Excluimos 'segunda-mano' (es condición transversal, no categoría
// real — ver comentario en categories.js). Alfabetizadas por label
// en español para que el dropdown sea escaneable.
const STORE_CATEGORIES = categoriesDefault
  .filter(c => c.id !== 'segunda-mano')
  .map(c => ({ value: c.id, label: c.label }))
  .sort((a, b) => a.label.localeCompare(b.label, 'es-MX'));

// XOLOLO: form controls to edit the seller's storefront branding.
// Todos los inputs escriben en publicData. La validación es cliente
// (opcional) — el server valida al persistir.

const RESERVED_SLUGS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'staging',
  'dev',
  'test',
  'mail',
  'blog',
  'docs',
  'help',
  'my',
  'account',
  'stripe',
]);

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

// Paleta curada de colores primarios. 32 tonos organizados en 4 familias
// (verdes, naranja/cálidos, azules, morado/rosa) con 8 tonos cada una,
// para que el seller pueda ver de un vistazo qué opción le queda a su
// marca sin tener que pensar en códigos HEX.
const PRIMARY_PALETTE = [
  // Verdes / naturaleza (8)
  '#166534',
  '#15803d',
  '#1f8f52',
  '#0f7a3f',
  '#2ea44f',
  '#3fb56b',
  '#65a30d',
  '#4d7c0f',
  // Naranja / cálidos (8)
  '#7c2d12',
  '#c2410c',
  '#c8720f',
  '#e05a1a',
  '#f0932b',
  '#eb984e',
  '#eab308',
  '#ca8a04',
  // Azul / confianza (8)
  '#1e3a8a',
  '#1e40af',
  '#2563eb',
  '#0891b2',
  '#0ea5e9',
  '#0284c7',
  '#0369a1',
  '#164e63',
  // Morado / rosa (8)
  '#4c1d95',
  '#6d28d9',
  '#7c3aed',
  '#a855f7',
  '#c026d3',
  '#db2777',
  '#e11d48',
  '#be185d',
];

// Paleta secundaria — tonos más suaves y complementarios para acentos,
// bandas y fondos. Mismo orden y familias que la primaria (32 tonos)
// para que sea intuitivo combinar.
const SECONDARY_PALETTE = [
  // Verdes suaves
  '#86efac',
  '#6bcb8c',
  '#a8e6b8',
  '#7dd3a2',
  '#c4f0d4',
  '#bbf7d0',
  '#d9f99d',
  '#a3e635',
  // Naranja suaves
  '#fdba74',
  '#e4a856',
  '#f5b96f',
  '#fbcf94',
  '#ffe0b0',
  '#fed7aa',
  '#fde68a',
  '#facc15',
  // Azules suaves
  '#93c5fd',
  '#bfdbfe',
  '#a5f3fc',
  '#bae6fd',
  '#7dd3fc',
  '#cffafe',
  '#e0f2fe',
  '#dbeafe',
  // Morados/rosas suaves
  '#c4b5fd',
  '#e9d5ff',
  '#ddd6fe',
  '#fbcfe8',
  '#f5d0fe',
  '#fecdd3',
  '#fbb6ce',
  '#fda4af',
];

const validateSlug = value => {
  if (!value) return 'Nombre público requerido para tu tienda.';
  const v = String(value)
    .toLowerCase()
    .trim();
  if (!SLUG_PATTERN.test(v)) return 'Solo letras minúsculas, números y guiones. 2-40 caracteres.';
  if (RESERVED_SLUGS.has(v)) return 'Este nombre público está reservado. Elige otro.';
  return undefined;
};

const validateHex = value => {
  if (!value) return undefined;
  if (!/^#[0-9a-fA-F]{6}$/.test(String(value).trim())) return 'Formato HEX: #RRGGBB';
  return undefined;
};

const validateUrl = value => {
  if (!value) return undefined;
  try {
    const u = new URL(String(value).trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:')
      return 'Debe ser una URL http:// o https://';
    return undefined;
  } catch {
    return 'URL inválida';
  }
};

const validateWhatsapp = value => {
  if (!value) return undefined;
  const clean = String(value).replace(/[^\d]/g, '');
  if (clean.length < 10 || clean.length > 15) return 'Entre 10 y 15 dígitos, sin espacios ni "+"';
  return undefined;
};

const isValidHex = v => /^#[0-9a-fA-F]{6}$/.test(String(v || '').trim());
const isValidUrl = v => {
  if (!v) return false;
  try {
    const u = new URL(String(v).trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

// XOLOLO: componente de paleta con swatches — swap del selector de color.
// El seller ve una malla 4x4 de tonos aprobados, clickea el que le gusta
// y se pinta un check. También hay input HEX y color picker nativo para
// quien quiera un tono específico.
const PaletteField = ({ name, label, palette, defaultColor }) => {
  const [customOpen, setCustomOpen] = useState(false);

  return (
    <Field name={name} validate={validateHex}>
      {({ input, meta }) => {
        const current = (input.value || '').toLowerCase();
        const isInPalette = palette.some(c => c.toLowerCase() === current);
        const previewColor = isValidHex(current) ? current : defaultColor;

        return (
          <div className={css.paletteWrap}>
            <div className={css.paletteHeader}>
              <label className={css.paletteLabel}>{label}</label>
              <div className={css.palettePreview}>
                <span
                  className={css.paletteSwatchPreview}
                  style={{ backgroundColor: previewColor }}
                  aria-hidden="true"
                />
                <code className={css.paletteHex}>{previewColor}</code>
              </div>
            </div>

            <div className={css.paletteGrid}>
              {palette.map(color => {
                const isSelected = current === color.toLowerCase();
                return (
                  <button
                    key={color}
                    type="button"
                    className={classNames(css.paletteSwatch, {
                      [css.paletteSwatchSelected]: isSelected,
                    })}
                    style={{ backgroundColor: color }}
                    aria-label={`Elegir color ${color}`}
                    aria-pressed={isSelected}
                    onClick={() => input.onChange(color)}
                  >
                    {isSelected ? (
                      <span className={css.paletteCheck} aria-hidden="true">
                        ✓
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className={css.customToggle}
              onClick={() => setCustomOpen(o => !o)}
            >
              {customOpen
                ? '− Cerrar color personalizado'
                : isInPalette || !current
                ? '+ Usar un color propio (HEX o picker)'
                : '+ Editar mi color personalizado'}
            </button>

            {customOpen ? (
              <div className={css.customRow}>
                <input
                  type="color"
                  value={isValidHex(current) ? current : defaultColor}
                  onChange={e => input.onChange(e.target.value)}
                  className={css.colorPicker}
                  aria-label={`${label} — selector de color`}
                />
                <input
                  type="text"
                  {...input}
                  placeholder={defaultColor}
                  className={css.colorHexInput}
                  spellCheck={false}
                />
              </div>
            ) : null}

            {meta.touched && meta.error ? (
              <span className={css.fieldError}>{meta.error}</span>
            ) : null}
          </div>
        );
      }}
    </Field>
  );
};

// Preview vivo de la URL de la tienda ("tu-slug.xololo.mx ↗") mientras
// el seller teclea. Cuando el slug es válido queda linkeado y se abre
// en pestaña nueva.
const SlugPreview = ({ slug }) => {
  const clean = String(slug || '')
    .toLowerCase()
    .trim();
  const isValid = clean && SLUG_PATTERN.test(clean) && !RESERVED_SLUGS.has(clean);
  const isLocal = typeof window !== 'undefined' && /localhost/.test(window.location.hostname);
  const host = isLocal ? `${clean || 'tu-slug'}.localhost:3000` : `${clean || 'tu-slug'}.xololo.mx`;
  const href = isLocal ? `http://${host}` : `https://${host}`;

  return (
    <p className={css.hint}>
      Tu tienda quedará en{' '}
      {isValid ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className={css.hintLink}>
          <code className={css.code}>{host}</code> ↗
        </a>
      ) : (
        <code className={css.code}>{host}</code>
      )}
    </p>
  );
};

// XOLOLO: bloque estructurado de dirección (5 campos + título + hint).
// Se usa 3 veces en el form: legal, comercial, recolección. Los campos
// son sub-props del name padre (ej. name="legalAddress" → legalAddress.street,
// legalAddress.colonia, etc.). Final Form maneja objetos anidados nativos.
//
// XOLOLO D: `required` (opcional) valida que los 5 campos estén
// llenos. Cuando el bloque es "opcional" (ej. domicilio comercial que
// el seller marcó como "mismo que legal") no lo pasamos y el bloque
// no se renderea. Cuando SÍ se renderea, todos los campos son
// obligatorios: una dirección con street pero sin CP no sirve para
// cotizar envío ni cumplir SAT.
const AddressBlock = ({ name, title, hint, required = false }) => {
  const req = required ? validators.required('Este campo es requerido.') : undefined;
  const cp = required
    ? validators.composeValidators(validators.required('Este campo es requerido.'), v =>
        /^\d{5}$/.test(String(v || '').trim())
          ? undefined
          : 'Debe ser un código postal de 5 dígitos.'
      )
    : undefined;
  return (
    <div className={css.addressBlock}>
      <h4 className={css.addressBlockTitle}>{title}</h4>
      {hint ? <p className={css.hint}>{hint}</p> : null}
      <div className={css.addressGrid}>
        <FieldTextInput
          className={classNames(css.field, css.addressFieldWide)}
          type="text"
          id={`${name}.street`}
          name={`${name}.street`}
          label="Calle y número"
          placeholder="Ej. Av. Insurgentes Sur 1234"
          validate={req}
        />
        <FieldTextInput
          className={css.field}
          type="text"
          id={`${name}.colonia`}
          name={`${name}.colonia`}
          label="Colonia"
          placeholder="Ej. Del Valle"
          validate={req}
        />
        <FieldTextInput
          className={css.field}
          type="text"
          id={`${name}.postalCode`}
          name={`${name}.postalCode`}
          label="Código postal"
          placeholder="03100"
          maxLength={5}
          validate={cp}
        />
        <FieldTextInput
          className={css.field}
          type="text"
          id={`${name}.city`}
          name={`${name}.city`}
          label="Ciudad o municipio"
          placeholder="Ej. Xalapa"
          validate={req}
        />
        <FieldTextInput
          className={css.field}
          type="text"
          id={`${name}.state`}
          name={`${name}.state`}
          label="Estado"
          placeholder="Ej. Veracruz"
          validate={req}
        />
      </div>
    </div>
  );
};

const ManageStoreForm = props => {
  // XOLOLO Web Studio PR 2: props del modelo staging extraídas antes de
  // pasar a FinalForm — FF sólo pasa a su render las props que conoce,
  // así que para que estén disponibles las capturamos aquí en closure.
  const {
    hasDraft,
    onPublishDraft,
    onDiscardDraft,
    publishDraftInProgress,
    publishDraftError,
    draftPublished,
    discardDraftInProgress,
    discardDraftError,
    ...finalFormProps
  } = props;

  return (
  <FinalForm
    {...finalFormProps}
    render={formRenderProps => {
      const {
        className,
        handleSubmit,
        invalid,
        pristine,
        submitting,
        inProgress,
        ready,
        saveStoreError,
        values,
      } = formRenderProps;

      const submitInProgress = submitting || inProgress;
      const submitDisabled = invalid || pristine || submitInProgress;
      const anyActionInProgress =
        submitInProgress || publishDraftInProgress || discardDraftInProgress;

      return (
        <div className={classNames(className, css.layout)}>
        <Form className={css.form} onSubmit={handleSubmit}>
          <fieldset className={css.section}>
            <legend className={css.sectionTitle}>
              <span aria-hidden="true" className={css.sectionIcon}>
                🏷️
              </span>
              Identidad de tu tienda
            </legend>

            <FieldTextInput
              className={css.field}
              type="text"
              id="slug"
              name="slug"
              label="Nombre público — el subdominio de tu tienda"
              placeholder="mi-tienda"
              validate={validateSlug}
            />
            <SlugPreview slug={values?.slug} />

            <FieldTextInput
              className={css.field}
              type="text"
              id="shortDescription"
              name="shortDescription"
              label="Descripción corta"
              placeholder="Frase que aparece bajo el nombre de tu tienda"
              maxLength={120}
            />

            <FieldTextInput
              className={css.field}
              type="textarea"
              id="longDescription"
              name="longDescription"
              label="Sobre nosotros"
              placeholder="Cuéntanos quién eres, qué haces y por qué eliges Xololo"
              rows={5}
            />

            <FieldSelect
              className={css.field}
              id="primaryCategory"
              name="primaryCategory"
              label="Categoría principal de tu tienda"
            >
              <option value="">Selecciona una categoría</option>
              {STORE_CATEGORIES.map(c => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </FieldSelect>
          </fieldset>

          <fieldset className={css.section}>
            <legend className={css.sectionTitle}>
              <span aria-hidden="true" className={css.sectionIcon}>
                🎨
              </span>
              Look de tu tienda
            </legend>

            {/* XOLOLO Web Studio PR 3: selector de tema arriba de los
                color pickers. Elegir un tema auto-rellena los 2 colores. */}
            <ThemeSelector />

            {/* XOLOLO Web Studio: colores primario/secundario lado a lado
                en desktop para aprovechar el ancho del form. */}
            <div className={css.colorRow}>
              <PaletteField
                name="brandPrimaryColor"
                label="Color primario — botones y encabezados"
                palette={PRIMARY_PALETTE}
                defaultColor="#1f8f52"
              />
              <PaletteField
                name="brandSecondaryColor"
                label="Color secundario — bandas y detalles"
                palette={SECONDARY_PALETTE}
                defaultColor="#6bcb8c"
              />
            </div>

            <ImageUploadField
              name="logoUrl"
              kind="logo"
              label="Logo de tu tienda"
              hint="PNG con fondo transparente, alto ~200 px. Se muestra en el header de tu tienda en línea."
            />

            {/* XOLOLO Web Studio: 3 banners en una fila en desktop. */}
            <div className={css.bannerRow}>
              <ImageUploadField
                name="bannerUrl"
                kind="banner"
                label="Banner publicitario 1"
                hint="Imagen horizontal (1600 x 400 px recomendado). Aparece bajo el header de tu tienda en línea."
                aspectRatio="4 / 1"
              />

            <ImageUploadField
              name="bannerUrl2"
              kind="banner"
              label="Banner publicitario 2 (opcional)"
              hint="Si subes 2 o 3 banners, se muestran en un carrusel que rota automáticamente cada 6 segundos."
              aspectRatio="4 / 1"
            />

              <ImageUploadField
                name="bannerUrl3"
                kind="banner"
                label="Banner publicitario 3 (opcional)"
                hint="Tercer slide del carrusel — mismo formato horizontal 4 : 1."
                aspectRatio="4 / 1"
              />
            </div>
          </fieldset>

          <fieldset className={css.section}>
            <legend className={css.sectionTitle}>
              <span aria-hidden="true" className={css.sectionIcon}>
                📱
              </span>
              Contacto directo
            </legend>

            <FieldTextInput
              className={css.field}
              type="text"
              id="whatsapp"
              name="whatsapp"
              label="WhatsApp"
              placeholder="521XXXXXXXXXX"
              validate={validateWhatsapp}
            />
            <p className={css.hint}>
              Formato internacional sin “+” ni espacios. México: empieza con 521 seguido del número
              a 10 dígitos.
            </p>

            <FieldTextInput
              className={css.field}
              type="text"
              id="instagram"
              name="instagram"
              label="Instagram — sin @"
              placeholder="mi_tienda"
            />

            <FieldTextInput
              className={css.field}
              type="text"
              id="facebook"
              name="facebook"
              label="Facebook — usuario o URL completa"
              placeholder="mitienda.oficial"
            />
            <p className={css.hint}>
              Puedes poner solo el usuario (<code>mitienda.oficial</code>) o la URL completa (
              <code>https://facebook.com/mitienda.oficial</code>).
            </p>
          </fieldset>

          <fieldset className={css.section}>
            <legend className={css.sectionTitle}>
              <span aria-hidden="true" className={css.sectionIcon}>
                📍
              </span>
              Datos legales y ubicaciones
            </legend>

            <FieldTextInput
              className={css.field}
              type="text"
              id="legalName"
              name="legalName"
              label="Razón social o nombre legal"
              placeholder="Ej. Mi Tienda S.A. de C.V. — o tu nombre completo si eres persona física"
              maxLength={140}
            />

            {/* XOLOLO: 3 direcciones — legal (SAT), comercial (storefront)
                y recolección (Skydropx). Los checkboxes "misma que legal"
                auto-rellenan al marcarse. Ver docs/LOGISTICS_V1.md §1. */}
            <AddressBlock
              name="legalAddress"
              title="Domicilio legal (SAT)"
              hint="Debe coincidir con tu Constancia de Situación Fiscal del SAT. Se usa para facturación electrónica."
              required
            />

            <div className={css.addressSameRow}>
              <Field name="commercialSameAsLegal" type="checkbox">
                {({ input }) => (
                  <label className={css.addressSameLabel}>
                    <input {...input} type="checkbox" />
                    <span>Mi domicilio comercial es el mismo que el legal</span>
                  </label>
                )}
              </Field>
            </div>
            <Field name="commercialSameAsLegal" subscription={{ value: true }}>
              {({ input: { value: same } }) =>
                same ? null : (
                  <AddressBlock
                    name="commercialAddress"
                    title="Domicilio comercial"
                    hint="Dónde opera tu tienda físicamente. Aparece en el footer de tu tienda en línea con botón a Google Maps."
                    required
                  />
                )
              }
            </Field>

            <div className={css.addressSameRow}>
              <Field name="pickupSameAsLegal" type="checkbox">
                {({ input }) => (
                  <label className={css.addressSameLabel}>
                    <input {...input} type="checkbox" />
                    <span>El chofer del courier recolecta en mi domicilio legal</span>
                  </label>
                )}
              </Field>
            </div>
            <Field name="pickupSameAsLegal" subscription={{ value: true }}>
              {({ input: { value: same } }) =>
                same ? null : (
                  <AddressBlock
                    name="pickupAddress"
                    title="Domicilio de recolección"
                    hint="Desde aquí recoge el courier los paquetes. Puede ser tu bodega o cualquier punto distinto al legal."
                    required
                  />
                )
              }
            </Field>

            <FieldTextInput
              className={css.field}
              type="textarea"
              id="pickupReferences"
              name="pickupReferences"
              label="Referencias para el chofer (opcional pero útil)"
              placeholder="Ej. Portón azul junto a la panadería. Tocar timbre 2. Preguntar por María."
              rows={2}
              maxLength={280}
            />
          </fieldset>

          <fieldset className={css.section}>
            <legend className={css.sectionTitle}>
              <span aria-hidden="true" className={css.sectionIcon}>
                📅
              </span>
              Disponibilidad
            </legend>

            <FieldSelect
              className={css.field}
              id="showCalendar"
              name="showCalendar"
              label="Mostrar sección de disponibilidad en tu tienda en línea"
            >
              <option value="no">No mostrar</option>
              <option value="yes">Sí, mostrar calendario</option>
            </FieldSelect>
            <p className={css.hint}>
              Actívalo si vendes servicios con reserva por hora o por día. La sección aparece bajo
              el catálogo con las próximas fechas.
            </p>
          </fieldset>

          {saveStoreError ? (
            <p className={css.error}>
              No pudimos guardar los cambios. Intenta de nuevo o revisa que los datos sean válidos.
            </p>
          ) : null}
          {publishDraftError ? (
            <p className={css.error}>
              No pudimos publicar tu diseño. Intenta de nuevo en un momento.
            </p>
          ) : null}
          {discardDraftError ? (
            <p className={css.error}>
              No pudimos descartar el borrador. Intenta de nuevo en un momento.
            </p>
          ) : null}
          {ready ? (
            <p className={css.success}>
              Borrador guardado. Para que tus clientes lo vean, publica tu diseño abajo.
            </p>
          ) : null}
          {draftPublished ? (
            <p className={css.success}>Diseño publicado. Tu tienda en línea está actualizada.</p>
          ) : null}

          <PrimaryButton
            className={css.submit}
            type="submit"
            inProgress={submitInProgress}
            disabled={submitDisabled}
            ready={ready}
          >
            Guardar borrador
          </PrimaryButton>

          {/* XOLOLO Web Studio PR 2: status card del modelo staging.
              - Si hay draft activo: card ámbar + botón Publicar + Descartar.
              - Si no: card verde "Tu diseño está publicado". */}
          {hasDraft ? (
            <div className={css.draftCard} data-tone="draft">
              <div className={css.draftCardHead}>
                <span className={css.draftPill}>BORRADOR</span>
                <p className={css.draftTitle}>Tus clientes aún no ven estos cambios</p>
              </div>
              <p className={css.draftBody}>
                Guardaste cambios en el diseño. Siguen aquí hasta que publiques o descartes.
              </p>
              <div className={css.draftActions}>
                <PrimaryButton
                  type="button"
                  onClick={onPublishDraft}
                  inProgress={publishDraftInProgress}
                  disabled={anyActionInProgress}
                  className={css.draftPublishBtn}
                >
                  Publicar diseño
                </PrimaryButton>
                <button
                  type="button"
                  onClick={onDiscardDraft}
                  disabled={anyActionInProgress}
                  className={css.draftDiscardBtn}
                >
                  Descartar borrador
                </button>
              </div>
            </div>
          ) : (
            <div className={css.draftCard} data-tone="published">
              <div className={css.draftCardHead}>
                <span className={css.publishedPill}>PUBLICADO</span>
                <p className={css.draftTitle}>Tu diseño está en vivo</p>
              </div>
              <p className={css.draftBody}>
                Cualquier cambio que hagas se guarda como borrador primero. Nada se ve en tu
                tienda hasta que pulses "Publicar diseño".
              </p>
            </div>
          )}
        </Form>
        {/* XOLOLO Web Studio PR 1: preview en vivo a la derecha, sticky
            en desktop, stacked arriba en mobile. Lee values del Final
            Form para re-renderear al vuelo. */}
        <div className={css.previewColumn}>
          <StorefrontPreview
            brandPrimaryColor={values?.brandPrimaryColor}
            brandSecondaryColor={values?.brandSecondaryColor}
            logoUrl={values?.logoUrl}
            bannerUrl={values?.bannerUrl}
            slug={values?.slug}
            storeName={values?.slug}
            storefrontTheme={values?.storefrontTheme}
          />
        </div>
        </div>
      );
    }}
  />
  );
};

export default ManageStoreForm;
