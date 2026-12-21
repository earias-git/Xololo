// XOLOLO 2026-12-10 → 2026-12-21 — página pública /contacto (Ventas /
// Consultoría).
//
// Form para PROSPECTOS que quieren vender en Xololo o conocer la
// plataforma. Público — no requiere login. Topics restringidos a
// pre-venta (presentación, publicar, configurar, onboarding, OPF, otro).
// Modalidades de contacto con consultor: llamada o videollamada (la
// cita presencial se acuerda DESPUÉS del primer contacto, no desde el
// form).
//
// Users registrados que necesiten SOPORTE post-venta usan /soporte.
//
// El endpoint POST /api/contact/submit persiste en R2 y dispara:
//   · acuse al interesado (con CTA a agendar videollamada si aplica)
//   · aviso al consultor asignado
//   · aviso al inbox de OPS

import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import { Helmet } from 'react-helmet-async';
import { Form as FinalForm, FormSpy } from 'react-final-form';

import { apiBaseUrl } from '../../util/api';
import { isScrollingDisabled } from '../../ducks/ui.duck';
import {
  Page,
  LayoutSingleColumn,
  Form,
  FieldTextInput,
  FieldSelect,
  FieldCheckbox,
  PrimaryButton,
} from '../../components';
import TopbarContainer from '../TopbarContainer/TopbarContainer';
import FooterContainer from '../FooterContainer/FooterContainer';

import css from './ContactPage.module.css';

// Mismo set que el backend valida. Si cambia aquí, cambia el Set
// MX_STATES en server/api/contact.js.
const MX_STATES = [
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

// XOLOLO 2026-12-21 — /contacto es el form de VENTAS / CONSULTORÍA.
// Solo topics pre-venta aquí. Los topics post-venta (envíos, pagos,
// reportar problema) viven en /soporte y requieren login.
const TOPICS = [
  { value: 'presentacion_xololo', label: 'Presentación Xololo' },
  { value: 'publicar_producto', label: 'Publicar un producto' },
  { value: 'configurar_tienda', label: 'Configurar mi tienda' },
  { value: 'onboarding', label: 'Onboarding de mi tienda' },
  { value: 'comunidad_opf', label: 'Comunidad OPF (Sector Verde)' },
  { value: 'comprar_seguro', label: 'Comprar con seguridad' },
  { value: 'otro', label: 'Otro' },
];

// Topics donde ofrecemos agendar con consultor (coincide con
// SELLER_PROSPECT_TOPICS en server/api-util/contactTopics.js). Para
// comprar_seguro / otro guardamos el mensaje pero no mostramos las
// modalidades de contacto directo con consultor.
const SELLER_PROSPECT_TOPICS = [
  'presentacion_xololo',
  'publicar_producto',
  'configurar_tienda',
  'onboarding',
  'comunidad_opf',
];
const isSellerProspectTopic = t => SELLER_PROSPECT_TOPICS.includes(t);

const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());

// XOLOLO 2026-12-14 — teléfono requerido con prefijo MX (+52). El
// prefijo se muestra como texto fijo en la UI; aquí validamos solo los
// 10 dígitos que el user teclea. En submit concatenamos.
const normalizePhoneDigits = s =>
  String(s == null ? '' : s).replace(/\D+/g, '').slice(0, 10);

const validate = values => {
  const errors = {};
  if (!values.name || values.name.trim().length < 2) errors.name = 'Escribe tu nombre.';
  if (!values.email) errors.email = 'Correo requerido.';
  else if (!isEmail(values.email)) errors.email = 'Correo no válido.';
  const digits = normalizePhoneDigits(values.phone);
  if (!digits) errors.phone = 'Teléfono requerido.';
  else if (digits.length !== 10) errors.phone = 'Teléfono MX a 10 dígitos.';
  if (!values.message || values.message.trim().length < 5)
    errors.message = 'Cuéntanos un poco más (mínimo 5 caracteres).';
  return errors;
};

