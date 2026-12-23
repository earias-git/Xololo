const {
  processSellerCsf,
  revalidateSeller,
  connectIssuer,
  refreshIssuerStatus,
  markIssuerSatReady,
  compareWithTaxProfile,
  toSellerView,
  FiscalOnboardingError,
} = require('./fiscalOnboarding');

const USER_ID = 'user-1';

// Integration SDK en memoria: guarda metadata y protectedData del usuario.
const makeIsdk = ({ metadata = {}, protectedData = {}, publicData = {} } = {}) => {
  const store = { metadata: { ...metadata }, protectedData, publicData };
  return {
    store,
    users: {
      show: jest.fn(async () => ({
        data: {
          data: {
            id: { uuid: USER_ID },
            attributes: {
              profile: {
                displayName: 'Rocío',
                metadata: store.metadata,
                protectedData: store.protectedData,
                publicData: store.publicData,
              },
            },
          },
        },
      })),
      updateProfile: jest.fn(async ({ metadata: m }) => {
        store.metadata = { ...store.metadata, ...m };
        return {};
      }),
    },
  };
};

const csfClient = {
  id: 'client_neg1',
  tax_id: 'paro800101ab1',
  legal_name: 'ROCÍO PÉREZ ARIAS',
  tax_system: '626',
  address: { zip: '04000' },
};

const validOk = { fiscalStatus: 'valid', efosValid: true, satRisky: false, satHits: [] };

const makePac = (overrides = {}) => ({
  uploadClientCsf: jest.fn(async () => csfClient),
  validateClient: jest.fn(async () => validOk),
  createIssuer: jest.fn(async () => ({
    id: 'team_neg1',
    onboardingUrl: 'https://onb/1',
    satReady: false,
  })),
  getIssuerOnboardingUrl: jest.fn(async () => 'https://onb/2'),
  getIssuer: jest.fn(async () => ({
    id: 'team_neg1',
    satReady: true,
    csdExpiresAt: 1900000000000,
  })),
  ...overrides,
});

