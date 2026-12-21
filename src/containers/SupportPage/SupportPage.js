// XOLOLO 2026-12-11 → 2026-12-21 — página /soporte.
//
// Login required. Users ya registrados (buyers, casual_resellers, stores
// y colaboradores) abren tickets de soporte post-venta desde aquí.
//
//   - Topic + mensaje (requeridos).
//   - Estado opcional (ayuda al motor de asignación cuando no hay
//     stickiness previa).
//   - "¿Quieres hablar con un consultor?" — call / video (NO presencial;
//     la cita en persona se acuerda después del primer contacto). Esto
//     conserva las "funciones de ventas" dentro del form de soporte:
//     un seller puede necesitar hablar con su consultor sin salirse a
//     /contacto.
//   - Lista de mis tickets con estado (abierto / cerrado).
//
// El server usa sdk.currentUser.show() para verificar email + userId.
// Reusa la infraestructura del CRM: motor de asignación con regla
// stickiness_user. El consultor que capturó al seller también lo atiende
// aquí.

import React, { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { Helmet } from 'react-helmet-async';

import { apiBaseUrl } from '../../util/api';
import { isScrollingDisabled } from '../../ducks/ui.duck';
import {
  Page,
  LayoutSingleColumn,
} from '../../components';
import TopbarContainer from '../TopbarContainer/TopbarContainer';
import FooterContainer from '../FooterContainer/FooterContainer';

import css from './SupportPage.module.css';

// Topics post-venta útiles para el seller. No incluimos los pre-venta
// (comprar_seguro) que no aplican.
const TOPICS = [
  { value: 'onboarding', label: 'Onboarding de mi tienda' },
  { value: 'publicar_producto', label: 'No puedo publicar un producto' },
  { value: 'configurar_tienda', label: 'Problema configurando mi tienda' },
  { value: 'envios', label: 'Problema con envíos / paquetería' },
  { value: 'pagos', label: 'Problema con mis cobros o pagos' },
  { value: 'comunidad_opf', label: 'Comunidad OPF' },
  { value: 'reportar_problema', label: 'Reportar un problema' },
  { value: 'otro', label: 'Otro' },
];

// Mismo catálogo que /contacto. Opcional aquí — el motor de asignación
// prefiere stickiness_user (consultor histórico del seller). Solo entra
// como tiebreaker si el user nunca tuvo consultor y marca state.
const MX_STATES = [
  'Aguascalientes', 'Baja California', 'Baja California Sur', 'Campeche',
  'Chiapas', 'Chihuahua', 'Ciudad de México', 'Coahuila', 'Colima',
  'Durango', 'Estado de México', 'Guanajuato', 'Guerrero', 'Hidalgo',
  'Jalisco', 'Michoacán', 'Morelos', 'Nayarit', 'Nuevo León', 'Oaxaca',
  'Puebla', 'Querétaro', 'Quintana Roo', 'San Luis Potosí', 'Sinaloa',
  'Sonora', 'Tabasco', 'Tamaulipas', 'Tlaxcala', 'Veracruz', 'Yucatán',
  'Zacatecas',
];

const STATUS_LABEL = {
  open: 'Abierto',
  in_progress: 'En proceso',
  closed: 'Cerrado',
};

const STATUS_COLOR = {
  open: '#d97706',
  in_progress: '#2563eb',
  closed: '#065f46',
};

const timeAgo = iso => {
  if (!iso) return '—';
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60000);
  if (min < 60) return `hace ${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h}h`;
  const d = Math.floor(h / 24);
  return `hace ${d}d`;
};

