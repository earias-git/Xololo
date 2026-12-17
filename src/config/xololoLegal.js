// XOLOLO 2026-12-17 — Datos legales canónicos de la entidad jurídica
// que opera Xololo.
//
// Fuente: Acta constitutiva — Escritura 43,056, Volumen 656,
// Página 195, otorgada el 5 de diciembre de 2026 ante el Lic. José
// Eduardo Menéndez Serrano, Notario Público Titular de la Notaría
// Pública Número Siete de la Primera Demarcación Notarial del Estado
// de Morelos, con sede en Cuernavaca. Escaneo del acta en
// `legal/acta-constitutiva-xololo-de-mexico.pdf`.
//
// IMPORTANTE: estas constantes se usan en CFDI de ingresos por
// comisión Xololo al seller, footer de la plataforma, Términos y
// Condiciones, correos transaccionales, contratos, y en cualquier
// lugar donde la plataforma se identifique a sí misma.
//
// NO reemplazar con placeholders ni con otras razones sociales. Si
// cambia cualquier dato legal (RFC, domicilio, representante), hay que:
//   1. Actualizar aquí.
//   2. Agregar el PDF actualizado a `legal/`.
//   3. Correr grep por la razón social anterior en el código y
//      reemplazar.
//   4. Actualizar los templates de correos y CFDI.

export const XOLOLO_LEGAL = Object.freeze({
  // Denominación literal del acta — sin acento, en mayúsculas, como
  // aparece en la Cláusula Segunda del acta y en la autorización SE.
  denominacion: 'XOLOLO DE MEXICO',

  // Nombre comercial completo para uso en UI / correos / docs.
  // Incluye acento y la forma legal.
  razonSocial: 'Xololo de México, S. de R.L. de C.V.',

  // Forma social desglosada.
  tipoSocietario: 'Sociedad de Responsabilidad Limitada de Capital Variable',
  abreviatura: 'S. DE R.L. DE C.V.',

  // Fecha de constitución (ISO).
  fechaConstitucion: '2026-12-05',

  // Datos de la escritura.
  escritura: Object.freeze({
    numero: '43,056',
    volumen: '656',
    pagina: '195',
  }),

  // Notaría de constitución.
  notaria: Object.freeze({
    numero: 7,
    demarcacion: 'Primera Demarcación Notarial del Estado de Morelos',
    sede: 'Cuernavaca, Morelos',
    notario: 'José Eduardo Menéndez Serrano',
  }),

  // Domicilio social (Cláusula Segunda del acta — Artículo Segundo).
  // El domicilio FISCAL para CFDI se captura por separado cuando se
  // obtenga la CSF del SAT; mientras tanto se asume el social.
  domicilioSocial: Object.freeze({
    ciudad: 'Cuernavaca',
    estado: 'Morelos',
    pais: 'México',
  }),

  // Clave Única del Documento (SE) de autorización de denominación.
  cuadSE: 'A202611300851499857',

  // RFC — PENDIENTE. El usuario lo añadirá cuando SAT lo emita.
  // Hasta entonces, los CFDI de comisión Xololo NO se pueden timbrar.
  rfc: null,

  // Marcas/leyendas útiles para CFDI y footer.
  // Al tener RFC, actualizar `regimenFiscal` al que elija la empresa
  // (601 General PM es lo más probable).
  regimenFiscal: null, // '601' esperado post-alta SAT
});

// Helper para footer / correos: "Xololo de México, S. de R.L. de C.V.".
export const getNombreLegal = () => XOLOLO_LEGAL.razonSocial;

// Helper para headers CFDI: devuelve denominación literal + forma
// social separada como pide el Anexo 20 CFDI 4.0.
export const getDenominacionCfdi = () => ({
  nombre: XOLOLO_LEGAL.denominacion,
  regimen: XOLOLO_LEGAL.regimenFiscal,
  rfc: XOLOLO_LEGAL.rfc,
});

// true si la entidad ya puede operar como emisor CFDI.
export const isReadyForCfdiEmission = () =>
  !!XOLOLO_LEGAL.rfc && !!XOLOLO_LEGAL.regimenFiscal;
