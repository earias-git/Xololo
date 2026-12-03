// XOLOLO 2026-12-03 — PR 2 ADR-008 cálculo paquetería.
// Smoke tests del motor qty-aware por caja.

const {
  aggregateParcel,
  aggregateParcelForQuotation,
  expandItemIntoBoxes,
  expandCartIntoBoxes,
  enforceCarrierLimits,
  MAX_WEIGHT_KG_PER_BOX,
  MAX_LONGEST_SIDE_CM,
} = require('./cartShipping');

const jar = (overrides = {}) => ({
  title: 'Jarrón',
  weightGrams: 800,
  dimensionLengthCm: 25,
  dimensionWidthCm: 25,
  dimensionHeightCm: 40,
  quantity: 1,
  itemsPerBox: null,
  boxWeightGrams: 0,
  ...overrides,
});

describe('expandItemIntoBoxes — PR 2 qty-aware', () => {
  test('sin itemsPerBox: qty=1 → 1 caja', () => {
    const boxes = expandItemIntoBoxes(jar({ quantity: 1 }));
    expect(boxes).toHaveLength(1);
    expect(boxes[0].height).toBe(40);
    expect(boxes[0].weight).toBe(0.8);
  });

  test('sin itemsPerBox: qty=5 → 5 cajas unitarias (clásico)', () => {
    const boxes = expandItemIntoBoxes(jar({ quantity: 5 }));
    expect(boxes).toHaveLength(5);
    expect(boxes.every(b => b.height === 40 && b.weight === 0.8)).toBe(true);
  });

  test('itemsPerBox=10, qty=25, boxWeightGrams=500 → 3 cajas (10+10+5)', () => {
    const boxes = expandItemIntoBoxes(
      jar({ quantity: 25, itemsPerBox: 10, boxWeightGrams: 500 })
    );
    expect(boxes).toHaveLength(3);
    // Dos cajas llenas: 10 * 800 + 500 = 8500 g = 8.5 kg
    expect(boxes[0].weight).toBe(8.5);
    expect(boxes[1].weight).toBe(8.5);
    // Caja parcial: 5 * 800 + 500 = 4500 g = 4.5 kg
    expect(boxes[2].weight).toBe(4.5);
    // Todas tienen las dimensiones del empaque base, no apiladas
    expect(boxes.every(b => b.height === 40)).toBe(true);
    expect(boxes.every(b => b.length === 25 && b.width === 25)).toBe(true);
  });

  test('itemsPerBox=10, qty=10 → 1 caja llena', () => {
    const boxes = expandItemIntoBoxes(jar({ quantity: 10, itemsPerBox: 10 }));
    expect(boxes).toHaveLength(1);
    expect(boxes[0].weight).toBe(8); // 10 * 0.8
  });

  test('itemsPerBox=10, qty=3 → 1 caja parcial', () => {
    const boxes = expandItemIntoBoxes(jar({ quantity: 3, itemsPerBox: 10 }));
    expect(boxes).toHaveLength(1);
    expect(boxes[0].weight).toBe(2.4); // 3 * 0.8
  });
});

describe('aggregateParcelForQuotation — PR 4 hotfix: una caja representativa', () => {
  test('sin itemsPerBox: qty=25 devuelve UNA caja (40cm alto), weight = promedio', () => {
    const parcel = aggregateParcelForQuotation([jar({ quantity: 25 })]);
    // PR 4: ya NO se apila altura. Dim = una caja individual.
    expect(parcel.height).toBe(40);
    expect(parcel.length).toBe(25);
    expect(parcel.width).toBe(25);
    // weight = promedio = 0.8 kg (todas las "cajas" iguales de 1 pza)
    expect(parcel.weight).toBeCloseTo(0.8, 2);
    expect(parcel.boxCount).toBe(25);
  });

  test('itemsPerBox=10: qty=25 devuelve UNA caja de 40cm, weight = (8.5+8.5+4.5)/3', () => {
    const parcel = aggregateParcelForQuotation([
      jar({ quantity: 25, itemsPerBox: 10, boxWeightGrams: 500 }),
    ]);
    // Una sola caja de 25×25×40 (no apilada)
    expect(parcel.height).toBe(40);
    expect(parcel.length).toBe(25);
    expect(parcel.width).toBe(25);
    // weight promedio: 21.5 kg total / 3 cajas ≈ 7.17
    expect(parcel.weight).toBeCloseTo(7.17, 1);
    expect(parcel.boxCount).toBe(3);
  });

  test('carrito mixto: dim max de cualquier box, weight promedio', () => {
    const parcel = aggregateParcelForQuotation([
      jar({ quantity: 25, itemsPerBox: 10, boxWeightGrams: 500 }),
      jar({
        title: 'Figura',
        quantity: 3,
        weightGrams: 300,
        dimensionLengthCm: 15,
        dimensionWidthCm: 15,
        dimensionHeightCm: 20,
        itemsPerBox: null,
      }),
    ]);
    // max de las dims: jarrón 25×25×40, figura 15×15×20 → 25×25×40
    expect(parcel.length).toBe(25);
    expect(parcel.width).toBe(25);
    expect(parcel.height).toBe(40);
    // Total: 3 jar boxes (21.5 kg) + 3 figura boxes (0.9 kg) = 22.4 kg / 6 ≈ 3.73
    expect(parcel.weight).toBeCloseTo(3.73, 1);
    expect(parcel.boxCount).toBe(6);
  });
});

