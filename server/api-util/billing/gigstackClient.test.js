const GigstackClient = require('./gigstackClient');

const { GigstackError } = GigstackClient;

const jsonResponse = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const makeClient = (...responses) => {
  const calls = [];
  const fetchImpl = jest.fn(async (url, init) => {
    calls.push({ url: new URL(url), init });
    return responses.shift();
  });
  const client = new GigstackClient({ apiKey: 'sk_test_x', fetchImpl });
  return { client, calls, fetchImpl };
};

describe('GigstackClient.request', () => {
  test('manda Bearer, ?team= del emisor y desempaca data', async () => {
    const { client, calls } = makeClient(
      jsonResponse(200, { success: true, data: { id: 'client_1' }, timestamp: 1 })
    );
    const data = await client.request('GET', '/clients/client_1', { issuerId: 'team_abc' });
    expect(data).toEqual({ id: 'client_1' });
    expect(calls[0].url.pathname).toBe('/v2/clients/client_1');
    expect(calls[0].url.searchParams.get('team')).toBe('team_abc');
    expect(calls[0].init.headers.Authorization).toBe('Bearer sk_test_x');
  });

  test('sin emisor no manda ?team=', async () => {
    const { client, calls } = makeClient(jsonResponse(200, { data: { ok: 1 } }));
    await client.request('GET', '/teams/team_1');
    expect(calls[0].url.searchParams.has('team')).toBe(false);
  });

  test('sobre de error → GigstackError con code y status', async () => {
    const { client } = makeClient(
      jsonResponse(402, {
        success: false,
        error: { code: 'team_credit_limit_reached', message: 'sin créditos' },
      })
    );
    await expect(client.request('POST', '/receipts', { body: {} })).rejects.toMatchObject({
      name: 'GigstackError',
      status: 402,
      code: 'team_credit_limit_reached',
    });
  });

  test('success:false con HTTP 200 también es error', async () => {
    const { client } = makeClient(
      jsonResponse(200, { success: false, error: { code: 'validation_failed', message: 'x' } })
    );
    await expect(client.request('GET', '/x')).rejects.toBeInstanceOf(GigstackError);
  });

  test('error 401 crudo con texto', async () => {
    const { client } = makeClient(jsonResponse(401, { message: 'Invalid API key' }));
    await expect(client.request('GET', '/x')).rejects.toMatchObject({
      status: 401,
      message: 'Invalid API key',
    });
  });
});

describe('emisores (Connect)', () => {
  test('createIssuer pide link de alta y normaliza', async () => {
    const { client, calls } = makeClient(
      jsonResponse(201, {
        success: true,
        data: { id: 'team_neg1', onboarding_url: 'https://onb', sat: { completed: false } },
      })
    );
    const r = await client.createIssuer({
      legalName: 'PANADERIA ROCIO',
      taxId: 'PARO800101AB1',
      taxSystem: '626',
      alias: 'Panadería Rocío',
      address: { zip: '04000' },
    });
    expect(r).toEqual({ id: 'team_neg1', onboardingUrl: 'https://onb', satReady: false });
    const body = JSON.parse(calls[0].init.body);
    expect(body).toMatchObject({
      legal_name: 'PANADERIA ROCIO',
      tax_id: 'PARO800101AB1',
      tax_system: '626',
      brand: { alias: 'Panadería Rocío' },
      address: { country: 'MEX', zip: '04000' },
      generate_onboarding_url: true,
    });
  });

  test('getIssuerOnboardingUrl devuelve el string de data', async () => {
    const { client } = makeClient(jsonResponse(200, { data: 'https://onb/2', message: 'ok' }));
    await expect(client.getIssuerOnboardingUrl('team_neg1')).resolves.toBe('https://onb/2');
  });

  test('getIssuer expone estado SAT y vencimiento del CSD', async () => {
    const { client } = makeClient(
      jsonResponse(200, {
        success: true,
        data: { id: 'team_neg1', tax_id: 'X', sat: { completed: true, csd_expires_at: 1810 } },
      })
    );
    await expect(client.getIssuer('team_neg1')).resolves.toEqual({
      id: 'team_neg1',
      taxId: 'X',
      satReady: true,
      csdExpiresAt: 1810,
    });
  });
});

describe('clientes', () => {
  test('upsertClient arma bloque search por RFC', async () => {
    const { client, calls } = makeClient(jsonResponse(201, { success: true, data: { id: 'c1' } }));
    await client.upsertClient({
      issuerId: 'team_neg1',
      client: {
        name: 'Ana',
        legalName: 'ANA LOPEZ',
        taxId: 'LOAA900101AB1',
        taxSystem: '612',
        zip: '76000',
      },
    });
    const body = JSON.parse(calls[0].init.body);
    expect(body.search).toEqual({
      on_key: 'tax_id',
      on_value: 'LOAA900101AB1',
      update: true,
      auto_create: true,
    });
    expect(body.address).toEqual({ country: 'MEX', zip: '76000' });
  });

  test('validateClient normaliza EFOS y estatus fiscal', async () => {
    const { client } = makeClient(
      jsonResponse(200, {
        success: true,
        data: {
          fiscal_validation: { status: 'valid' },
          efos: { is_valid: false },
          sat_status: { is_risky: true, hits: ['69-B'] },
        },
      })
    );
    await expect(client.validateClient({ clientId: 'c1' })).resolves.toEqual({
      fiscalStatus: 'valid',
      fiscalMessage: null,
      efosValid: false,
      satRisky: true,
      satHits: ['69-B'],
    });
  });

  test('uploadClientCsf manda multipart con campo file y client_id', async () => {
    const { client, calls } = makeClient(jsonResponse(200, { success: true, data: { id: 'c1' } }));
    await client.uploadClientCsf({
      fileBuffer: Buffer.from('%PDF-1.4'),
      fileName: 'csf.pdf',
      clientId: 'c1',
    });
    expect(calls[0].url.searchParams.get('client_id')).toBe('c1');
    expect(calls[0].init.body).toBeInstanceOf(FormData);
    expect(calls[0].init.body.get('file')).toBeTruthy();
    expect(calls[0].init.headers['Content-Type']).toBeUndefined();
  });
});

