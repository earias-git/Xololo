# ADR-013 — Consultores Xololo: comisiones, cartera y file del consultor

- Fecha: 2026-12-17
- Estado: ACTIVO (PR A entregado; PRs B–E pendientes)

## Contexto

Xololo opera con un canal de consultores humanos — personas externas
contratadas como proveedores que hacen captación, onboarding y soporte
de sellers. Las reglas de comisión, el proceso de pago, la cartera, la
jerarquía (CX / CXL), y el file fiscal/legal de cada consultor deben
quedar normadas para construir el motor de cálculo (PR B), el gatillo
Stripe (PR C), la ventana quincenal de pago (PR D) y el historial de
cambios de cartera (PR E).

El objeto social del acta constitutiva de Xololo de México cubre esta
operación (ver `src/config/xololoLegal.js` y ADR-011).

## Decisiones LOCKED

### 1. Base del 20% — sobre bruto cobrado
La comisión de suscripción = **20% sobre el monto total cobrado con IVA
incluido** (base amigable con lo que Stripe reporta). Si el método de
pago no desglosa IVA, se calcula sobre el neto recibido. Aplica a
Starter + Empresarial, anual y mensual.

### 2. Onboarding — pago único de $499 MXN
Pago fijo único por seller nuevo, no porcentaje. Puede dividirse
cuando la asesoría inicial (ayudar a configurar cuenta, web,
productos, Xololear) la hizo alguien distinto al consultor del seller
(otro CX, personal central de Xololo, etc.). El motor (PR B) permite
split por acuerdo registrado por OPS.

### 3. CXL — 5% extra sobre su cadena
El Consultor Xololo Líder gana **5% adicional** sobre ventas de los CX
subordinados a su `leaderScope` (community / state / region). No sale
del 20% del CX. Xololo paga **25% total** cuando hay CXL arriba.

### 4. Split consultor↔consultor — solo suscripción
El override OPS de split entre dos consultores Xololo registrados
aplica únicamente al concepto **suscripción**. El onboarding es no
splitteable por acuerdo entre CX (solo por regla del punto 2). El 5%
del CXL es independiente del split.

### 5. Causas de cambio de consultor
Lista cerrada de razones registradas en el historial de transferencia
(PR E):
- Voluntad del seller.
- **Solicitud del seller** (incluso sin cambio en su perfil).
- Consultor sale de Xololo (status=resigned).
- Mala calificación — subrazones:
  - Consultor no contestó mensajes >48h.
  - Dio información fiscal/legal incorrecta.
  - Trato irrespetuoso.
  - No asistió a cita agendada.
  - Propuso cobrar fuera de Xololo.
  - Otro — explica.
- **Determinación del super admin** (OPS override explícito).

Regla de pago cuando cambia consultor: lo **ya pagado** queda con el
consultor que lo cobró. La siguiente renovación va al nuevo.

### 6. Asignación geográfica
Prioridad para primera asignación de un prospect:
- Estado + especialidad → consultor con estado + especialidad +
  proximidad (más cercano por municipio).
- Estado solo → consultor del estado; si varios, **más cercano por
  municipio**. Requiere `municipioFiscal` del consultor
  (ADR-013 PR A lo captura).
- Futuro (PR F opcional): shark tank por estado — el CX más activo
  toma el prospect dentro de una ventana.

### 7. Autofactura Gigstack — integración HOY
Al pagar la comisión quincenal (PR D), el consultor con `modoPago =
factura` entra al flujo de autofactura por Gigstack: Xololo emite el
CFDI al consultor automáticamente (Gigstack Connect, ya spike
pendiente). Los demás modos (honorarios/asimilado/comisión) aplican
retenciones ISR + IVA según corresponda al cobrar.

### 8. File del consultor (PR A entregado)
Cada consultor es un proveedor de Xololo. Tiene:
- `tipoPersona` PF / PM.
- Datos CFDI 4.0 (rfc, razón social, régimen, cp fiscal).
- Dirección fiscal con `estadoFiscal` y `municipioFiscal` (crítico
  para asignación geográfica).
