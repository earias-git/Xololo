# Xololo — Documentos legales

Documentos de la entidad que opera Xololo. Fuente de verdad para
cualquier dato legal de la plataforma. Los datos canónicos en código
viven en [`src/config/xololoLegal.js`](../src/config/xololoLegal.js);
este directorio guarda los PDFs originales.

## Entidad

**Xololo de México, S. de R.L. de C.V.** — Sociedad de Responsabilidad
Limitada de Capital Variable, constituida el **5 de diciembre de 2026**
en Cuernavaca, Morelos.

- Escritura 43,056 — Volumen 656 — Página 195.
- Notaría Pública Número Siete de la Primera Demarcación Notarial del
  Estado de Morelos, con sede en Cuernavaca.
- Notario: Lic. José Eduardo Menéndez Serrano.
- Clave Única del Documento SE (autorización denominación):
  `A202611300851499857`.

## Documentos en este directorio

| Archivo | Contenido | Status |
|---|---|---|
| [`acta-constitutiva-xololo-de-mexico.pdf`](acta-constitutiva-xololo-de-mexico.pdf) | Escaneo del acta constitutiva (16 pp., 15 MB) | ✅ |

## Pendientes

- [ ] **RFC** — pendiente alta ante SAT. Cuando se obtenga:
  - Actualizar `rfc` en `src/config/xololoLegal.js`.
  - Actualizar `regimenFiscal` (esperado 601 General PM).
  - Agregar escaneo de Constancia de Situación Fiscal (CSF) a este
    directorio como `constancia-situacion-fiscal.pdf`.
  - Agregar Cédula del RFC si el SAT la emite.
- [ ] **PAC** — contratar Gigstack o Facturapi para timbrar CFDI con el
  RFC de Xololo. Dependencia del paso anterior. Ver
  `docs/spikes/gigstack-pac-spike.md`.
- [ ] **Registro Público de Comercio** — inscripción del acta (depende
  del notario).
- [ ] **Firma Electrónica (e.firma)** — del representante legal, para
  trámites SAT.
- [ ] **CSD (Certificado de Sello Digital)** — para timbrado CFDI; se
  tramita al tener RFC + e.firma.

## Reglas para agregar documentos legales

1. Mantener nombres de archivo descriptivos en español, lowercase,
   separados por guión. Ej: `constancia-situacion-fiscal.pdf`,
   `acta-asamblea-2027-01-15.pdf`.
2. Si el documento tiene información de terceros (socios, clientes),
   confirmar con el usuario antes de meterlo al repo.
3. PDFs grandes (>5 MB): considerar comprimir con `ps2pdf` o
   ghostscript antes de commitear. Si el repo crece mucho, migrar a
   git-lfs (no configurado al 2026-12-17).
4. Actualizar este README con cada archivo nuevo.
5. Si el documento sustituye a uno anterior (ej. acta modificada),
   renombrar el viejo con fecha (`...-v1-2026-12-05.pdf`) y poner el
   nuevo con el nombre canónico. No borrar históricos.

## Datos sensibles

El acta constitutiva incluye nombres y CURPs de socios. El repo debe
mantenerse **privado**. Si en algún momento se requiere versión
pública (ej. para hostear en landing), generar un extracto sin PII y
subirlo como `legal/acta-constitutiva-publica.pdf`.