describe('expandCartIntoBoxes — array real para /shipments', () => {
  test('items mixtos devuelven array completo con dimensiones correctas', () => {
    const boxes = expandCartIntoBoxes([
      jar({ quantity: 25, itemsPerBox: 10, boxWeightGrams: 500 }),
      jar({
        title: 'Figura',
        quantity: 2,
        weightGrams: 300,
        dimensionLengthCm: 15,
        dimensionWidthCm: 15,
        dimensionHeightCm: 20,
      }),
    ]);
    expect(boxes).toHaveLength(5); // 3 jarrones + 2 figuras unitarias
    const jarroneBoxes = boxes.filter(b => b.title === 'Jarrón');
    const figuraBoxes = boxes.filter(b => b.title === 'Figura');
    expect(jarroneBoxes).toHaveLength(3);
    expect(figuraBoxes).toHaveLength(2);
    expect(figuraBoxes.every(b => b.weight === 0.3 && b.height === 20)).toBe(true);
  });
});

describe('aggregateParcel (legacy) — sin regresión', () => {
  test('sigue haciendo stacking simple multiplicando por qty', () => {
    const parcel = aggregateParcel([jar({ quantity: 5 })]);
    expect(parcel.height).toBe(200); // 40 * 5
    expect(parcel.weight).toBe(4); // 0.8 * 5
  });
});

describe('enforceCarrierLimits — PR 3 red de seguridad', () => {
  const box = (overrides = {}) => ({
    length: 30,
    width: 30,
    height: 40,
    weight: 10,
    title: 'Box',
    listingId: 'L1',
    itemsInside: 1,
    ...overrides,
  });

  test('cajas bajo umbrales pasan sin cambio', () => {
    const out = enforceCarrierLimits([box({ weight: 20 })]);
    expect(out).toHaveLength(1);
    expect(out[0].weight).toBe(20);
    expect(out[0].splitFromOverweight).toBeUndefined();
  });

  test('caja de 30 kg se divide en 2 de 15 kg', () => {
    const out = enforceCarrierLimits([box({ weight: 30 })]);
    expect(out).toHaveLength(2);
    expect(out[0].weight).toBe(15);
    expect(out[1].weight).toBe(15);
    expect(out.every(b => b.splitFromOverweight === true)).toBe(true);
    // Dimensiones no cambian al partir por peso
    expect(out.every(b => b.length === 30 && b.width === 30 && b.height === 40)).toBe(true);
  });

  test('caja de 60 kg se divide en 3 de 20 kg (ceil(60/25)=3)', () => {
    const out = enforceCarrierLimits([box({ weight: 60 })]);
    expect(out).toHaveLength(3);
    expect(out[0].weight).toBe(20);
    expect(out[1].weight).toBe(20);
    expect(out[2].weight).toBe(20);
  });

  test('caja con lado > 120 cm lanza error legible', () => {
    expect(() => enforceCarrierLimits([box({ length: 150 })])).toThrow(/150cm.*máx 120cm/);
    expect(() => enforceCarrierLimits([box({ title: 'Jarrón', length: 150 })])).toThrow(
      /"Jarrón"/
    );
  });

  test('array mixto: solo las excedentes se parten', () => {
    const out = enforceCarrierLimits([
      box({ weight: 10, title: 'A' }),
      box({ weight: 30, title: 'B' }),
      box({ weight: 5, title: 'C' }),
    ]);
    expect(out).toHaveLength(4); // 1 + 2 + 1
    expect(out[0].title).toBe('A');
    expect(out[0].weight).toBe(10);
    expect(out[1].title).toBe('B');
    expect(out[2].title).toBe('B');
    expect(out[3].title).toBe('C');
  });

  test('expandCartIntoBoxes aplica enforce al final', () => {
    // Caja llena de 30 piezas × 1kg + 500g cartón = 30.5 kg → debe partir.
    const item = jar({
      weightGrams: 1000,
      quantity: 30,
      itemsPerBox: 30,
      boxWeightGrams: 500,
    });
    const boxes = expandCartIntoBoxes([item]);
    expect(boxes.length).toBeGreaterThan(1);
    expect(boxes.every(b => b.weight <= MAX_WEIGHT_KG_PER_BOX)).toBe(true);
  });

  test('constantes expuestas coinciden con las esperadas', () => {
    expect(MAX_WEIGHT_KG_PER_BOX).toBe(25);
    expect(MAX_LONGEST_SIDE_CM).toBe(120);
  });
});
