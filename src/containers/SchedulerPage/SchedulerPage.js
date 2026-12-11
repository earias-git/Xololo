// XOLOLO 2026-12-11 — Xololo CRM PR 6 — página pública /contacto/agendar/:token.
//
// Flujo:
//   1. Toma :token del URL.
//   2. GET /api/public/scheduler/:token → slots + info del ticket.
//   3. Muestra días + slots agrupados; usuario pica un slot.
//   4. POST /api/public/scheduler/:token/book → crea booking y manda .ics.
//   5. Muestra confirmación.
//
// Público — sin login. Gatea por token. Si estado != 'ready', muestra
// el mensaje apropiado (ya agendado, sin consultor, sin horarios, etc.).

import React, { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { Helmet } from 'react-helmet-async';
import { useParams } from 'react-router-dom';

import { apiBaseUrl } from '../../util/api';
import { isScrollingDisabled } from '../../ducks/ui.duck';
import {
  Page,
  LayoutSingleColumn,
} from '../../components';
import TopbarContainer from '../TopbarContainer/TopbarContainer';
import FooterContainer from '../FooterContainer/FooterContainer';

import css from './SchedulerPage.module.css';

const STATE_MESSAGES = {
  unassigned: {
    title: 'Aún estamos asignando tu caso',
    body: 'Un consultor Xololo está por tomar tu ticket. En cuanto quede asignado, puedes volver a este link para agendar videollamada.',
  },
  consultant_unavailable: {
    title: 'Consultor no disponible',
    body: 'El consultor que tenía tu caso ya no está activo. Reasignaremos tu ticket pronto. Revisa tu correo en las próximas horas.',
  },
  no_availability: {
    title: 'Tu consultor aún no publicó sus horarios',
    body: 'Tu consultor va a configurar sus horarios de atención en breve. Te avisaremos por correo en cuanto estén listos.',
  },
  already_booked: {
    title: 'Ya tienes una videollamada agendada',
    body: 'Si necesitas moverla, responde al correo del consultor y lo reagendamos entre los dos.',
  },
  ticket_closed: {
    title: 'Este ticket ya fue atendido',
    body: 'El consultor dio por cerrado tu caso. Si necesitas hablar de nuevo, abre un ticket en /contacto.',
  },
  topic_not_eligible: {
    title: 'Este tema no requiere videollamada',
    body: 'Los temas de compra y soporte los atendemos por correo. Un consultor te escribirá pronto.',
  },
};

const fmtHour = iso => new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
const fmtDate = iso => new Date(iso).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

const SchedulerPage = () => {
  const scrollingDisabled = useSelector(isScrollingDisabled);
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [booking, setBooking] = useState(false);
  const [confirmed, setConfirmed] = useState(null);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    fetch(`${apiBaseUrl()}/api/public/scheduler/${encodeURIComponent(token)}`)
      .then(r => r.json().then(d => ({ ok: r.ok, status: r.status, data: d })))
      .then(({ ok, status, data: d }) => {
        if (!ok) {
          if (d?.error === 'ticket_closed') {
            setData({ state: 'ticket_closed' });
          } else if (d?.error === 'topic_not_eligible') {
            setData({ state: 'topic_not_eligible' });
          } else if (status === 404) {
            setError('Link no válido o caducado.');
          } else {
            setError('No pudimos cargar tu agenda. Intenta más tarde.');
          }
          setLoading(false);
          return;
        }
        setData(d);
        setLoading(false);
      })
      .catch(() => {
        setError('Sin conexión. Verifica tu internet.');
        setLoading(false);
      });
  }, [token]);

  const bookSlot = async () => {
    if (!selected) return;
    setBooking(true);
    try {
      const res = await fetch(`${apiBaseUrl()}/api/public/scheduler/${encodeURIComponent(token)}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slotUtcIso: selected }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.ok) {
        if (payload?.error === 'slot_unavailable') {
          // Refresca slots
          const refresh = await fetch(`${apiBaseUrl()}/api/public/scheduler/${encodeURIComponent(token)}`).then(r => r.json()).catch(() => null);
          if (refresh?.ok) setData(refresh);
          alert('Ese horario se acaba de ocupar. Elige otro, por favor.');
          setSelected(null);
          setBooking(false);
          return;
        }
        alert('No pudimos agendar. Intenta de nuevo en un momento.');
        setBooking(false);
        return;
      }
      setConfirmed(payload.booking);
    } finally {
      setBooking(false);
    }
  };

  const content = useMemo(() => {
    if (loading) return <p className={css.hint}>Cargando tu agenda…</p>;
    if (error) return <p className={css.errorText}>{error}</p>;
    if (confirmed) {
      return (
        <section className={css.confirmedCard}>
          <h2 className={css.confirmedTitle}>¡Listo! Agendamos tu videollamada</h2>
          <p className={css.confirmedWhen}>
            <strong>{fmtDate(confirmed.scheduledAtUtc)}</strong>
            <br />
            {fmtHour(confirmed.scheduledAtUtc)} hrs ({confirmed.timezone || 'America/Mexico_City'}) · {confirmed.durationMinutes || 30} min
          </p>
          <p>Te mandamos un correo con el invite de calendario (.ics) para que lo agregues a Google, Outlook o Apple Calendar. El consultor te enviará el link de la videollamada por correo.</p>
          <p className={css.hint}>Si no puedes conectarte, responde al correo del consultor para reagendar.</p>
        </section>
      );
    }
    if (!data) return null;
    const stateMsg = STATE_MESSAGES[data.state];
    if (stateMsg) {
      return (
        <section className={css.stateCard}>
          <h2 className={css.stateTitle}>{stateMsg.title}</h2>
          <p>{stateMsg.body}</p>
        </section>
      );
    }
    if (data.state !== 'ready') return <p className={css.hint}>Estado desconocido ({data.state}).</p>;
    return (
      <>
        <p className={css.intro}>
          Elige un horario que te acomode. Los horarios muestran tu hora local ({data.timezone || 'America/Mexico_City'}), duración {data.durationMinutes || 30} min.
        </p>
        {!data.days?.length ? (
          <p className={css.hint}>No hay horarios disponibles en los próximos {data.windowDays || 14} días. Intenta más tarde o escríbenos.</p>
        ) : (
          <div className={css.days}>
            {data.days.map(day => (
              <div key={day.date} className={css.day}>
                <h3 className={css.dayTitle}>{day.dateLabel}</h3>
                <div className={css.slots}>
                  {day.slots.map(slot => (
                    <button
                      key={slot.startUtcIso}
                      type="button"
                      onClick={() => setSelected(slot.startUtcIso)}
                      className={`${css.slot} ${selected === slot.startUtcIso ? css.slotSelected : ''}`}
                    >
                      {slot.timeLabel}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {selected ? (
          <div className={css.confirmBar}>
            <div className={css.confirmSummary}>
              {fmtDate(selected)} · {fmtHour(selected)} hrs
            </div>
            <button
              type="button"
              className={css.confirmBtn}
              onClick={bookSlot}
              disabled={booking}
            >
              {booking ? 'Agendando…' : 'Confirmar videollamada'}
            </button>
          </div>
        ) : null}
      </>
    );
  }, [loading, error, confirmed, data, selected, booking]);

  return (
    <Page title="Agendar videollamada · Xololo" scrollingDisabled={scrollingDisabled}>
      <Helmet>
        <meta name="description" content="Agenda tu videollamada pre-venta con un consultor Xololo." />
      </Helmet>
      <LayoutSingleColumn topbar={<TopbarContainer />} footer={<FooterContainer />}>
        <div className={css.root}>
          <header className={css.header}>
            <h1 className={css.title}>Agenda tu videollamada</h1>
            <p className={css.subtitle}>
              Un consultor Xololo te explica cómo vender en la plataforma y resuelve tus dudas en vivo.
            </p>
          </header>
          {content}
        </div>
      </LayoutSingleColumn>
    </Page>
  );
};

export default SchedulerPage;