describe('recibos (autofactura)', () => {
  test('createReceipt mapea items inline con claves SAT e impuestos', async () => {
    const { client, calls } = makeClient(
      jsonResponse(201, {
        success: true,
        data: {
          id: 'rec_1',
          url: 'https://invoicing.gigstack.pro/autofactura?id=rec_1',
          status: 'pending',
        },
      })
    );
    const r = await client.createReceipt({
      issuerId: 'team_neg1',
      clientId: 'c_cliente',
      items: [
        {
          description: 'Pan de masa madre',
          quantity: 2,
          unitPrice: 100,
          productKey: '50181900',
          unitKey: 'H87',
          taxes: [{ type: 'IVA', rate: 0 }],
        },
      ],
      paymentForm: '04',
      idempotencyKey: 'tx_123:receipt',
      metadata: { xololoTxId: 'tx_123' },
    });
    expect(r).toMatchObject({ id: 'rec_1', status: 'pending' });
    const body = JSON.parse(calls[0].init.body);
    expect(body).toMatchObject({
      client: { id: 'c_cliente' },
      currency: 'MXN',
      periodicity: 'month',
      payment_form: '04',
      idempotency_key: 'tx_123:receipt',
      send_email: false,
      items: [
        {
          description: 'Pan de masa madre',
          quantity: 2,
          unit_price: 100,
          product_key: '50181900',
          unit_key: 'H87',
          taxes: [{ type: 'IVA', rate: 0, factor: 'Tasa', withholding: false, inclusive: false }],
        },
      ],
    });
    expect(calls[0].url.searchParams.get('team')).toBe('team_neg1');
  });

  test('item con serviceId referencia el catálogo', async () => {
    const { client, calls } = makeClient(jsonResponse(201, { success: true, data: { id: 'r' } }));
    await client.createReceipt({
      clientId: 'c',
      items: [{ serviceId: 'service_1', quantity: 1 }],
    });
    expect(JSON.parse(calls[0].init.body).items).toEqual([{ id: 'service_1', quantity: 1 }]);
  });
});

describe('facturas', () => {
  test('createIncomeInvoice duplicado (400 duplicate) devuelve el UUID existente', async () => {
    const { client } = makeClient(
      jsonResponse(400, { message: { duplicate: true, uuid: 'UUID-EXISTENTE', message: 'dup' } })
    );
    await expect(
      client.createIncomeInvoice({
        clientId: 'c',
        items: [{ serviceId: 's', quantity: 1 }],
        paymentForm: '03',
        idempotencyKey: 'k',
      })
    ).resolves.toEqual({ uuid: 'UUID-EXISTENTE', status: null, duplicate: true, raw: null });
  });

  test('createIncomeInvoice éxito con respuesta cruda', async () => {
    const { client, calls } = makeClient(
      jsonResponse(200, { message: 'ok', data: { uuid: 'U1', status: 'valid' } })
    );
    const r = await client.createIncomeInvoice({
      clientId: 'c',
      items: [{ serviceId: 's', quantity: 1 }],
      paymentForm: '03',
    });
    expect(r).toMatchObject({ uuid: 'U1', status: 'valid', duplicate: false });
    expect(JSON.parse(calls[0].init.body)).toMatchObject({ payment_method: 'PUE', use: 'G03' });
  });

  test('cancelInvoice motivo 01 exige UUID sustituto', async () => {
    const { client, fetchImpl } = makeClient();
    await expect(client.cancelInvoice({ uuid: 'U1', motive: '01' })).rejects.toThrow(
      'substitution_uuid_required'
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('createEgressInvoice relaciona la factura original', async () => {
    const { client, calls } = makeClient(
      jsonResponse(200, { message: 'ok', data: { uuid: 'NC1', status: 'valid' } })
    );
    await client.createEgressInvoice({
      clientId: 'c',
      items: [{ serviceId: 's', quantity: 1, unitPrice: 50 }],
      relatedUuids: ['U1'],
      paymentForm: '04',
    });
    expect(JSON.parse(calls[0].init.body)).toMatchObject({
      use: 'G02',
      related_documents: [{ relationship: '01', documents: ['U1'] }],
      items: [{ id: 's', quantity: 1, unit_price: 50 }],
    });
  });

  test('createRetention normaliza la respuesta', async () => {
    const { client } = makeClient(
      jsonResponse(201, {
        success: true,
        data: { id: 'ret_1', uuid: 'R1', status: 'valid', folio_number: 7, verification_url: 'v' },
      })
    );
    await expect(client.createRetention({ payload: { retention_key: '26' } })).resolves.toEqual({
      id: 'ret_1',
      uuid: 'R1',
      status: 'valid',
      folio: 7,
      verificationUrl: 'v',
    });
  });
});

test('constructor exige llave', () => {
  expect(() => new GigstackClient({})).toThrow('gigstack_api_key_missing');
});