describe('processSellerCsf', () => {
  test('guarda datos de la Constancia + validación y reporta diferencias con el perfil', async () => {
    const isdk = makeIsdk({
      protectedData: {
        xololoTaxProfile: {
          rfc: 'PARO800101AB1',
          razonSocial: 'Rocio Perez Arias',
          regimenFiscal: '612',
          cpFiscal: '04000',
        },
      },
    });
    const pac = makePac();
    const r = await processSellerCsf({
      isdk,
      pac,
      userId: USER_ID,
      fileBuffer: Buffer.from('%PDF'),
      fileName: 'c.pdf',
    });
    expect(pac.uploadClientCsf).toHaveBeenCalledWith({
      fileBuffer: expect.any(Buffer),
      fileName: 'c.pdf',
      clientId: undefined,
    });
    expect(pac.validateClient).toHaveBeenCalledWith({ clientId: 'client_neg1' });
    expect(isdk.store.metadata.xololoBilling).toMatchObject({
      clientId: 'client_neg1',
      csf: {
        rfc: 'PARO800101AB1',
        razonSocial: 'ROCÍO PÉREZ ARIAS',
        regimenFiscal: '626',
        cpFiscal: '04000',
      },
      validation: { fiscalStatus: 'valid', efosValid: true },
      efosBlocked: false,
    });
    // RFC y razón social coinciden ignorando acentos/mayúsculas; el régimen no.
    expect(r.mismatches).toEqual(['regimenFiscal']);
  });

  test('reutiliza el clientId existente al subir otra Constancia', async () => {
    const isdk = makeIsdk({ metadata: { xololoBilling: { clientId: 'client_prev' } } });
    const pac = makePac();
    await processSellerCsf({
      isdk,
      pac,
      userId: USER_ID,
      fileBuffer: Buffer.from('x'),
      fileName: 'c.pdf',
    });
    expect(pac.uploadClientCsf.mock.calls[0][0].clientId).toBe('client_prev');
  });

  test('EFOS: bloquea y avisa a OPS solo la primera vez', async () => {
    const isdk = makeIsdk();
    const pac = makePac({
      validateClient: jest.fn(async () => ({
        fiscalStatus: 'valid',
        efosValid: false,
        satRisky: true,
        satHits: ['69-B'],
      })),
    });
    const notifyOps = jest.fn(async () => {});
    await processSellerCsf({
      isdk,
      pac,
      userId: USER_ID,
      fileBuffer: Buffer.from('x'),
      fileName: 'c.pdf',
      notifyOps,
    });
    expect(isdk.store.metadata.xololoBilling.efosBlocked).toBe(true);
    expect(notifyOps).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID, rfc: 'PARO800101AB1' })
    );
    await revalidateSeller({ isdk, pac, userId: USER_ID, notifyOps });
    expect(notifyOps).toHaveBeenCalledTimes(1);
  });

  test('si el aviso a OPS falla, el bloqueo igual queda guardado', async () => {
    const isdk = makeIsdk();
    const pac = makePac({ validateClient: jest.fn(async () => ({ efosValid: false })) });
    const notifyOps = jest.fn(async () => {
      throw new Error('resend caído');
    });
    await processSellerCsf({
      isdk,
      pac,
      userId: USER_ID,
      fileBuffer: Buffer.from('x'),
      fileName: 'c.pdf',
      notifyOps,
    });
    expect(isdk.store.metadata.xololoBilling.efosBlocked).toBe(true);
  });

  test('respuesta sin id del PAC → csf_unreadable', async () => {
    const isdk = makeIsdk();
    const pac = makePac({ uploadClientCsf: jest.fn(async () => ({})) });
    await expect(
      processSellerCsf({
        isdk,
        pac,
        userId: USER_ID,
        fileBuffer: Buffer.from('x'),
        fileName: 'c.pdf',
      })
    ).rejects.toMatchObject({ code: 'csf_unreadable' });
  });
});

describe('revalidateSeller', () => {
  test('sin Constancia previa → csf_required', async () => {
    await expect(
      revalidateSeller({ isdk: makeIsdk(), pac: makePac(), userId: USER_ID })
    ).rejects.toBeInstanceOf(FiscalOnboardingError);
  });

  test('un Negocio que sale de la lista se desbloquea', async () => {
    const isdk = makeIsdk({ metadata: { xololoBilling: { clientId: 'c1', efosBlocked: true } } });
    await revalidateSeller({ isdk, pac: makePac(), userId: USER_ID });
    expect(isdk.store.metadata.xololoBilling.efosBlocked).toBe(false);
  });
});

describe('connectIssuer', () => {
  const readyBilling = {
    clientId: 'c1',
    csf: {
      rfc: 'PARO800101AB1',
      razonSocial: 'ROCIO PEREZ ARIAS',
      regimenFiscal: '626',
      cpFiscal: '04000',
    },
    validation: { fiscalStatus: 'valid' },
    efosBlocked: false,
  };

  test('crea el emisor con los datos de la Constancia y devuelve el link de alta', async () => {
    const isdk = makeIsdk({
      metadata: { xololoBilling: readyBilling },
      publicData: { businessName: 'Panadería Rocío' },
    });
    const pac = makePac();
    const r = await connectIssuer({ isdk, pac, userId: USER_ID });
    expect(pac.createIssuer).toHaveBeenCalledWith({
      legalName: 'ROCIO PEREZ ARIAS',
      taxId: 'PARO800101AB1',
      taxSystem: '626',
      alias: 'Panadería Rocío',
      address: { zip: '04000' },
      metadata: { xololoUserId: USER_ID },
    });
    expect(r.onboardingUrl).toBe('https://onb/1');
    expect(isdk.store.metadata.xololoBilling.issuer).toMatchObject({
      id: 'team_neg1',
      satReady: false,
    });
  });

  test('si ya existe el emisor solo pide un link nuevo', async () => {
    const isdk = makeIsdk({
      metadata: { xololoBilling: { ...readyBilling, issuer: { id: 'team_neg1' } } },
    });
    const pac = makePac();
    const r = await connectIssuer({ isdk, pac, userId: USER_ID });
    expect(pac.createIssuer).not.toHaveBeenCalled();
    expect(r.onboardingUrl).toBe('https://onb/2');
  });

  test.each([
    [{}, 'csf_required'],
    [{ ...readyBilling, efosBlocked: true }, 'efos_blocked'],
    [{ ...readyBilling, validation: { fiscalStatus: 'not_valid' } }, 'fiscal_invalid'],
  ])('bloqueos previos al alta: %#', async (billing, code) => {
    const pac = makePac();
    await expect(
      connectIssuer({
        isdk: makeIsdk({ metadata: { xololoBilling: billing } }),
        pac,
        userId: USER_ID,
      })
    ).rejects.toMatchObject({ code });
    expect(pac.createIssuer).not.toHaveBeenCalled();
  });
});

