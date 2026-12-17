---
name: retenciones-sat-2027
description: Consulta OBLIGATORIA antes de tocar cualquier cálculo de retención ISR, IVA, o payout del seller en Xololo. Blinda contra errores recurrentes al implementar reglas fiscales SAT para plataformas digitales (LIVA 18-J, LISR 113-A, LIF 2027 Art. 25). Si el motor devuelve cero retenciones para una PM o para zona fronteriza, probablemente este skill no se leyó.
---

# Retenciones SAT 2027 — Guía canónica Xololo

**Este documento es la fuente de verdad del régimen de retenciones por
plataformas tecnológicas**. Antes de tocar `src/util/xololoPayout.js`,
`src/util/withholdings.js`, el preview `XoloPayoutPreview`, o cualquier
código que calcule retenciones ISR / IVA, lee el ADR y esta guía.

## ADR + reporte autorizados

- **ADR-011** — `docs/decisions/ADR-011-retenciones-plataforma-2027.md`:
  matriz LOCKED de tasas.
- **ADR-010** — `docs/decisions/ADR-010-iva-usado-por-regimen.md`:
  régimen fiscal SAT como fuente de verdad del "¿es empresa?".
- **Reporte exhaustivo** — `reports/Retenciones IVA Xololo marketplace.md`:
  análisis completo del marco legal con texto literal del LIF 2027
  Art. 25 VI y IX.

## Reglas inquebrantables

### 1. PM retiene desde 2027 (nuevo)
LIF 2027 Art. 25-VI extiende la retención ISR del 113-A LISR a PM.
Tasa plana **2.5%** con RFC, **20%** sin RFC. Acreditable contra pagos
provisionales / declaración anual.

❌ **Errores clásicos a evitar:**
- "PM no entra a 113-A, retención = 0" ← VERDADERO solo hasta 2026.
- "PM es MORAL por default fail-close, por eso 0 retención" ← NO. PM
  retiene 2.5% ISR plano.

### 2. IVA a PM — detrás de flag

Mientras **no haya confirmación fiscalista escrita + RMF 2027
publicada**, el flag `withholdIvaFromPM` queda en **false**. La
discrepancia está documentada en `reports/Retenciones IVA Xololo
marketplace.md §Discrepancia material`. El texto del 18-J-II-a párrafo
primero LIVA literalmente solo menciona PF; el LIF 2027 Art. 25-IX-a
agrega PM por remisión. Hay lectura dividida.

El motor debe **calcular** la retención correctamente cuando el flag
esté encendido (50% del causado con RFC, 100% sin RFC) pero **no
aplicarla** hasta que confirme fiscalista.

### 3. Zona Fronteriza IVA 8% — DOBLE verificación

Decretos DEFRFN (DOF 31-dic-2018) + DEFRFS (DOF 30-dic-2020). Vigencia
hasta 31-dic-2026; prórroga 2027 firmada 11-dic-2026 pendiente
publicación DOF. `IVA_MODES.FRONTERA = '8%'`. La retención por
plataforma es **50% del IVA causado** sin importar la tasa (8% o 16%) —
se calcula proporcional, no con constantes planas.

**No basta con que el seller esté en un municipio fronterizo.** Se
requiere además inscripción al **Padrón de Beneficiarios del Estímulo**
(regla 11.4.1 RMF, renovación anual). Verificar ambos:

1. `isMunicipioFronterizo(municipio, estado)` → padrón estático del
   catálogo `src/util/xololoFronteraCatalog.js` (ADR-012 LOCKED).
2. `fronteraVerified=true && !expired` → padrón dinámico SAT,
   verificado por OPS (Fase B) o Gigstack (Fase C). **Nunca el
   seller se autodeclara.**

Gate en wizard: solo mostrar `IVA_MODES.FRONTERA` si
`isFronteraEligible(profile)===true`. En Fase A (hoy) siempre false.

❌ **Error clásico:** usar `PCT_RET_IVA = 0.08` hardcoded como si siempre
fuera 16%. En frontera la retención es 4% base, no 8%.

❌ **Error clásico:** activar IVA 8% solo porque el municipio coincide.
Falta Padrón de Beneficiarios.

### 4. Casual reseller — SIEMPRE exento

Art. 9-IV LIVA + fuera de 113-A LISR. Nunca retener a casual sin
importar el régimen fiscal declarado. El sellerMode manda.

### 5. Master-switch global

`applyWithholdings` default `false`. Solo se enciende cuando Xololo
quede inscrita como plataforma tecnológica ante SAT. **No cambiar el
default** sin tarea explícita de registro SAT aprobada.

## Matriz de tasas (copia rápida del ADR-011)

```
                              ISR         IVA 16% (base)     IVA 8% FRONTERA (base)
casual_reseller               0%          0% (Art. 9-IV)     n/a
PF enajenación con RFC        2.5%        8%                 4%
PF transporte con RFC         2.1%        8%                 4%
PF hospedaje con RFC          4%          8%                 4%
PF sin RFC                    20%         16%                8%
PM con RFC (NUEVO 2027)       2.5%        0% (flag OFF)      0% (flag OFF)
PM sin RFC (NUEVO 2027)       20%         0% (flag OFF)      0% (flag OFF)
Residente extranjero sin EP   2.5%/20%    100% IVA           100% IVA
Depósito cuenta extranjera    según perfil 100% IVA           100% IVA
```

## Antes de editar — checklist

1. ¿Tocas `xololoPayout.js` → RET_ISR_PCT_BY_ACTIVITY, PCT_RET_ISR_MORAL,
   IVA_CAUSED_BY_MODE, o la lógica de `computePayoutBreakdown`?
   → **Lee ADR-011 §Decisión primero**.
2. ¿Tocas `withholdings.js` → RETENTION_RATES, FEATURE_FLAGS_DEFAULTS,
   SELLER_TYPES?
   → **Lee ADR-011 §Decisión primero**.
3. ¿Cambias el default de `applyWithholdings` o `withholdIvaFromPM`?
   → **PARAR**. Requiere aprobación del usuario + ADR update.
4. ¿Cambias cualquier tasa de la tabla (2.5%, 2.1%, 4%, 20%, 8%, 4%,
   100%)?
   → **PARAR**. Requiere opinión fiscalista escrita + ADR update + commit
   que toque cliente y server en el mismo cambio.
5. ¿Agregas un nuevo IVA_MODE (ej. "4%" hipotético)?
   → Agrégalo al `IVA_CAUSED_BY_MODE` map; la retención se calcula
   automáticamente proporcional.
6. ¿El preview muestra un número que no coincide con la tabla?
   → **Primero verifica**: (a) `personType` efectivo (ADR-010), (b)
   `applyWithholdings` prop, (c) `ivaMode` prop, (d) `hasRfc` prop. No
   edites el motor sin diagnóstico.

## Follow-ups en curso (no cerrar sin ADR)

- Confirmación fiscalista IVA PM → activar flag.
- RMF 2027 publicación → reglas 12.2.x / 12.3.x operativas.
- Padrón fronterizo → verificación con portal SAT.
- Residente extranjero sin EP → rama 100% IVA.
- Depósito cuenta extranjera → `payoutBankCountry` onboarding store.

## Referencias externas

- [LIVA](http://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf)
- [LISR](https://www.diputados.gob.mx/LeyesBiblio/pdf/LISR.pdf)
- [LIF 2027](https://www.diputados.gob.mx/LeyesBiblio/pdf/LIF_2027.pdf)
- Dictamen LIF 2027 (217 pp.), Art. 25 pp. 163-174 — referencia primaria.
