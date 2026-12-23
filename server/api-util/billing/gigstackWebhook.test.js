const crypto = require('crypto');

const { verifyGigstackSignature, parseGigstackEvent } = require('./gigstackWebhook');
const gigstackWebhook = require('../../api/webhooks/gigstack');

const SECRET = 'whsec_dGVzdHNlY3JldA==';
const NOW = 1_800_000_000;

const sign = (id, ts, body, secret = SECRET) =>
  crypto
    .createHmac('sha256', secret)
    .update(`${id}.${ts}.`)
    .update(body)
    .digest('base64');

const signedHeaders = (body, { id = 'msg_1', ts = NOW, secret } = {}) => ({
  'Webhook-Id': id,
  'Webhook-Timestamp': String(ts),
  'Webhook-Signature': `v1,${sign(id, ts, body, secret)}`,
});

const body = Buffer.from(
  JSON.stringify({
    id: 'log_1',
    type: 'receipt.completed',
    created: 1,
    livemode: false,
    data: { object: { id: 'rec_1', status: 'completed', invoices: ['U1'] } },
  })
);

describe('verifyGigstackSignature', () => {
  test('firma válida', () => {
    const r = verifyGigstackSignature({
      rawBody: body,
      headers: signedHeaders(body),
      secret: SECRET,
      nowSeconds: NOW,
    });
    expect(r).toEqual({ ok: true, id: 'msg_1' });
  });

  test('cuerpo alterado → mismatch', () => {
    const tampered = Buffer.from(body.toString().replace('rec_1', 'rec_2'));
    const r = verifyGigstackSignature({
      rawBody: tampered,
      headers: signedHeaders(body),
      secret: SECRET,
      nowSeconds: NOW,
    });
    expect(r).toEqual({ ok: false, reason: 'signature_mismatch' });
  });

  test('timestamp viejo (> 5 min) → stale', () => {
    const r = verifyGigstackSignature({
      rawBody: body,
      headers: signedHeaders(body, { ts: NOW - 301 }),
      secret: SECRET,
      nowSeconds: NOW,
    });
    expect(r.reason).toBe('stale_timestamp');
  });

  test('acepta si alguna de varias firmas coincide (rotación de secreto)', () => {
    const h = signedHeaders(body);
    h['Webhook-Signature'] = `v1,b3RyYQ== ${h['Webhook-Signature']}`;
    const r = verifyGigstackSignature({
      rawBody: body,
      headers: h,
      secret: SECRET,
      nowSeconds: NOW,
    });
    expect(r.ok).toBe(true);
  });

  test('sin headers o sin secreto', () => {
    expect(
      verifyGigstackSignature({ rawBody: body, headers: {}, secret: SECRET, nowSeconds: NOW })
        .reason
    ).toBe('missing_headers');
    expect(
      verifyGigstackSignature({ rawBody: body, headers: signedHeaders(body), secret: '' }).reason
    ).toBe('missing_secret');
  });
});

describe('parseGigstackEvent', () => {
  test('formato v2', () => {
    expect(parseGigstackEvent(body)).toMatchObject({
      id: 'log_1',
      type: 'receipt.completed',
      livemode: false,
      object: { id: 'rec_1' },
    });
  });

  test('formato v1 (event + data)', () => {
    const v1 = Buffer.from(
      JSON.stringify({
        event: 'teams.sat.completed',
        team: 'team_1',
        livemode: true,
        data: { id: 'team_1' },
      })
    );
    expect(parseGigstackEvent(v1)).toMatchObject({
      type: 'teams.sat.completed',
      team: 'team_1',
      livemode: true,
      object: { id: 'team_1' },
    });
  });
});

