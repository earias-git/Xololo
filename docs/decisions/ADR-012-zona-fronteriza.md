# ADR-012 — Zona fronteriza: IVA 8% con doble verificación

- Fecha: 2026-12-17
- Estado: ACTIVO (Fase A entregada; Fase B pendiente)

## Contexto

Los Decretos de estímulos fiscales DEFRFN (norte, DOF 31-dic-2018) y
DEFRFS (sur, DOF 30-dic-2020) permiten aplicar **IVA 8%** a
contribuyentes con domicilio fiscal, sucursal o establecimiento en 65
municipios fronterizos (44 norte + 22–23 sur). El beneficio se renueva
anualmente por decreto y requiere inscripción al **Padrón de
Beneficiarios del Estímulo** ante el SAT (regla 11.4.1 RMF).

Al 17-dic-2026 la vigencia 2026 está confirmada hasta 31-dic-2026
(DOF 31-dic-2025). La prórroga 2027 fue firmada por la presidenta
Sheinbaum el 11-dic-2026 pero **no publicada aún en el DOF** a esta
fecha. ADR-011 ya expuso `IVA_MODES.FRONTERA='8%'` en el motor de
preview; este ADR agrega la infraestructura de datos y verificación.

## Decisión

Para aplicar IVA 8% el seller debe cumplir **dos condiciones
independientes verificables en su Constancia de Situación Fiscal (CSF)
del SAT**, no solo una:

1. **Padrón de municipios** (estático, público): el municipio fiscal
   del seller debe estar en el catálogo de 44 + ~23 municipios del
   decreto. Lista LOCKED en `src/util/xololoFronteraCatalog.js`.
2. **Padrón de Beneficiarios del Estímulo** (dinámico, SAT): el seller
   debe estar inscrito y vigente. El acuse se incluye en la CSF o se
   descarga por separado desde el portal SAT. Renovación anual antes
   del 31-mar.

Ambos se verifican por OPS (Fase B); Gigstack automatizará ambos al
parsear la CSF (Fase C).

## Fase A — Captura + heurística UX (ENTREGADA)

- `src/util/xololoFronteraCatalog.js` LOCKED con los 44 + ~23
  municipios + estados + decreto fuente.
- `xololoTaxProfile` ampliado con `estadoFiscal`, `municipioFiscal`
  (ambos capturables por el seller), `fronteraVerified`,
  `fronteraVerifiedAt`, `fronteraVerifiedUntil` (solo OPS los setea).
- `TaxProfileForm` muestra banner "posible zona fronteriza" cuando el
  municipio capturado coincide con el catálogo. **No activa IVA 8%.**
- `isFronteraCandidate(profile)` = heurística UX (solo el banner).
- `isFronteraEligible(profile)` = gate real (requiere
  `fronteraVerified && !expired`). En Fase A siempre devuelve false
  porque Fase B aún no verifica.

## Fase B — Workflow OPS verificación (PENDIENTE)

- Endpoint POST `/api/ops/frontera/verify`:
  - Seller sube: (1) CSF SAT ≤30 días, (2) comprobante de domicilio ≤3
    meses, (3) acuse de inscripción al Padrón de Beneficiarios ≤año.
  - OPS revisa los 3 documentos vs el catálogo del ADR.
  - OPS marca `fronteraVerified=true` + `fronteraVerifiedAt=now` +
    `fronteraVerifiedUntil=31-mar-año+1` (estímulo se renueva anualmente).
- `IVA_MODES.FRONTERA` solo se ofrece en el wizard cuando
  `isFronteraEligible(profile)===true`.
- Cron diario `expire-frontera-status`: cuando `now >
  fronteraVerifiedUntil`, degrada a 16% hasta re-verificación.
- Notificación al seller 30 días antes del vencimiento invitando a
  renovar.

## Fase C — Validación automática (post-Gigstack)

- Al recibir la CSF parseada por Gigstack:
  - Extraer `domicilioFiscal.municipio` y `domicilioFiscal.estado`.
  - Extraer `obligaciones[]`. Si incluye el estímulo fronterizo →
    auto-marca `fronteraVerified`.
  - `fronteraVerifiedUntil` = fecha de renovación en obligaciones, o
    31-mar año+1 como fallback.
- OPS solo revisa casos ambiguos o documentos adicionales.

## LOCKED

- Lista de municipios fronterizos en `xololoFronteraCatalog.js`:
  modificar requiere (a) citar el DOF que agrega/quita el municipio,
  (b) actualizar este ADR, (c) opinión fiscalista.
- **El seller NO puede autodeclararse `fronteraVerified=true`.** El
  flag solo lo setea OPS (Fase B) o Gigstack server-side (Fase C).
  `buildTaxProfilePayload` deliberadamente NO incluye esos campos en
  el payload que viene del form.
- Default `IVA_MODES.FRONTERA` ofrecido solo si `isFronteraEligible`.

## Follow-ups

1. **DOF 2027**: monitorear publicación del decreto de prórroga
   anunciado por Sheinbaum el 11-dic-2026. Al confirmarse, no hay
   cambio de código; el catálogo y el flujo ya son 2027-ready.
2. **Fase B workflow OPS**: diseñar el endpoint + UI de upload de 3
   documentos + review queue. Prioridad baja hasta que haya primer
   seller fronterizo.
3. **Cron expiración**: scheduler diario que degrada a 16% al vencer.
4. **Chiapas Decreto SUR — número exacto**: lista oficial reporta
   entre 22 y 23 municipios según fuente. Antes de Fase B confirmar
   contra texto DOF DEFRFS vigente.

## Referencias

- [DEFRFN DOF 31-dic-2018](https://dof.gob.mx/nota_detalle.php?codigo=5547485)
- [DEFRFS DOF 30-dic-2020](https://dof.gob.mx/nota_detalle.php?codigo=5608430)
- [Catálogo c_Estado CFDI 4.0 (Anexo 20 SAT)](http://omawww.sat.gob.mx/tramitesyservicios/Paginas/catalogos_emision_cfdi.htm)
- Regla 11.4.1 RMF 2026 (Padrón de Beneficiarios).
- [ADR-011 — Retenciones 2027](ADR-011-retenciones-plataforma-2027.md).