- `modoPago` (factura ideal, honorarios/asimilado/comisión fallback).
- Si PM: `operador` = persona física con nombre, email, puesto.
- `role` CX|CXL + `leaderScope` {type, value} si CXL + `cxlUserId`
  (apuntador al líder).
- `status` active|inactive|resigned + `contratoFirmado`.
- Legal files en R2 — `kind` ∈ {csf, contrato, acta, ine_consultor,
  ine_operador, comprobante_dom, rfc, otro}.

## Roadmap de PRs

| PR | Scope | Status |
|---|---|---|
| **A** | File del consultor + endpoints upload/list/delete | ✅ 2026-12-17 |
| **B** | Motor puro `consultantCommissions.js` + 27 tests | ✅ 2026-12-17 |
| **B.5** | Dashboard forecast + endpoints + UI + history real | ✅ 2026-12-17 |
| **C** | Webhook `invoice.paid` → crea `commissionEntries` | ✅ 2026-12-17 |
| **D** | Ventana 15/30 + payout OPS + hook autofactura Gigstack | ✅ 2026-12-17 |
| **E** | Historial de transferencias de cartera + razones | ✅ 2026-12-21 |
| F | (opcional) Shark tank estado | later |

## Motor (PR B)

Ubicación: `server/api-util/consultantCommissions.js`.
API principal:

```js
computeCommissionsForSale({
  saleType,                 // 'subscription' | 'onboarding'
  grossSaleSubunits,        // bruto cobrado al seller (con IVA) — subscription
  cx,                       // {userId, modoPago, tipoPersona, role}
  cxl,                      // opcional — líder del CX
  subscriptionSplit,        // [{consultant, pct}] que suma 100, solo subscription
  onboardingSplit,          // [{consultant, pct}] que suma 100, solo onboarding
  onboardingAmountSubunits, // default 49900 (= $499)
})
→ { entries: [...], totals: {...} }
```

Tabla de retenciones por `modoPago`:

| Modo | IVA desglosado | Ret ISR | Ret IVA | Autofactura Gigstack |
|---|---|---|---|---|
| factura   | 16% | 0% | 0% | sí |
| honorarios | 16% | 10% (Art. 106 LISR) | 2/3 (Art. 1-A LIVA) | no |
| asimilado | no | tabla Art. 96 LISR (TODO PR D) | 0 | no |
| comision  | 16% | 10% | 2/3 | no |

Suma exacta garantizada en splits: la última entry absorbe el
remainder de redondeo.

## LOCKED

- Tabla de comisiones del punto 1-4. Modificarla exige ADR update +
  opinión fiscalista + commit que toque cliente, server y Gigstack.
- Lista de causas de cambio (punto 5) — cerrar para generar métricas
  consistentes de "por qué se van seller".
- `onboarding = $499 MXN` fijo. Si cambia, motor B lo lee de env
  `CONSULTANT_ONBOARDING_MXN` para no tocar código.
- Status `resigned` implica `isActive=false` automático (ya en storage).

## Follow-ups

1. **PR B** — motor puro + ADR mini con la fórmula ejemplificada.
2. **Contrato Xololo–consultor** plantilla legal. Guardar en `legal/`.
3. **Flujo onboarding compartido** — UI para que OPS registre quién
   hizo la asesoría cuando no es el CX del seller.
4. **Retenciones a honorarios/asimilado/comisión** — tabla en PR D con
   retención ISR/IVA correcta por modo.
5. **Cross-check con ADR-011** — las retenciones que Xololo le practica
   al consultor (no al seller) viven en el mismo motor, con Xololo como
   agente retenedor de su propio proveedor. Documentar al armar PR D.

## Referencias

- Acta Xololo de México (`legal/acta-constitutiva-xololo-de-mexico.pdf`)
  objeto social incisos C (herramientas de comercialización) y J
  (capacitación, asesoría, acompañamiento).
- ADR-011 — retenciones 2027.
- Spike Gigstack — `docs/spikes/gigstack-pac-spike.md`.
