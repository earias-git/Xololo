// XOLOLO 2026-12-14 — página pública para que un operator confirme su
// cuenta clickeando el magic link del email.
//
// /ops/confirmar/:token  → POST /api/public/operator-confirm con el token
//
// No requiere auth. Después de confirmar, muestra enlace a /ops para
// que el operator entre con su email + password.

import React, { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { Helmet } from 'react-helmet-async';
import { useParams } from 'react-router-dom';

import { apiBaseUrl } from '../../util/api';
import { isScrollingDisabled } from '../../ducks/ui.duck';
import { Page, LayoutSingleColumn } from '../../components';
import TopbarContainer from '../TopbarContainer/TopbarContainer';
import FooterContainer from '../FooterContainer/FooterContainer';

const styles = {
  root: {
    maxWidth: 560,
    margin: '0 auto',
    padding: '48px 20px 120px',
    boxSizing: 'border-box',
  },
  card: {
    padding: '28px 32px',
    background: '#fff',
    border: '1px solid #e5e7eb',
    borderRadius: 12,
    textAlign: 'center',
  },
  cardError: {
    padding: '28px 32px',
    background: '#fef2f2',
    border: '1px solid #fca5a5',
    borderRadius: 12,
  },
  title: { margin: '0 0 12px', fontSize: 24, fontWeight: 700 },
  text: { margin: '8px 0', fontSize: 15, color: '#374151', lineHeight: 1.5 },
  cta: {
    display: 'inline-block',
    marginTop: 18,
    padding: '12px 22px',
    background: '#2563eb',
    color: '#fff',
    textDecoration: 'none',
    borderRadius: 8,
    fontWeight: 600,
    fontSize: 15,
  },
};

const OpsConfirmPage = () => {
  const scrollingDisabled = useSelector(s => isScrollingDisabled(s));
  const { token } = useParams();
  const [state, setState] = useState({ loading: true, error: null, email: null, alreadyConfirmed: false });

  useEffect(() => {
    if (!token) {
      setState({ loading: false, error: 'missing_token' });
      return;
    }
    fetch(`${apiBaseUrl()}/api/public/operator-confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(r => r.json().then(d => ({ ok: r.ok, data: d })))
      .then(({ ok, data }) => {
        if (!ok) {
          setState({
            loading: false,
            error: data?.error || 'confirmation_failed',
            email: null,
          });
          return;
        }
        setState({
          loading: false,
          error: null,
          email: data.email || null,
          alreadyConfirmed: !!data.alreadyConfirmed,
        });
      })
      .catch(() => setState({ loading: false, error: 'network_error' }));
  }, [token]);

  let content;
  if (state.loading) {
    content = <p style={styles.text}>Confirmando tu cuenta…</p>;
  } else if (state.error === 'invalid_or_expired') {
    content = (
      <div style={styles.cardError}>
        <h1 style={styles.title}>Este enlace ya no sirve</h1>
        <p style={styles.text}>
          El link de confirmación caducó o ya se usó. Pídele a quien te invitó que te mande uno nuevo
          desde el panel de operadores.
        </p>
      </div>
    );
  } else if (state.error) {
    content = (
      <div style={styles.cardError}>
        <h1 style={styles.title}>No pudimos confirmar</h1>
        <p style={styles.text}>Intenta de nuevo o pídele a quien te invitó que reenvíe el enlace.</p>
      </div>
    );
  } else {
    content = (
      <div style={styles.card}>
        <h1 style={styles.title}>
          {state.alreadyConfirmed ? 'Ya estabas dentro' : '¡Cuenta activada!'}
        </h1>
        <p style={styles.text}>
          {state.alreadyConfirmed
            ? 'Tu cuenta ya estaba confirmada antes.'
            : 'Confirmamos tu correo'}
          {state.email ? ` (${state.email}).` : '.'}
        </p>
        <p style={styles.text}>
          Ahora entra al panel con tu email y la contraseña que te compartieron por canal seguro.
        </p>
        <a href="/ops" style={styles.cta}>Entrar al panel</a>
      </div>
    );
  }

  return (
    <Page title="Confirmar cuenta · Xololo" scrollingDisabled={scrollingDisabled}>
      <Helmet>
        <meta name="description" content="Confirma tu acceso al panel Xololo." />
      </Helmet>
      <LayoutSingleColumn topbar={<TopbarContainer />} footer={<FooterContainer />}>
        <div style={styles.root}>{content}</div>
      </LayoutSingleColumn>
    </Page>
  );
};

export default OpsConfirmPage;
