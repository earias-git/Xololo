# Spike técnico PAC Gigstack — Xololo

**Fecha:** 2026-12-16
**Owner:** earias
**Objetivo:** validar en sandbox que Gigstack Connect cubre las necesidades de CFDI 4.0 + retenciones + autofactura + multi-RFC para Xololo antes de firmar y cablear en producción.
**Duración estimada:** 4 horas laborales (puede extenderse a 6 si la Rev E falla).
**Decisión que desbloquea:** cerrar pendiente #16 con Gigstack (o reabrir Facturapi como opción si Gigstack falla el spike).

---

## Setup — bloqueadores previos

- [ ] 1. **Cuenta sandbox de Gigstack** confirmada con el account manager. Pedir explícitamente ambiente de pruebas con llaves API aisladas de producción.
- [ ] 2. **2 CSDs de prueba** del SAT, uno para simular `Xololo Technologies` (PM) y otro para simular `Seller demo` (PF). El SAT los expide gratis para ambiente de pruebas. Alternativa: usar los CSDs que proporciona el propio Gigstack si los tiene.
- [ ] 3. **Extra `Connect` habilitado en sandbox**. Sin Connect no se puede probar multi-RFC.
- [ ] 4. **Extra `Self-invoice portal` habilitado**. Sin esto no se prueba autofactura de buyers.
- [ ] 5. **Token API del sandbox** guardado en `.env` local: `PAC_PROVIDER=gigstack`, `GIGSTACK_API_KEY=...` (la llave define test vs live), `GIGSTACK_WEBHOOK_SECRET=whsec_...`.
- [ ] 6. Postman collection o Insomnia con los endpoints principales.

Si cualquier bloqueador falla → **parar el spike**, reportar y reconsiderar.

---

## Tests — 7 escenarios, sin excusas

Cada test debe correr contra el sandbox real, no mock. Resultado esperado + lo que salió documentado abajo.

### Test 1 — Crear organización (seller) + subir CSD

**Objetivo:** confirmar que el flujo multi-RFC funciona con API pura.

```bash
POST /organizations
Body: { rfc, nombre, regimen, cp, ... }
# Esperado: 201 Created con organization_id

POST /organizations/:id/certificates
Body: { csd_cer: base64, csd_key: base64, password: ... }
# Esperado: 200 OK, status "activo"
```

**PASA si:** se puede repetir el flujo N veces con RFCs distintos en menos de 10 segundos cada uno, sin intervención manual.
**FALLA si:** pide confirmación manual por mail / dashboard, o rate limit bajo.

Resultado: _________

---

### Test 2 — CFDI Ingreso 4.0 emitido por el seller

**Objetivo:** validar que un seller (organization en Gigstack) puede emitir CFDI al buyer con sus datos.

```bash
POST /organizations/:sellerId/invoices
Body: {
  cliente: { rfc: "XAXX010101000", nombre: "Público en general", ... },
  conceptos: [{ cantidad: 1, clave: "01010101", descripcion, valor_unitario, impuestos: [{ tipo: "iva", tasa: 0.16 }] }],
  tipo_comprobante: "ingreso",
  forma_pago: "28", // tarjeta
  metodo_pago: "PUE",
  uso_cfdi: "G03",
}
# Esperado: 201 con UUID SAT + XML + PDF URLs
```

**PASA si:** el CFDI timbra en <3s, trae UUID SAT válido, XML descargable y PDF con branding del seller (no de Gigstack).
**FALLA si:** timbrado >5s en p95, o el XML falla validación contra XSD del SAT.

Resultado: _________

---

### Test 3 — CFDI de Retenciones v2.0 con Complemento Servicios Plataformas Tecnológicas **Rev E** ⚠️ CRÍTICO

**Objetivo:** validar el CFDI mensual que Xololo emite al seller con la retención de IVA/ISR por la operación de la plataforma.

```bash
POST /organizations/:xololoId/retentions
Body: {
  retenido: { rfc: sellerRfc, nombre: sellerName, ... },
  periodo: { mes: 12, ejercicio: 2027 },
  totales: { monto_total_operacion, monto_total_grav_iva, monto_total_ret_iva, monto_total_ret_isr },
  complemento: {
    tipo: "servicios_plataformas_tecnologicas",
    version: "E", // ⚠️ CRÍTICO: validar exactamente esta revisión
    datos: { ... }
  }
}
# Esperado: 201 con UUID + XML + PDF
```

**PASA si:** acepta `version: "E"` del complemento y el XML resultante trae el namespace `ServiciosPlataformasTecnologicas` versión E y UUID válido.
**FALLA si:** solo soporta Rev C/D (versión anterior) o no reconoce el complemento → **deal-breaker, cambiamos a Facturapi**.

