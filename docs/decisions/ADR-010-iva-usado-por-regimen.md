# ADR-010 — IVA en usado: fuente de verdad = régimen fiscal SAT

- Fecha: 2026-12-17
- Estado: ACTIVO

## Contexto

El Art. 9 fracc. IV LIVA exime del IVA la enajenación de bienes muebles
usados **a excepción de los enajenados por empresas**. El Art. 16 CFF
define "empresa" como la PF o PM que realiza actividades comerciales,
industriales, agrícolas, ganaderas, pesqueras o silvícolas.

Antes de este ADR, Xololo decidía la exención cruzando `condition='used'`
con un `personType` auto-declarado por el seller (`individual`,
`physical_business`, `moral`). El auto-declarado es blando: el seller
puede marcar `individual` y publicar como empresa en RESICO, perdiendo
la exención real y generando un cálculo incorrecto de IVA en preview y
en el CFDI eventual.

A partir de la Fase 10 (captura CFDI 4.0, commit `9c1522fe0`) el perfil
fiscal del seller ya exige **régimen fiscal SAT literal** (uno de los 6
códigos del catálogo). Con la próxima integración de **Gigstack**,
podremos validar ese régimen contra la **Constancia de Situación Fiscal
SAT** y obtener las **obligaciones** reales del contribuyente.

## Decisión

El **régimen fiscal SAT** es la única fuente de verdad del campo
"¿enajena como empresa?" para efectos del Art. 9-IV LIVA. El
`personType` auto-declarado queda como etiqueta UX (titula el bloque
del form para el seller) y **no participa en el motor fiscal**.

### Matriz LOCKED

| Régimen | personType derivado | ¿Empresa? | Usado |
|---|---|---|---|
| 601 General PM | MORAL | **SÍ** | IVA 16% |
| 603 PM No Lucrativa | MORAL | **SÍ** | IVA 16% |
| 612 Act. Empresariales y Profesionales | PHYSICAL_BUSINESS | **SÍ** *(conservador)* | IVA 16% |
| 621 RIF | PHYSICAL_BUSINESS | **SÍ** | IVA 16% |
| 626 RESICO | PHYSICAL_BUSINESS | **SÍ** | IVA 16% |
| 616 Sin obligaciones | INDIVIDUAL | **NO** | EXENTO 9-IV |
| *(sin régimen declarado)* | PHYSICAL_BUSINESS | **SÍ** *(fail-close retenedor)* | IVA 16% + retenciones |
| *casual_reseller* (sellerMode) | INDIVIDUAL | **NO** | EXENTO 9-IV |

- **612 conservador**: el régimen cubre PF empresarial Y PF profesional
  independiente. El profesional puro (abogado, doctor) que vende su
  laptop usada **debería** estar exento, pero sin Constancia Gigstack no
  podemos discriminar. Default = empresa. Cuando llegue Gigstack y
  reportemos `obligaciones=['servicios_profesionales']` sin
  `['act_empresarial']`, el motor podrá tratar 612 como no-empresa.
- **Default sin régimen = PHYSICAL_BUSINESS**: fail-close del lado
  retenedor. PM (MORAL) no retiene LISR 113-A ni LIVA 18-J, entonces
  usar MORAL como default dejaría a Xololo sin retener a sellers de
  régimen desconocido — riesgo de responsabilidad solidaria LISR 113-C
  fracc III. El 95% de sellers Xololo son PF empresarial (RESICO/612);
  el default retiene correcto para ellos. PM genuina debe declarar
  601/603 explícitamente para caer en MORAL.
- **casual_reseller SIEMPRE INDIVIDUAL**: su modo manda sin requerir
  régimen (el seller firmó la declaración de Art. 9-IV al activarlo).

### Composición con otros gates

1. **Art. 9-IV auto-override** (`resolveUsedGoodsOverride`): solo aplica
   si `condition='used'` Y el personType efectivo derivado del régimen
   es INDIVIDUAL. Antes era `personType === INDIVIDUAL` auto-declarado.
2. **Override manual aprobado por OPS** (`exento_9_iv` en
   `publicData.taxClassification`): queda **invalidado silenciosamente**
   por el motor si el seller cambió a un régimen empresarial. El
   `TaxClassificationField` ya no ofrece la opción cuando el régimen es
   empresarial. Al detectarse cambio de régimen non-enterprise →
   enterprise con overrides activos, se encola un ticket OPS para
   revisión (hook en `ManageAccountPage` TaxProfileForm submit —
   follow-up, aún no implementado).
3. **Gate antifraude (`xololoCanPublishTaxProfile`)** y **plan gate
   (ADR-007)**: ortogonales a este ADR; siguen aplicando como hasta
   ahora.

## LOCKED

- `ENTERPRISE_REGIMENES = {601, 603, 612, 621, 626}` — en
  `src/util/xololoRegimenFiscal.js` y espejo en
  `server/api-util/taxProfileGate.js`. Agregar/quitar régimen exige:
  (a) opinión fiscalista formal, (b) actualización de este ADR, (c)
  commit que actualice ambos archivos en el mismo cambio.
- Default sin régimen = MORAL (fail-close).
- `personType` auto-declarado NUNCA se usa como fuente de verdad en el
  motor fiscal. Si un caller lo pasa, se ignora cuando llega sellerMode
  o regimenFiscal. Shim `resolveEffectivePersonType` en
  `xololoSellerMode.js`.

## Follow-ups

1. **OPS ticket por cambio de régimen**: hook en el submit del
   `TaxProfileForm`. Cuando `oldRegimen` no-empresarial → `newRegimen`
   empresarial y existen listings con `taxClassification.code =
   'exento_9_iv'` aprobados, crear ticket OPS con la lista de listings
   afectados para revisión manual.
2. **Gigstack: validación de Constancia**. Al parsear la CSF, extraer
   `obligaciones[]` y discriminar 612-empresarial vs 612-profesional
   puro. Refinar el mapping (`612 + obligaciones=['servicios_profesionales'
   only] → INDIVIDUAL`).
3. **Régimen 605 Sueldos**: no está en el catálogo hoy (`satCfdiCatalogs.js`
   solo expone 6 regímenes). Un empleado puro que venda su laptop debería
   caer en 605 → INDIVIDUAL. Si Gigstack reporta 605, exponerlo como
   `requiresNonEnterpriseRegimen=true` y agregarlo al catálogo.
4. **Vehículos usados por empresa (Art. 27 Reglamento LIVA)**: régimen
   especial IVA sobre margen. Fuera de scope v1. Si llega a existir
   categoría "vehículos" en Xololo, abrir ADR específico.

## Smoke test (preview)

Setup: seller con `publicData.sellerMode='store'`,
`protectedData.xololoTaxProfile.regimenFiscal='626'`.

Crear listing `condition='used'`, categoría cualquiera, precio $2,200.

**Antes de ADR-010**: preview puede mostrar `IVA Exento $0.00` + nota
"Se cobra IVA 16%" simultáneamente (inconsistente).

**Después de ADR-010**: preview muestra `IVA 16% $351.72` + retenciones
ISR 2.5% + IVA 50% (si aplica). La nota educativa dice "Venta comercial
de artículo usado…".
