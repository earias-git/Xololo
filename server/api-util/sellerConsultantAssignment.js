// XOLOLO 2026-12-15 — Xololo CRM PR 16b — asignación persistente seller → consultor.
//
// Hasta PR 16a cada ticket llevaba `assignedTo` (consultor que atendió
// ese ticket específico), pero no había relación persistente seller ↔
// consultor. Resultado: cada ticket nuevo era reasignado por el motor
// auto desde cero, sin respetar la cartera del consultor.
//
// PR 16b introduce una asignación formal en el user de Sharetribe:
//   metadata.xololoConsultant = {
//     userId: '<consultor userId>',
//     assignedAt: ISO,
//     assignedBy: '<operator email>',
//     assignmentType: 'manual' | 'auto',
//     history: [{ action, consultantUserId, at, by }, ...up to 20]
//   }
//
// Además escribimos un índice R2 `consultor-sellers/by-consultant/<cid>/`
// para listar la cartera de un consultor sin paginar Sharetribe entero.
//
// Reglas:
// - super admin puede asignar/cambiar/quitar desde /ops/users/:userId.
// - el consultor NO puede modificar su cartera (mientras no armemos CRM
//   de ventas más fino).
// - el motor auto (contactAssignment.chooseConsultantForTicket) consulta
//   esta asignación ANTES que cualquier otra regla: si existe, respeta.

const {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  GetObjectCommand,
} = require('@aws-sdk/client-s3');

const { getIntegrationSdk } = require('./integrationSdk');

// ---------------------------------------------------------------------
// R2 index helpers (cartera por consultor)
// ---------------------------------------------------------------------

let r2 = null;
const getR2 = () => {
  if (r2) return r2;
  const endpoint = process.env.R2_ENDPOINT;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  r2 = new S3Client({
    region: 'auto',
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
  });
  return r2;
};

const BUCKET = () => process.env.R2_BUCKET || 'xololo-media';

const keyByConsultant = (consultantUserId, sellerUserId) =>
  `consultor-sellers/by-consultant/${consultantUserId}/${sellerUserId}.json`;

const prefixByConsultant = consultantUserId =>
  `consultor-sellers/by-consultant/${consultantUserId}/`;

const putIndex = async (consultantUserId, sellerUserId, data) => {
  const client = getR2();
  if (!client) return;
  await client.send(
    new PutObjectCommand({
      Bucket: BUCKET(),
      Key: keyByConsultant(consultantUserId, sellerUserId),
      Body: JSON.stringify(data),
      ContentType: 'application/json',
    })
  );
};

const deleteIndex = async (consultantUserId, sellerUserId) => {
  const client = getR2();
  if (!client) return;
  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: BUCKET(),
        Key: keyByConsultant(consultantUserId, sellerUserId),
      })
    );
  } catch (_) {
    // si ya no existe, ok.
  }
};

const listSellersByConsultant = async consultantUserId => {
  const client = getR2();
  if (!client) return [];
  const items = [];
  let continuationToken;
  do {
    // eslint-disable-next-line no-await-in-loop
    const resp = await client.send(
      new ListObjectsV2Command({
        Bucket: BUCKET(),
        Prefix: prefixByConsultant(consultantUserId),
        MaxKeys: 500,
        ContinuationToken: continuationToken,
      })
    );
    const keys = (resp.Contents || []).map(c => c.Key);
    // eslint-disable-next-line no-await-in-loop
    const rows = await Promise.all(
      keys.map(async k => {
        try {
          const obj = await client.send(new GetObjectCommand({ Bucket: BUCKET(), Key: k }));
          const body = await obj.Body.transformToString();
          return JSON.parse(body);
        } catch (_) {
          return null;
        }
      })
    );
    items.push(...rows.filter(Boolean));
    continuationToken = resp.NextContinuationToken;
  } while (continuationToken);
  return items.sort(
    (a, b) => new Date(b.assignedAt || 0) - new Date(a.assignedAt || 0)
  );
};

// ---------------------------------------------------------------------
// Sharetribe metadata helpers
// ---------------------------------------------------------------------

const readFromUser = user => {
  const meta = user?.attributes?.profile?.metadata?.xololoConsultant;
  if (!meta || !meta.userId) return null;
  return {
    userId: meta.userId,
    assignedAt: meta.assignedAt || null,
    assignedBy: meta.assignedBy || null,
    assignmentType: meta.assignmentType || 'manual',
    history: Array.isArray(meta.history) ? meta.history : [],
  };
};

/**
 * Lee la asignación actual del seller desde Sharetribe.
 */
const getAssignedConsultant = async sellerUserId => {
  if (!sellerUserId) return null;
  try {
    const isdk = getIntegrationSdk();
    if (!isdk) return null;
    const resp = await isdk.users.show({ id: sellerUserId });
    return readFromUser(resp.data.data);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[sellerConsultantAssignment.get]', e?.message);
    return null;
  }
};

/**
 * Asigna un consultor a un seller. Reemplaza la asignación previa si existe.
 * assignmentType: 'manual' (super admin) o 'auto' (motor de asignación).
 *
 * También actualiza el índice R2 para cartera del consultor.
 */
