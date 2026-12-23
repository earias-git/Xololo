# ADR-011 — Retenciones de plataforma 2027 (LIVA 18-J + LISR 113-A + LIF 2027 Art. 25)

- Fecha: 2026-12-17
- Estado: ACTIVO
- Vigencia aplicada: 1-ene-2027 (fecha de publicación LIF 2027 en DOF:
  13-nov-2026)

## Contexto

El régimen de retenciones por plataformas tecnológicas cambió en dos
ejes para 2027:

1. **Extensión a Personas Morales (PM)**: la LIF 2027 Art. 25 fracción VI
   y IX extiende la retención ISR e IVA a PM que enajenen bienes o
   presten servicios por plataformas. Hasta 2026 era solo PF.
2. **Sustitución de la tasa 1% de LISR 113-A-III**: la LIF 2027 Art.
   25-VI-a sustituye el 1% por **2.5%** aplicable tanto a PF como a PM.

El preview del wizard y el motor `xololoPayout.js` tenían hardcoded
"MORAL → sin retenciones" como regla fiscal 2026, lo cual quedó
obsoleto. Además, `xololoPayout.js` solo soportaba IVA 16% (no zona
fronteriza 8%).

Un análisis exhaustivo del marco legal con lecturas verbatim del
dictamen LIF 2027 (Cámara de Diputados, DICTAMEN_LIF_2027.pdf, 217
páginas, Art. 25 pp. 163-174) está en
[`reports/Retenciones IVA Xololo marketplace.md`](../../reports/Retenciones%20IVA%20Xololo%20marketplace.md).

## Decisión — Matriz canónica LOCKED

| Perfil seller | ISR | IVA 16% | IVA 8% frontera | Notas |
|---|---|---|---|---|
| `casual_reseller` (PF ocasional Art. 9-IV) | **0%** | **0%** (bien usado exento) | n/a | Fuera de 113-A LISR + Art. 9-IV LIVA. Firma declaración de no-habitualidad. |
| PF empresarial con RFC (enajenación/servicios) | **2.5%** (LIF 2027 VI-a) | **8%** base (50% del 16%) | **4%** base (50% del 8%) | Acreditable como pago provisional LISR 113-A. |
| PF empresarial con RFC (transporte/entrega) | **2.1%** (LISR 113-A-I) | 8% base | 4% base | 113-A-I se mantiene sin reforma. |
| PF empresarial con RFC (hospedaje) | **4%** (LISR 113-A-II) | 8% base | 4% base | 113-A-II se mantiene sin reforma. |
| PF empresarial **sin RFC** | **20%** (LIF 2027 VI 3er párr.) | **16%** base (100% del 16%) | **8%** base (100% del 8%) | Sanción por no proporcionar RFC. |
| **PM con RFC** (NUEVO 2027) | **2.5% plano** (LIF 2027 VI 2do párr., sin distinción por actividad) | **8%** base **detrás de flag** `withholdIvaFromPM` | 4% base detrás de flag | Acreditable contra pagos provisionales / anual. |
| **PM sin RFC** (NUEVO 2027) | **20%** (LIF 2027 VI 3er párr.) | 16% base detrás de flag | 8% base detrás de flag | Idem sanción. |
| Residente extranjero sin EP | 2.5% o 20% | **100% del IVA** (LIF 2027 IX-b) | **100%** | Regla especial inciso b). |
| Depósito en cuenta bancaria extranjera | según perfil | **100% del IVA** (LIF 2027 IX-c) | **100%** | Independiente del perfil del seller; detectar via `publicData.payoutBankCountry`. |

### Flag `withholdIvaFromPM` (default OFF)

El inciso a) del Art. 25-IX LIF 2027 remite al texto del 18-J-II-a
párrafo primero LIVA, que literalmente solo menciona "personas
físicas". El reporte de fiscalistas discrepa sobre si la remisión es
suficiente para extender el 50% a PM nacional o si requiere además una
regla de carácter general del SAT (RMF 2027 pendiente de publicar).
Hasta confirmación de fiscalista externo + publicación RMF 2027:

- Flag `withholdIvaFromPM` en `computePayoutBreakdown` default `false`.
- PM con RFC: ISR 2.5% sí; IVA 0% hoy.
- El preview muestra: "PM · LIF 2027 Art. 25-IX pendiente confirmación
  fiscalista — 0% hoy".
- Al confirmarse, el flag pasa a `true` en un single-liner.

## Zona Fronteriza (IVA 8%)

El Decreto de estímulos fiscales para la región fronteriza norte
(DEFRFN, DOF 31-dic-2018) y el Decreto DEFRFS (región sur, DOF 2019)
siguen vigentes hasta 2027. El seller inscrito al "Padrón de
Beneficiarios del Estímulo" con CSF en la región aplica IVA 8%. El
motor:

- `IVA_MODES.FRONTERA = '8%'` como nuevo valor canónico.
- La retención de IVA por plataforma se computa como
  `0.5 * tasaCausada` (con RFC) o `1.0 * tasaCausada` (sin RFC), con
  `tasaCausada ∈ {0.16, 0.08, 0}` por modo. Reutilizable sin ramas por
  modo.
- No aplica a casual_reseller (debe haber actividad empresarial).

## LOCKED

- **Tabla de tasas canónicas** arriba. Modificar exige: (a) opinión
  fiscalista escrita, (b) actualizar este ADR, (c) commit que toque
  cliente (`src/util/xololoPayout.js`, `src/util/withholdings.js`) y
  server (`server/api-util/withholdings*.js` cuando exista) en el mismo
  cambio.
