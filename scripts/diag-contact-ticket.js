// node scripts/diag-contact-ticket.js <folioOrPrefix>
// Lee un ticket de contacto directo desde R2 y muestra los campos
// que importan para el bloque "Agendar videollamada" del ack email.
require('dotenv').config();
const { S3Client, ListObjectsV2Command, GetObjectCommand } = require('@aws-sdk/client-s3');

const BUCKET = process.env.R2_BUCKET || 'xololo-media';
const r2 = new S3Client({
  region: 'auto',
  endpoint: process.env.R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

async function main() {
  const folio = (process.argv[2] || '').toLowerCase();
  if (!folio) {
    console.log('Uso: node scripts/diag-contact-ticket.js <folio o uuid>');
    process.exit(1);
  }
  // Listar contact/by-id/ y buscar el que empiece por el folio
  const list = await r2.send(
    new ListObjectsV2Command({ Bucket: BUCKET, Prefix: 'contact/by-id/', MaxKeys: 1000 })
  );
  const match = (list.Contents || []).find(o =>
    o.Key.toLowerCase().includes(`/${folio}`)
  );
  if (!match) {
    console.log('No encontré ticket con prefijo', folio);
    console.log('Keys disponibles (hasta 20):');
    (list.Contents || []).slice(0, 20).forEach(o => console.log(' ', o.Key));
    return;
  }
  const obj = await r2.send(new GetObjectCommand({ Bucket: BUCKET, Key: match.Key }));
  const body = await obj.Body.transformToString();
  const ticket = JSON.parse(body);
  console.log('Key:', match.Key);
  console.log('---');
  console.log('id:', ticket.id);
  console.log('token:', ticket.token ? '✓ present' : '✗ MISSING');
  console.log('requester.email:', ticket.requester?.email);
  console.log('context.topic:', ticket.context?.topic);
  console.log('context.wantsConsultant:', ticket.context?.wantsConsultant);
  console.log('assignedTo:', ticket.assignedTo ? ticket.assignedTo : '✗ NULL');
  console.log('history:', (ticket.history || []).map(h => `${h.at} ${h.type}`).join('\n         '));
  console.log('---');
  const SELLER_PROSPECT = ['presentacion_xololo','publicar_producto','configurar_tienda','onboarding','comunidad_opf'];
  const cond = {
    wantsConsultant: ticket?.context?.wantsConsultant === true,
    isSellerProspectTopic: SELLER_PROSPECT.includes(ticket?.context?.topic),
    hasAssignedTo: !!ticket?.assignedTo,
    hasToken: !!ticket?.token,
  };
  console.log('Condiciones para bloque Agendar en ack email:');
  Object.entries(cond).forEach(([k, v]) => console.log(' ', v ? '✓' : '✗', k));
  console.log('Resultado:', Object.values(cond).every(Boolean) ? 'DEBERÍA incluir CTA' : 'NO incluye CTA');
}

main().catch(e => { console.error(e); process.exit(1); });