Resultado: _________

**Nota:** si el account manager dice que la Rev E está en roadmap pero no implementada hoy, preguntar fecha exacta de release y si firman compromiso contractual.

---

### Test 4 — Portal autofactura buyer

**Objetivo:** validar UX del portal y que escala con N sellers.

1. Desde sandbox: crear 2 sellers (organizations) distintos.
2. Emitir 1 "E-Receipt" / ticket por seller a nombre de "Público en general".
3. Abrir el portal autofactura con la URL que da Gigstack.
4. Pasarse el ticket del seller 1 y generar CFDI con RFC real de prueba (ARA720615AB1 o cualquiera válido).
5. Repetir con el ticket del seller 2.

**PASA si:**
- URL del portal se puede personalizar con branding del seller o del marketplace.
- Buyer puede consultar su CFDI después (no solo al momento).
- El portal es 1 por cuenta Xololo (1 URL maestra), no 1 por seller.
- Embedable como iframe en Xololo (opcional pero ideal).

**FALLA si:** requiere abrir cuenta separada por seller o no permite branding.

Resultado: _________

---

### Test 5 — Cancelación + consulta

**Objetivo:** confirmar operaciones post-timbrado.

```bash
DELETE /organizations/:id/invoices/:uuid  # cancelación tipo "01" sin aceptación
GET    /organizations/:id/invoices/:uuid  # consultar status SAT
```

**PASA si:** cancela en <5s y el status se refleja en el dashboard de Gigstack + la consulta de SAT responde.

Resultado: _________

---

### Test 6 — Webhooks

**Objetivo:** validar que Gigstack notifica cambios de estado (timbrado, cancelación, status SAT).

1. Configurar webhook URL a un endpoint temporal (ngrok + servidor local).
2. Disparar un timbrado y una cancelación.
3. Verificar que llega el payload con firma HMAC para validar.

**PASA si:** llegan ambos eventos en <10s con firma HMAC verificable.

Resultado: _________

---

### Test 7 — Volumen: 50 CFDI en 10 minutos

**Objetivo:** validar rate limits reales y que el sandbox aguanta carga realista.

Script simple que timbra 50 CFDI en loop con 12s entre cada uno.

**PASA si:** 50/50 timbran sin 429, con p95 <3s.
**FALLA si:** aparece rate limit <5 req/s o 429 recurrente sin backoff documentado.

Resultado: _________

---

## Decisión al cierre del spike

| Test | Resultado | Deal-breaker si falla? |
|---|---|---|
| 1 — Multi-RFC programático | ⬜ | Sí |
| 2 — CFDI Ingreso 4.0 | ⬜ | Sí |
| 3 — Rev E Retenciones | ⬜ | **Sí (crítico)** |
| 4 — Autofactura portal | ⬜ | Degradable: ver sección fallback |
| 5 — Cancelación | ⬜ | Sí |
| 6 — Webhooks | ⬜ | No (polling como fallback) |
| 7 — Volumen 50/10min | ⬜ | Sí si rate limit <5/s |

**Regla de oro:** si falla cualquier deal-breaker, se descarta Gigstack y se repite el mismo spike con Facturapi. No se trata de "convencerse" — si la Rev E no está, el compliance 2027 no cumple.

---

## Fallback si autofactura (Test 4) falla

Si el portal de Gigstack no escala bien para Xololo, se puede construir un portal propio en Xololo con los endpoints de autofactura de Gigstack (si existen) o con los del motor de Facturapi solo para esa pieza. Costo: 2-3 días de desarrollo. Decisión diferida al cierre del spike.

---

## Métricas a capturar durante el spike

- Tiempo promedio de timbrado (p50/p95/p99).
- Rate limit real observado.
- Tiempo de respuesta del soporte técnico ante 1 pregunta vía el canal que te atendieron bien.
- Latencia de webhooks.
- Costos reales facturados en el sandbox (algunos PAC cobran el sandbox simbólicamente).

---

## Después del spike (si pasa)

1. Documentar resultados en este mismo archivo (completa la columna Resultado).
2. Pedir contrato Gigstack con SLA escrito (ver `gigstack-questions.md`).
3. Crear ADR en `docs/decisions/ADR-00X-pac-gigstack.md` registrando la decisión.
4. Cerrar pendiente #16 con PR que implemente `server/api-util/billing/` apuntando al cliente real de Gigstack.
5. Dejar `src/util/withholdings.js` cableado al motor de Gigstack en Fase 2 del roadmap de retenciones.