describe('POST /api/webhooks/gigstack', () => {
  const mockRes = () => {
    const res = {};
    res.status = jest.fn(code => {
      res.statusCode = code;
      return res;
    });
    res.json = jest.fn(payload => {
      res.payload = payload;
      return res;
    });
    return res;
  };

  const realNow = Date.now;
  const registered = { ...gigstackWebhook.HANDLERS };
  beforeEach(() => {
    Date.now = () => NOW * 1000;
    process.env.GIGSTACK_WEBHOOK_SECRET = SECRET;
    gigstackWebhook._resetSeenForTests();
    Object.keys(gigstackWebhook.HANDLERS).forEach(k => delete gigstackWebhook.HANDLERS[k]);
  });
  afterAll(() => Object.assign(gigstackWebhook.HANDLERS, registered));
  afterEach(() => {
    Date.now = realNow;
    delete process.env.GIGSTACK_WEBHOOK_SECRET;
  });

  test('503 sin secreto configurado', async () => {
    delete process.env.GIGSTACK_WEBHOOK_SECRET;
    const res = mockRes();
    await gigstackWebhook({ body, headers: signedHeaders(body) }, res);
    expect(res.statusCode).toBe(503);
  });

  test('400 con firma inválida', async () => {
    const res = mockRes();
    await gigstackWebhook({ body, headers: signedHeaders(body, { secret: 'whsec_otro' }) }, res);
    expect(res.statusCode).toBe(400);
    expect(res.payload).toEqual({ error: 'invalid_signature' });
  });

  test('200 sin handler registrado', async () => {
    const res = mockRes();
    await gigstackWebhook({ body, headers: signedHeaders(body) }, res);
    expect(res.statusCode).toBe(200);
    expect(res.payload).toEqual({ ok: true, processed: false, type: 'receipt.completed' });
  });

  test('ejecuta el handler una vez y descarta el reintento con el mismo Webhook-Id', async () => {
    const handler = jest.fn(async () => {});
    gigstackWebhook.HANDLERS['receipt.completed'] = handler;
    const r1 = mockRes();
    await gigstackWebhook({ body, headers: signedHeaders(body) }, r1);
    const r2 = mockRes();
    await gigstackWebhook({ body, headers: signedHeaders(body) }, r2);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0]).toMatchObject({
      type: 'receipt.completed',
      object: { id: 'rec_1' },
    });
    expect(r1.payload.processed).toBe(true);
    expect(r2.payload.duplicate).toBe(true);
  });

  test('500 si el handler falla (para que Gigstack reintente) y no lo marca como visto', async () => {
    const handler = jest
      .fn()
      .mockRejectedValueOnce(new Error('R2 caído'))
      .mockResolvedValueOnce();
    gigstackWebhook.HANDLERS['receipt.completed'] = handler;
    const r1 = mockRes();
    await gigstackWebhook({ body, headers: signedHeaders(body) }, r1);
    expect(r1.statusCode).toBe(500);
    const r2 = mockRes();
    await gigstackWebhook({ body, headers: signedHeaders(body) }, r2);
    expect(r2.payload.processed).toBe(true);
  });
});

describe('POST /api/webhooks/gigstack — modo (livemode)', () => {
  const mockRes = () => {
    const res = {};
    res.status = jest.fn(code => {
      res.statusCode = code;
      return res;
    });
    res.json = jest.fn(payload => {
      res.payload = payload;
      return res;
    });
    return res;
  };
  const realNow = Date.now;
  beforeEach(() => {
    Date.now = () => NOW * 1000;
    process.env.GIGSTACK_WEBHOOK_SECRET = SECRET;
    gigstackWebhook._resetSeenForTests();
  });
  afterEach(() => {
    Date.now = realNow;
    delete process.env.GIGSTACK_WEBHOOK_SECRET;
    delete process.env.GIGSTACK_LIVEMODE;
  });

  test('un evento de prueba no se procesa cuando el servidor espera producción', async () => {
    process.env.GIGSTACK_LIVEMODE = 'true';
    const handler = jest.fn();
    gigstackWebhook.HANDLERS['receipt.completed'] = handler;
    const res = mockRes();
    await gigstackWebhook({ body, headers: signedHeaders(body) }, res);
    expect(res.statusCode).toBe(200);
    expect(res.payload).toMatchObject({ processed: false, ignored: 'livemode' });
    expect(handler).not.toHaveBeenCalled();
    delete gigstackWebhook.HANDLERS['receipt.completed'];
  });

  test('teams.sat.completed está registrado', () => {
    expect(typeof gigstackWebhook.HANDLERS['teams.sat.completed']).toBe('function');
  });
});