const assignConsultant = async ({
  sellerUserId,
  consultantUserId,
  consultantSnapshot,
  sellerSnapshot,
  assignmentType = 'manual',
  by,
  // XOLOLO ADR-013 PR E — razón del movimiento. Opcional: si viene,
  // también se escribe en el storage de history de transferencias.
  reason = null,
  subreason = null,
  note = null,
}) => {
  if (!sellerUserId) throw new Error('seller_user_id_required');
  if (!consultantUserId) throw new Error('consultant_user_id_required');

  const isdk = getIntegrationSdk();
  if (!isdk) throw new Error('integration_api_missing');

  const now = new Date().toISOString();
  const prev = await isdk.users.show({ id: sellerUserId });
  const prevMeta = prev.data.data?.attributes?.profile?.metadata?.xololoConsultant || {};
  const prevHistory = Array.isArray(prevMeta.history) ? prevMeta.history : [];

  const newMeta = {
    userId: consultantUserId,
    assignedAt: now,
    assignedBy: by || null,
    assignmentType,
    history: [
      ...prevHistory,
      {
        action: prevMeta.userId
          ? prevMeta.userId === consultantUserId
            ? 'reassign_same'
            : 'reassign'
          : 'assign',
        from: prevMeta.userId || null,
        to: consultantUserId,
        at: now,
        by: by || null,
        type: assignmentType,
      },
    ].slice(-20),
  };

  await isdk.users.updateProfile({
    id: sellerUserId,
    metadata: {
      xololoConsultant: newMeta,
    },
  });

  // Mantén el índice R2 coherente: si cambió de consultor, borra del anterior.
  if (prevMeta.userId && prevMeta.userId !== consultantUserId) {
    await deleteIndex(prevMeta.userId, sellerUserId);
  }
  await putIndex(consultantUserId, sellerUserId, {
    sellerUserId,
    consultantUserId,
    assignedAt: now,
    assignedBy: by || null,
    assignmentType,
    sellerSnapshot: sellerSnapshot || null,
    consultantSnapshot: consultantSnapshot || null,
  });

  // XOLOLO ADR-013 PR E — graba el movimiento en el historial dedicado.
  // Si no vino reason explícita, usa INITIAL_ASSIGNMENT para primera
  // asignación o se queda en null (OPS dice "no clasificado").
  try {
    const { recordTransfer, REASONS } = require('./portfolioTransferHistory');
    let effectiveReason = reason;
    if (!effectiveReason) {
      effectiveReason = prevMeta.userId
        ? null // cambio sin razón explícita — admite para no romper flujos antiguos
        : REASONS.INITIAL_ASSIGNMENT;
    }
    if (effectiveReason) {
      await recordTransfer({
        sellerUserId,
        sellerSnapshot: sellerSnapshot || null,
        fromConsultantUserId: prevMeta.userId || null,
        toConsultantUserId: consultantUserId,
        toConsultantSnapshot: consultantSnapshot || null,
        reason: effectiveReason,
        subreason,
        note,
        by,
      });
    }
  } catch (e) {
    // Silent-fail: el history es auditoría, no debe bloquear la
    // asignación real. OPS puede reconstruirlo desde la metadata del
    // user si falta algo.
    // eslint-disable-next-line no-console
    console.warn('[sellerConsultantAssignment.recordTransfer]', e?.message);
  }

  return newMeta;
};

/**
 * Quita la asignación de consultor del seller.
 */
const removeConsultant = async ({ sellerUserId, by, reason = null, note = null }) => {
  if (!sellerUserId) throw new Error('seller_user_id_required');
  const isdk = getIntegrationSdk();
  if (!isdk) throw new Error('integration_api_missing');

  const now = new Date().toISOString();
  const prev = await isdk.users.show({ id: sellerUserId });
  const prevMeta = prev.data.data?.attributes?.profile?.metadata?.xololoConsultant || {};
  if (!prevMeta.userId) return { removed: false, reason: 'not_assigned' };

  const prevHistory = Array.isArray(prevMeta.history) ? prevMeta.history : [];
  const newMeta = {
    userId: null,
    assignedAt: null,
    assignedBy: null,
    assignmentType: null,
    history: [
      ...prevHistory,
      {
        action: 'remove',
        from: prevMeta.userId,
        to: null,
        at: now,
        by: by || null,
      },
    ].slice(-20),
  };

  await isdk.users.updateProfile({
    id: sellerUserId,
    metadata: {
      xololoConsultant: newMeta,
    },
  });

  await deleteIndex(prevMeta.userId, sellerUserId);

  // XOLOLO ADR-013 PR E — graba el unassign en el historial.
  try {
    const { recordTransfer, REASONS } = require('./portfolioTransferHistory');
    await recordTransfer({
      sellerUserId,
      fromConsultantUserId: prevMeta.userId,
      toConsultantUserId: null,
      reason: reason || REASONS.UNASSIGNMENT,
      note,
      by,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[sellerConsultantAssignment.recordTransfer unassign]', e?.message);
  }

  return { removed: true, previousConsultantId: prevMeta.userId };
};

module.exports = {
  getAssignedConsultant,
  assignConsultant,
  removeConsultant,
  listSellersByConsultant,
  readFromUser,
};