describe('estado del emisor', () => {
  test('refreshIssuerStatus guarda satReady y vencimiento del CSD', async () => {
    const isdk = makeIsdk({
      metadata: { xololoBilling: { issuer: { id: 'team_neg1', satReady: false } } },
    });
    await refreshIssuerStatus({ isdk, pac: makePac(), userId: USER_ID });
    expect(isdk.store.metadata.xololoBilling.issuer).toMatchObject({
      satReady: true,
      csdExpiresAt: 1900000000000,
    });
  });

  test('webhook teams.sat.completed marca al Negocio listo', async () => {
    const isdk = makeIsdk({
      metadata: { xololoBilling: { issuer: { id: 'team_neg1', satReady: false } } },
    });
    const r = await markIssuerSatReady({
      isdk,
      event: {
        object: {
          id: 'team_neg1',
          metadata: { xololoUserId: USER_ID },
          sat: { csd_expires_at: 123 },
        },
      },
    });
    expect(r).toEqual({ updated: true, userId: USER_ID });
    expect(isdk.store.metadata.xololoBilling.issuer).toMatchObject({
      satReady: true,
      csdExpiresAt: 123,
    });
  });

  test('webhook de un equipo que no es el del Negocio no cambia nada', async () => {
    const isdk = makeIsdk({ metadata: { xololoBilling: { issuer: { id: 'team_otro' } } } });
    const r = await markIssuerSatReady({
      isdk,
      event: { object: { id: 'team_neg1', metadata: { xololoUserId: USER_ID } } },
    });
    expect(r).toEqual({ updated: false, reason: 'issuer_mismatch' });
    expect(isdk.users.updateProfile).not.toHaveBeenCalled();
  });

  test('webhook sin xololoUserId se ignora', async () => {
    const r = await markIssuerSatReady({ isdk: makeIsdk(), event: { object: { id: 'team_x' } } });
    expect(r.reason).toBe('no_xololo_user');
  });
});

test('compareWithTaxProfile sin perfil declarado marca los 4 campos', () => {
  expect(
    compareWithTaxProfile(
      { rfc: 'A', razonSocial: 'B', regimenFiscal: '626', cpFiscal: '01000' },
      {}
    )
  ).toEqual(['rfc', 'razonSocial', 'regimenFiscal', 'cpFiscal']);
});

test('toSellerView no expone ids internos del PAC', () => {
  const view = toSellerView({
    clientId: 'client_secret',
    issuer: { id: 'team_secret', satReady: true, csdExpiresAt: 5 },
    validation: {
      fiscalStatus: 'valid',
      efosValid: true,
      satRisky: false,
      satHits: ['x'],
      checkedAt: 't',
    },
  });
  expect(JSON.stringify(view)).not.toMatch(/client_secret|team_secret/);
  expect(view.issuer).toEqual({ connected: true, satReady: true, csdExpiresAt: 5 });
  expect(view.validation.satHits).toBeUndefined();
});
