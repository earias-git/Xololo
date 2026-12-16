# Preguntas para el account manager de Gigstack

**Contexto a dar a Gigstack:**
> Somos Xololo, marketplace mexicano estilo Mercado Libre pero con foco en pago protegido + sellers verificados. Operamos sobre Sharetribe + Stripe Connect MX. Vamos a integrar un PAC para dos tipos de CFDI:
> (1) CFDI de Ingreso 4.0 que emiten los sellers al buyer cuando se completa una venta.
> (2) CFDI de Retenciones v2.0 con Complemento Servicios Plataformas Tecnológicas Rev E que Xololo emite mensualmente a cada seller con IVA/ISR retenido bajo LIVA 18-J y LISR 113-A/B/C (régimen plataformas digitales).
> Volumen año 1 estimado: 150–500 CFDI/mes mezclados entre los dos tipos. Multi-RFC obligatorio: necesitamos poder crear miles de organizaciones (sellers) programáticamente con sus propios CSDs.
> Estamos evaluando Gigstack Connect contra Facturapi. Nos atendieron muy bien en Gigstack, eso pesa, pero necesitamos cerrar estos puntos técnicos y comerciales antes de firmar.

---

## Compliance 2027

1. **¿Gigstack soporta hoy la Rev E del Complemento "Servicios Plataformas Tecnológicas"?** Esta es crítica — en caso de que respondan "está en roadmap", necesitamos fecha firme de release y compromiso contractual.
2. ¿Qué otros complementos soportan hoy? (lista oficial SAT).
3. ¿Qué versión del CFDI 4.0 implementan? ¿Están al día con la Miscelánea Fiscal 2026 y preparados para la RMF 2027?
4. ¿Cómo manejan el "acceso en línea permanente" (kill switch, regla 2.9.21) requerido al SAT para plataformas tecnológicas?

## Multi-RFC y Connect

5. Con el extra `Connect` activado ($4,900/mes), confirmen: ¿cuántas organizations/RFCs se pueden crear sin cargo adicional? ¿Hay algún tope?
6. ¿Hay límite de velocidad al crear organizations programáticamente? Ejemplo: 100 sellers nuevos el mismo día en temporada alta.
7. ¿Cómo se manejan los CSDs? ¿Se almacenan cifrados en su infraestructura? ¿Qué pasa si un seller quiere rotar su CSD?
8. ¿Se pueden crear cuentas de "sub-emisor" sin que el seller tenga que crear una cuenta propia en Gigstack, o requiere invite por email?

## API y DX

9. ¿Tienen SDK oficial de Node.js? Si no, ¿clientes de la comunidad que recomienden?
10. Link a la documentación técnica pública (idealmente OpenAPI/Postman collection).
11. ¿Hay ambiente sandbox aislado de producción con llaves propias?
12. ¿Soportan webhooks con firma HMAC para notificar cambios de estado (timbrado, cancelación, status SAT)?
13. ¿Rate limits documentados? Picos esperados: 20 CFDI/min en checkout y 500+ CFDI en el cron mensual de retenciones.
14. ¿Timbrado síncrono vs asíncrono? ¿Tiempo p95/p99 en producción?

## Portal autofactura

15. El extra `Self-invoice portal` ($399/mes): ¿es una URL hosteada por Gigstack con branding personalizable, o un componente embebible en nuestro sitio?
16. ¿Es 1 portal por cuenta Xololo (todos los sellers comparten) o 1 por organization?
17. ¿Cómo distingue el buyer de qué seller está autofacturando? ¿Puede consultar sus CFDI después de emitirlos?
18. ¿Soporta E-Receipts / tickets previos al CFDI? ¿Cómo se vincula un ticket a un CFDI autofacturado?

## SLA y soporte (lo que nos genera confianza)

19. **¿Pueden firmar un SLA escrito?** Necesitamos uptime objetivo (≥99.9%), tiempo de respuesta a incidentes, y canal directo (no solo email) para P1.
20. ¿Tienen status page pública (statuspage.io o similar)?
21. ¿Procedimiento documentado de contingencia si su infraestructura cae durante un día de ventas pico (Buen Fin, Black Friday)?
22. ¿Soporte humano telefónico en horario crítico (lunes a sábado 9-23 CDMX)? ¿Existe un canal 24/7 para P1?
23. ¿Account manager asignado post-venta o pasamos a soporte genérico?

## Comercial

24. ¿Descuento por volumen una vez superados X CFDI/mes?
25. ¿Costos adicionales que no aparezcan en la calculadora pública? (ej. almacenamiento histórico, consultas al SAT).
26. ¿Precio garantizado por 12 meses o pueden ajustarlo sin aviso?
27. ¿Términos de salida? Si decidimos mover a otro PAC en 6 meses, ¿cómo migramos el histórico de CFDIs?
28. ¿Facturación mensual postpago o prepago?

## Lock-in y portabilidad

29. ¿Podemos exportar en bulk todos los XML + metadata de los CFDIs timbrados en su plataforma?
30. ¿Los CSDs que subimos se pueden descargar/portar a otro PAC?
31. ¿El UUID SAT lo controla el PAC o es intercambiable entre proveedores?

---

## Qué esperamos escuchar para firmar

- Rev E soportada hoy o fecha firme <30 días.
- SLA 99.9% escrito + canal P1 24/7.
- Multi-RFC programático sin tope real en Connect.
- Sandbox funcional con los extras habilitados (Connect + autofactura).
- Rate limit >= 10 req/s.
- Portal autofactura 1 por cuenta con branding.