const ContactPage = () => {
  const scrollingDisabled = useSelector(isScrollingDisabled);
  const [sentFolio, setSentFolio] = useState(null);
  const [submitError, setSubmitError] = useState(null);

  const handleSubmit = async values => {
    setSubmitError(null);
    try {
      // PR 5 + 2026-12-14 → 2026-12-21: contactPreferences es un array
      // con las modalidades que el prospecto acepta (call, video).
      // Se eliminó 'inperson' — la cita presencial se acuerda después
      // del primer contacto con el consultor, no desde el form.
      // wantsConsultant queda como señal derivada = true si eligió al
      // menos una, para no romper el resto del CRM que ya lo lee.
      const topic = values.topic || 'otro';
      const prefsRaw = Array.isArray(values.contactPreferences)
        ? values.contactPreferences
        : [];
      const ALLOWED_PREFS = ['call', 'video'];
      const contactPreferences = isSellerProspectTopic(topic)
        ? prefsRaw.filter(p => ALLOWED_PREFS.includes(p))
        : [];
      const wantsConsultant = contactPreferences.length > 0;
      const phoneDigits = normalizePhoneDigits(values.phone);
      const phone = phoneDigits ? `+52 ${phoneDigits}` : '';
      const res = await fetch(`${apiBaseUrl()}/api/contact/submit`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: values.name,
          email: values.email,
          phone,
          state: values.state || '',
          topic,
          message: values.message,
          wantsConsultant,
          contactPreferences,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        const msg =
          data?.error === 'email_invalid'
            ? 'El correo que escribiste no es válido.'
            : data?.error === 'phone_required'
            ? 'Teléfono requerido.'
            : data?.error === 'phone_invalid'
            ? 'Teléfono inválido. Debe ser 10 dígitos de México.'
            : data?.error === 'message_too_short'
            ? 'Tu mensaje es muy corto. Cuéntanos un poco más.'
            : 'No pudimos enviar tu mensaje. Intenta otra vez en unos minutos.';
        setSubmitError(msg);
        return;
      }
      setSentFolio(data.folio || '—');
    } catch (e) {
      setSubmitError('No hay conexión. Verifica tu internet y vuelve a intentar.');
    }
  };

  return (
    <Page title="Ventas / Consultoría · Xololo" scrollingDisabled={scrollingDisabled}>
      <Helmet>
        <meta name="description" content="Habla con un consultor Xololo antes de empezar: presentación, publicar un producto, configurar tu tienda o integrarte a una comunidad." />
      </Helmet>
      <LayoutSingleColumn topbar={<TopbarContainer />} footer={<FooterContainer />}>
        <div className={css.root}>
          <header className={css.header}>
            <h1 className={css.title}>Ventas / Consultoría</h1>
            <p className={css.subtitle}>
              Para quienes están evaluando vender en Xololo, quieren publicar su primer
              producto, configurar su tienda o unirse a una comunidad. Te asignamos un
              consultor por región y especialidad.
            </p>
            <p className={css.supportHint}>
              ¿Ya tienes cuenta y necesitas ayuda con tu tienda, pedidos, cobros o
              envíos? Ve a <a href="/soporte">Soporte</a>.
            </p>
          </header>

          {sentFolio ? (
            <section className={css.card}>
              <h2 className={css.cardTitle}>¡Recibido!</h2>
              <p>
                Guardamos tu mensaje con el folio <strong>{sentFolio}</strong>. Revisa tu
                correo: ya te mandamos el acuse de recibo. Un consultor de Xololo te
                escribirá lo antes posible.
              </p>
            </section>
          ) : (
            <FinalForm
              onSubmit={handleSubmit}
              validate={validate}
              render={({ handleSubmit: hs, submitting, invalid }) => (
                <Form onSubmit={hs} className={css.form}>
                  <FieldTextInput
                    id="contact-name"
                    name="name"
                    label="Tu nombre *"
                    type="text"
                    autoComplete="name"
                  />

                  <div className={css.row}>
                    <FieldTextInput
                      id="contact-email"
                      name="email"
                      label="Correo *"
                      type="email"
                      autoComplete="email"
                      className={css.col}
                    />
                    <div className={css.col}>
                      <label className={css.phoneLabel} htmlFor="contact-phone">
                        Teléfono *
                      </label>
                      <div className={css.phoneWrap}>
                        <span className={css.phonePrefix}>+52</span>
                        <FieldTextInput
                          id="contact-phone"
                          name="phone"
                          type="tel"
                          autoComplete="tel-national"
                          inputMode="numeric"
                          maxLength={13}
                          placeholder="10 dígitos"
                          className={css.phoneInput}
                          parse={v => (v || '').replace(/\D+/g, '').slice(0, 10)}
                        />
                      </div>
                    </div>
                  </div>

                  <div className={css.row}>
                    <FieldSelect
                      id="contact-state"
                      name="state"
                      label="Estado"
                      className={css.col}
                    >
                      <option value="">Elige tu estado…</option>
                      {MX_STATES.map(s => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </FieldSelect>
                    <FieldSelect
                      id="contact-topic"
                      name="topic"
                      label="Tema"
                      className={css.col}
                    >
                      <option value="">¿De qué quieres hablar?</option>
                      {TOPICS.map(t => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </FieldSelect>
                  </div>

                  <FieldTextInput
                    id="contact-message"
                    name="message"
                    label="Tu mensaje *"
                    type="textarea"
                    placeholder="Cuéntanos qué necesitas. Mientras más contexto, mejor te podemos ayudar."
                  />

                  {/* PR 5 + 2026-12-14: modalidad de contacto con
                     consultor. Solo se muestra cuando el topic es
                     seller-prospect. Multi-select — el prospecto puede
                     elegir una, varias o ninguna. Si marca videollamada
                     recibe link al scheduler; el resto queda registrado
                     como preferencia para que el consultor contacte. */}
                  <FormSpy subscription={{ values: true }}>
                    {({ values }) =>
                      isSellerProspectTopic(values.topic) ? (
                        <div className={css.consultantCta}>
                          <div className={css.consultantCtaTitle}>
                            ¿Quieres que un consultor Xololo te contacte? Elige cómo:
                          </div>
                          <div className={css.consultantPrefsGrid}>
                            <FieldCheckbox
                              id="contact-pref-call"
                              name="contactPreferences"
                              value="call"
                              label="📞 Llamada telefónica"
                            />
                            <FieldCheckbox
                              id="contact-pref-video"
                              name="contactPreferences"
                              value="video"
                              label="🎥 Videollamada (Meet)"
                            />
                          </div>
                          <p className={css.consultantHint}>
                            Puedes marcar una, las dos o ninguna. Si eliges videollamada te
                            mandamos el link del scheduler para agendar en los horarios del
                            consultor; para llamada el consultor te contacta directo. Es
                            gratis. Si después quieren verse en persona, lo acuerdan directo
                            con el consultor.
                          </p>
                        </div>
                      ) : null
                    }
                  </FormSpy>

                  {submitError ? <div className={css.error}>{submitError}</div> : null}

                  <div className={css.actions}>
                    <PrimaryButton type="submit" disabled={submitting || invalid}>
                      {submitting ? 'Enviando…' : 'Enviar mensaje'}
                    </PrimaryButton>
                  </div>

                  <p className={css.privacy}>
                    Usamos tus datos únicamente para atenderte. No los compartimos con
                    terceros fuera de Xololo.
                  </p>
                </Form>
              )}
            />
          )}
        </div>
      </LayoutSingleColumn>
    </Page>
  );
};

export default ContactPage;