const SupportPage = () => {
  const scrollingDisabled = useSelector(isScrollingDisabled);
  const currentUser = useSelector(s => s.user?.currentUser);
  const [tickets, setTickets] = useState({ loading: true, items: [], error: null });
  const [form, setForm] = useState({
    topic: 'reportar_problema',
    message: '',
    state: '',
    wantsConsultant: false,
    prefCall: false,
    prefVideo: false,
  });
  const [sending, setSending] = useState(false);
  const [sentFolio, setSentFolio] = useState(null);

  const loadMyTickets = () => {
    setTickets({ loading: true, items: [], error: null });
    fetch(`${apiBaseUrl()}/api/support/my-tickets`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        if (!d.ok) {
          setTickets({ loading: false, items: [], error: d.error || 'load_failed' });
          return;
        }
        setTickets({ loading: false, items: d.items || [], error: null });
      })
      .catch(e => setTickets({ loading: false, items: [], error: e.message }));
  };

  useEffect(() => {
    if (currentUser?.id?.uuid) loadMyTickets();
  }, [currentUser?.id?.uuid]);

  const submit = async () => {
    if (!form.message || form.message.trim().length < 5) {
      alert('Cuéntanos un poco más — mínimo 5 caracteres.');
      return;
    }
    setSending(true);
    try {
      const contactPreferences = [];
      if (form.wantsConsultant && form.prefCall) contactPreferences.push('call');
      if (form.wantsConsultant && form.prefVideo) contactPreferences.push('video');
      const res = await fetch(`${apiBaseUrl()}/api/support/submit`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: form.topic,
          message: form.message,
          state: form.state || '',
          contactPreferences,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        alert(
          data?.error === 'not_authenticated'
            ? 'Necesitas iniciar sesión primero.'
            : data?.error === 'message_too_short'
            ? 'Cuéntanos un poco más — mínimo 5 caracteres.'
            : 'No pudimos enviar tu ticket. Intenta otra vez.'
        );
        return;
      }
      setSentFolio(data.folio);
      setForm({
        topic: 'reportar_problema',
        message: '',
        state: '',
        wantsConsultant: false,
        prefCall: false,
        prefVideo: false,
      });
      loadMyTickets();
    } finally {
      setSending(false);
    }
  };

  const loggedIn = !!currentUser?.id?.uuid;

  return (
    <Page title="Soporte · Xololo" scrollingDisabled={scrollingDisabled}>
      <Helmet>
        <meta name="description" content="Soporte Xololo para usuarios registrados: problemas con tu tienda, cobros, envíos o pedidos." />
      </Helmet>
      <LayoutSingleColumn topbar={<TopbarContainer />} footer={<FooterContainer />}>
        <div className={css.root}>
          <header className={css.header}>
            <h1 className={css.title}>Soporte Xololo</h1>
            <p className={css.subtitle}>
              Para usuarios registrados: problemas con tu tienda, cobros, envíos o pedidos.
              Un consultor Xololo te responde al correo que tienes registrado.
            </p>
            <p className={css.salesHint}>
              ¿Estás evaluando vender en Xololo o quieres conocer la plataforma antes de
              registrarte? Ve a <a href="/contacto">Ventas / Consultoría</a>.
            </p>
          </header>

          {!loggedIn ? (
            <section className={css.card}>
              <h2 className={css.cardTitle}>Inicia sesión</h2>
              <p>
                Para abrir un ticket de soporte necesitas estar dentro de Xololo. Si aún
                no tienes cuenta y quieres conocer Xololo, ve a{' '}
                <a href="/contacto">Ventas / Consultoría</a>. Si ya tenías cuenta y no
                puedes entrar, escríbenos a{' '}
                <a href="mailto:hola@xololo.mx">hola@xololo.mx</a>.
              </p>
            </section>
          ) : sentFolio ? (
            <section className={css.card}>
              <h2 className={css.cardTitle}>¡Recibido!</h2>
              <p>
                Guardamos tu ticket con folio <strong>{sentFolio}</strong>. Un consultor
                te escribirá a <strong>{currentUser.attributes?.email}</strong>.
              </p>
              <button type="button" className={css.inlineBtn} onClick={() => setSentFolio(null)}>
                Abrir otro ticket
              </button>
            </section>
          ) : (
            <section className={css.card}>
              <h2 className={css.cardTitle}>Nuevo ticket</h2>
              <label className={css.label}>
                ¿De qué se trata?
                <select
                  className={css.select}
                  value={form.topic}
                  onChange={e => setForm({ ...form, topic: e.target.value })}
                >
                  {TOPICS.map(t => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </label>
              <label className={css.label}>
                Estado (opcional)
                <select
                  className={css.select}
                  value={form.state}
                  onChange={e => setForm({ ...form, state: e.target.value })}
                >
                  <option value="">Elige tu estado…</option>
                  {MX_STATES.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className={css.label}>
                Cuéntanos qué necesitas
                <textarea
                  className={css.textarea}
                  rows={5}
                  value={form.message}
                  onChange={e => setForm({ ...form, message: e.target.value })}
                  placeholder="Mientras más contexto nos des, mejor te ayudamos."
                />
              </label>

              {/* XOLOLO 2026-12-21 — el form de soporte conserva las
                 "funciones de ventas": seller puede pedir contacto
                 directo con consultor por llamada o videollamada. La
                 cita presencial se acuerda después del primer contacto
                 con el consultor, no desde aquí. */}
              <div className={css.consultantBlock}>
                <label className={css.checkboxRow}>
                  <input
                    type="checkbox"
                    checked={form.wantsConsultant}
                    onChange={e =>
                      setForm({
                        ...form,
                        wantsConsultant: e.target.checked,
                        // Al desactivar, limpia también las modalidades.
                        prefCall: e.target.checked ? form.prefCall : false,
                        prefVideo: e.target.checked ? form.prefVideo : false,
                      })
                    }
                  />
                  <span>¿Quieres que un consultor Xololo te contacte directo?</span>
                </label>
                {form.wantsConsultant ? (
                  <div className={css.prefsGrid}>
                    <label className={css.checkboxRow}>
                      <input
                        type="checkbox"
                        checked={form.prefCall}
                        onChange={e => setForm({ ...form, prefCall: e.target.checked })}
                      />
                      <span>📞 Llamada telefónica</span>
                    </label>
                    <label className={css.checkboxRow}>
                      <input
                        type="checkbox"
                        checked={form.prefVideo}
                        onChange={e => setForm({ ...form, prefVideo: e.target.checked })}
                      />
                      <span>🎥 Videollamada (Meet)</span>
                    </label>
                    <p className={css.hint}>
                      Marca una o las dos. Es gratis. Si eligen verse en persona, lo
                      acuerdan directo con el consultor después del primer contacto.
                    </p>
                  </div>
                ) : null}
              </div>

              <div className={css.actions}>
                <button type="button" className={css.primaryBtn} onClick={submit} disabled={sending}>
                  {sending ? 'Enviando…' : 'Enviar ticket'}
                </button>
              </div>
            </section>
          )}

          {loggedIn ? (
            <section className={css.ticketsSection}>
              <h2 className={css.sectionTitle}>Mis tickets</h2>
              {tickets.loading ? (
                <p className={css.hint}>Cargando…</p>
              ) : tickets.error ? (
                <p className={css.hint}>No pudimos cargar tus tickets.</p>
              ) : !tickets.items.length ? (
                <p className={css.hint}>Aún no has abierto tickets.</p>
              ) : (
                <div className={css.ticketsList}>
                  {tickets.items.map(t => (
                    <div key={t.id} className={css.ticketRow}>
                      <div>
                        <div className={css.ticketTitle}>
                          <strong>Folio {t.folio}</strong>
                          <span
                            className={css.statusChip}
                            style={{ background: '#f3f4f6', color: STATUS_COLOR[t.status] || '#374151' }}
                          >
                            {STATUS_LABEL[t.status] || t.status}
                          </span>
                        </div>
                        <div className={css.ticketTopic}>{t.topicLabel || t.topic || '—'}</div>
                        <p className={css.ticketMsg}>{t.message}</p>
                        <div className={css.ticketMeta}>
                          Abierto {timeAgo(t.createdAt)}
                          {t.assignedTo?.name ? ` · atendiendo ${t.assignedTo.name}` : ''}
                          {t.closedAt ? ` · cerrado ${timeAgo(t.closedAt)}` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : null}
        </div>
      </LayoutSingleColumn>
    </Page>
  );
};

export default SupportPage;