- Default `applyWithholdings = false` sigue siendo el master-switch
  global hasta que Xololo quede inscrita como plataforma tecnológica
  ante SAT. Encendido requiere tarea separada de registro + commit.
- Default `withholdIvaFromPM = false` hasta confirmación fiscalista.
- Para zona fronteriza, requerir `publicData.fronteraVerified=true` +
  padrón SAT antes de aplicar 8%. Mientras tanto: seller declara,
  Xololo gate antifraude (#39) revisa.

## Follow-ups

1. **RMF 2027 monitoreo**: publicación esperada entre 20-dic-2026 y
   10-ene-2027. Revisar reglas 12.2.x y 12.3.x operativas para PM y
   actualización del Complemento Plataformas Rev E → ¿Rev F?
2. **Padrón fronterizo**: integrar verificación con portal SAT para
   confirmar que el seller está inscrito antes de aceptar `FRONTERA`.
3. **Residente extranjero sin EP**: cuando llegue el primer seller
   residente en el extranjero, activar la rama 100% IVA (LIF 2027
   IX-b). Hoy no hay este caso.
4. **Depósito en cuenta extranjera (IX-c)**: inicializar
   `publicData.payoutBankCountry` en el onboarding del store para
   detectar el supuesto. Si Stripe Connect no reporta país directamente,
   derivar del CLABE/IBAN.
5. **Motor server-side**: `withholdings.js` tiene `STORE_PM_WITH_RFC`
   con las tasas correctas; verificar que el flag `withholdIvaFromPM`
   esté sincronizado entre cliente y server (pendiente server-side
   motor real cuando arranque CFDI).

## Smoke tests (vigentes)

Setup `applyWithholdings=true`, precio $2,200 producto `nuevo`,
`sellerMode=store`:

| Perfil seller | ISR | IVA | Monto a recibir |
|---|---|---|---|
| PF RESICO con RFC | $55 (2.5%) | $151.72 (8% de $1,896.55) | ≈ $1,885 |
| PM con RFC | $55 (2.5%) | **$0** (flag OFF) | ≈ $2,036 |
| PM sin RFC | $440 (20%) | **$0** (flag OFF — hoy; cuando se active: $303.45) | ≈ $1,651 |
| PF sin RFC | $440 (20%) | $303.45 (16% de $1,896.55) | ≈ $1,348 |
| Casual Art. 9-IV | $0 | $0 | ≈ $2,091 (solo motor cobro + admin) |

Para zona fronteriza, mismo producto a $1,080 (base $1,000 + 8% IVA):

| Perfil | ISR | IVA retenido | Recibe |
|---|---|---|---|
| PF RESICO con RFC + FRONTERA | $25 (2.5%) | $40 (4% de $1,000) | ≈ $955 |

## Implementación en servidor (2026-12-23)

Sin cambio de tasas. El servidor usa el mismo motor que la vista previa
(`src/util/xololoPayout.js#computePayoutBreakdown`), así el depósito
descuenta exactamente lo que el Negocio ve.

- `server/api-util/withholdingLineItems.js`: al crear el pedido
  (`initiate-privileged`, y `transition-privileged` cuando recalcula
  partidas) agrega `line-item/xololo-isr-withholding` y
  `line-item/xololo-iva-withholding`, negativas y solo del provider.
  Sharetribe deposita el `payoutTotal` al pasar a recibido (código,
  paquetería, encuesta o afirmativa ficta a las 48 h), ya neto. Foto del
  cálculo en `metadata.xololoWithholding`. Espejo de
  `getEffectivePersonType` (ADR-010) con prueba de paridad.
- Base: conceptos que el Negocio factura al Cliente (productos, envío,
  seguro, recolección, menos descuento), sin IVA. Los cargos de Xololo
  (3.6% + IVA, $14 + IVA, comisión) no reducen la base.
- `server/api-util/xololoRetentions.js` + job `xololo-retention-cfdi`:
  días 1 a 5 de cada mes, un CFDI de Retenciones (clave 26, complemento
  plataformas) por Negocio y mes del depósito, emitido por Xololo. Solo
  declara lo que salió de las partidas. Sin Constancia válida → aviso a
  OPS y reintento.
- Interruptores por entorno: `XOLOLO_APPLY_WITHHOLDINGS` y
  `XOLOLO_WITHHOLD_IVA_FROM_PM`, ambos apagados. Encender el primero
  solo con la inscripción SAT; el segundo solo con opinión fiscalista.
- Pendiente fiscalista: envío en la base, base del IVA retenido en el
  CFDI (base gravada sin IVA), forma de pago 04, comisión sin IVA.

## Referencias

- [LIVA (vigente)](http://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf)
- [LISR (vigente)](https://www.diputados.gob.mx/LeyesBiblio/pdf/LISR.pdf)
- [LIF 2027](https://www.diputados.gob.mx/LeyesBiblio/pdf/LIF_2027.pdf)
- [Reporte interno exhaustivo](../../reports/Retenciones%20IVA%20Xololo%20marketplace.md)
- Discrepancia IVA a PM — ver §Discrepancia material del reporte interno.
- [ADR-010 — IVA en usado por régimen](ADR-010-iva-usado-por-regimen.md)
  (régimen fiscal SAT como fuente de verdad).
