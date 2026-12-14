import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Cuenta, DeudaTarjeta, Prevision, Suscripcion, Tarjeta, Transaccion } from "./db.ts";
import {
  TITULO_SUELDO,
  agruparPorDia,
  esOcurrenciaSueldo,
  ocurrenciasDelMes,
  resumenSueldos,
  sueldosPorDia,
  previsionesEnMes,
  proximasOcurrencias,
  proyectarSaldo,
  realDelMes,
  sueldoCobradoPorDia,
  sueldoDeHoy,
  ocurrenciaParaConciliar,
  saldoPorDia,
  saldoRealPorDia,
  saldosDelCalendario,
  sueldoDiarioEnMes,
  arrastreSueldo,
  saldoSueldo,
  suscripcionesEnMes,
  tarjetasEnMes,
  totalesDelMes,
  diaConSueldoAutomatico,
  type ConfigSueldoDiario,
  type DatosCalendario,
} from "./previsiones.ts";

const prev = (extra: Partial<Prevision>): Prevision => ({
  id: 1,
  tipo: "gasto",
  titulo: "Algo",
  fecha: "2026-12-10",
  monto: 1000,
  moneda: "ARS",
  repetir: "ninguna",
  ...extra,
});

const sub = (extra: Partial<Suscripcion>): Suscripcion => ({
  id: 1,
  descripcion: "Netflix",
  monto: 5000,
  moneda: "ARS",
  categoria: "Ocio",
  cuenta_id: 2,
  dia_cobro: 5,
  activa: true,
  ...extra,
});

const tarjeta = (extra: Partial<Tarjeta> = {}): Tarjeta => ({
  id: 1,
  nombre: "Visa",
  dia_cierre: 20,
  dia_vencimiento: 5,
  limite: 1,
  moneda: "ARS",
  ...extra,
});

const deuda = (extra: Partial<DeudaTarjeta> = {}): DeudaTarjeta => ({
  tarjeta_id: 1,
  periodo: "2026-12",
  monto_total: 10000,
  monto_pagado: 0,
  estado: "pendiente",
  ...extra,
});

const datos = (extra: Partial<DatosCalendario> = {}): DatosCalendario => ({
  previsiones: [],
  suscripciones: [],
  tarjetas: [],
  deudas: [],
  ...extra,
});

const dic = { year: 2026, month: 11 }; // diciembre
const HOY = new Date(2026, 11, 1);

describe("previsionesEnMes", () => {
  test("una previsión única sólo aparece en su mes", () => {
    const p = [prev({ fecha: "2026-12-10" })];
    assert.equal(previsionesEnMes(p, dic).length, 1);
    assert.equal(previsionesEnMes(p, { year: 2027, month: 0 }).length, 0);
    assert.equal(previsionesEnMes(p, { year: 2026, month: 10 }).length, 0);
  });

  test("la mensual aparece desde su fecha en adelante, no antes", () => {
    const p = [prev({ fecha: "2026-10-15", repetir: "mensual" })];
    assert.equal(previsionesEnMes(p, { year: 2026, month: 8 }).length, 0);
    assert.equal(previsionesEnMes(p, { year: 2026, month: 9 })[0]?.fecha, "2026-10-15");
    assert.equal(previsionesEnMes(p, dic)[0]?.fecha, "2026-12-15");
    assert.equal(previsionesEnMes(p, { year: 2028, month: 2 })[0]?.fecha, "2028-03-15");
  });

  test("la mensual del 31 cae el último día de los meses cortos", () => {
    const p = [prev({ fecha: "2026-01-31", repetir: "mensual" })];
    assert.equal(previsionesEnMes(p, { year: 2026, month: 1 })[0]?.fecha, "2026-02-28");
    assert.equal(previsionesEnMes(p, { year: 2028, month: 1 })[0]?.fecha, "2028-02-29");
    assert.equal(previsionesEnMes(p, { year: 2026, month: 3 })[0]?.fecha, "2026-04-30");
  });

  test("la anual cae sólo en su mes, cada año, y el 29/2 pasa al 28/2", () => {
    const p = [prev({ fecha: "2028-02-29", repetir: "anual" })];
    assert.equal(previsionesEnMes(p, { year: 2028, month: 1 })[0]?.fecha, "2028-02-29");
    assert.equal(previsionesEnMes(p, { year: 2029, month: 1 })[0]?.fecha, "2029-02-28");
    assert.equal(previsionesEnMes(p, { year: 2029, month: 2 }).length, 0);
    assert.equal(previsionesEnMes(p, { year: 2027, month: 1 }).length, 0);
  });

  test("ignora las eliminadas y las de fecha inválida", () => {
    const p = [
      prev({ id: 1, eliminado: true }),
      prev({ id: 2, fecha: "mañana" }),
      prev({ id: 3, fecha: "2026-13-40" }),
    ];
    assert.equal(previsionesEnMes(p, dic).length, 0);
  });

  test("cumplida sólo cuenta en las que no se repiten, y las notas no tienen monto", () => {
    const unica = previsionesEnMes([prev({ cumplida: true })], dic)[0];
    const repite = previsionesEnMes([prev({ cumplida: true, repetir: "mensual" })], dic)[0];
    const nota = previsionesEnMes([prev({ tipo: "nota", monto: 999 })], dic)[0];
    assert.equal(unica.cumplida, true);
    assert.equal(repite.cumplida, false, "sin meses cumplidos, la repetida no está cumplida");
    const repiteCumplida = previsionesEnMes([prev({ repetir: "mensual", cumplidas_meses: ["2026-12"] })], dic)[0];
    assert.equal(repiteCumplida.cumplida, true);
    const otroMes = previsionesEnMes([prev({ repetir: "mensual", cumplidas_meses: ["2026-12"] })], { year: 2027, month: 0 })[0];
    assert.equal(otroMes.cumplida, false, "cada mes se cumple por separado");
    assert.equal(nota.monto, 0);
  });

  test("sale ordenado por fecha y, en el mismo día, ingresos antes que gastos", () => {
    const p = [
      prev({ id: 1, fecha: "2026-12-20", titulo: "C" }),
      prev({ id: 2, fecha: "2026-12-05", tipo: "gasto", titulo: "B" }),
      prev({ id: 3, fecha: "2026-12-05", tipo: "ingreso", titulo: "A" }),
    ];
    assert.deepEqual(
      previsionesEnMes(p, dic).map((o) => o.prevision?.id),
      [3, 2, 1],
    );
  });
});

describe("suscripcionesEnMes", () => {
  test("aparecen como gasto automático en su día de cobro", () => {
    const [o] = suscripcionesEnMes([sub({ dia_cobro: 5 })], dic, HOY);
    assert.equal(o.fecha, "2026-12-05");
    assert.equal(o.tipo, "gasto");
    assert.equal(o.origen, "suscripcion");
    assert.equal(o.cumplida, false);
  });

  test("un día de cobro 31 cae el último día de un mes corto", () => {
    const [o] = suscripcionesEnMes([sub({ dia_cobro: 31 })], { year: 2027, month: 1 }, HOY);
    assert.equal(o.fecha, "2027-02-28");
  });

  test("no aparecen en meses pasados, y sí en el actual y los futuros", () => {
    const s = [sub({})];
    assert.equal(suscripcionesEnMes(s, { year: 2026, month: 10 }, HOY).length, 0);
    assert.equal(suscripcionesEnMes(s, dic, HOY).length, 1);
    assert.equal(suscripcionesEnMes(s, { year: 2027, month: 5 }, HOY).length, 1);
  });

  test("las pausadas o eliminadas no aparecen; la ya cobrada este mes se marca cumplida", () => {
    const s = [
      sub({ id: 1, activa: false }),
      sub({ id: 2, eliminado: true }),
      sub({ id: 3, ultimo_cobro_periodo: "2026-12" }),
      sub({ id: 4, ultimo_cobro_periodo: "2026-11" }),
    ];
    const out = suscripcionesEnMes(s, dic, HOY);
    assert.deepEqual(
      out.map((o) => [o.clave.split("-")[0], o.cumplida]),
      [
        ["s3", true],
        ["s4", false],
      ],
    );
  });
});

describe("tarjetasEnMes", () => {
  test("el resumen del período cae en ese mes, el día de vencimiento, por lo que falta pagar", () => {
    const [o] = tarjetasEnMes([tarjeta()], [deuda({ monto_pagado: 4000 })], dic);
    assert.equal(o.fecha, "2026-12-05");
    assert.equal(o.monto, 6000);
    assert.equal(o.tipo, "gasto");
    assert.equal(o.origen, "tarjeta");
    assert.equal(o.cumplida, false);
  });

  test("un resumen pagado entero queda cumplido con su monto total", () => {
    const [o] = tarjetasEnMes([tarjeta()], [deuda({ monto_pagado: 10000, estado: "pagada" })], dic);
    assert.equal(o.cumplida, true);
    assert.equal(o.monto, 10000);
  });

  test("vencimiento 31 cae el último día de un mes corto; otros períodos y deudas en cero no aparecen", () => {
    const feb = { year: 2027, month: 1 };
    assert.equal(
      tarjetasEnMes([tarjeta({ dia_vencimiento: 31 })], [deuda({ periodo: "2027-02" })], feb)[0]?.fecha,
      "2027-02-28",
    );
    assert.equal(tarjetasEnMes([tarjeta()], [deuda({ periodo: "2027-01" })], dic).length, 0);
    assert.equal(tarjetasEnMes([tarjeta()], [deuda({ monto_total: 0 })], dic).length, 0);
  });

  test("un solo pago por moneda, con todas las tarjetas juntas", () => {
    const out = tarjetasEnMes(
      [tarjeta(), tarjeta({ id: 2, nombre: "Amex", moneda: "USD" })],
      [deuda(), deuda({ tarjeta_id: 2, monto_total: 80 })],
      dic,
    );
    assert.deepEqual(
      out.map((o) => [o.titulo, o.moneda, o.monto]),
      [
        ["Pago de tarjetas", "ARS", 10000],
        ["Pago de tarjetas", "USD", 80],
      ],
    );
  });

  test("Naranja + Master + Data = un solo gasto, descontando las suscripciones, en el primer vencimiento", () => {
    const out = tarjetasEnMes(
      [
        tarjeta({ id: 1, nombre: "Naranja", dia_vencimiento: 10 }),
        tarjeta({ id: 2, nombre: "Master", dia_vencimiento: 5 }),
        tarjeta({ id: 3, nombre: "Data", dia_vencimiento: 20 }),
      ],
      [
        deuda({ tarjeta_id: 1, monto_total: 50000 }),
        deuda({ tarjeta_id: 2, monto_total: 30000 }),
        deuda({ tarjeta_id: 3, monto_total: 20000 }),
      ],
      dic,
      [sub({ id: 1, monto: 6000, descuenta_de_tarjeta: true }), sub({ id: 2, monto: 4000, descuenta_de_tarjeta: true }), sub({ id: 3, monto: 9999 })],
    );
    assert.equal(out.length, 1);
    assert.equal(out[0].monto, 90000); // 100.000 − 10.000 de suscripciones marcadas
    assert.equal(out[0].fecha, "2026-12-05");
    assert.equal(out[0].cumplida, false);
  });

  test("las suscripciones siguen saliendo aparte en su propia fecha", () => {
    const subs = [sub({ id: 1, monto: 6000, descuenta_de_tarjeta: true, dia_cobro: 15 })];
    const aparte = suscripcionesEnMes(subs, dic, HOY);
    assert.equal(aparte.length, 1);
    assert.equal(aparte[0].fecha, "2026-12-15");
    assert.equal(aparte[0].monto, 6000);
  });

  test("si las suscripciones cubren todo el resumen no queda pago", () => {
    const out = tarjetasEnMes([tarjeta()], [deuda({ monto_total: 5000 })], dic, [
      sub({ monto: 6000, descuenta_de_tarjeta: true }),
    ]);
    assert.equal(out.length, 0);
  });
});

describe("totales y agrupación", () => {
  test("suma por tipo y moneda; libre = ingresos − gastos − ahorros; las notas no suman", () => {
    const p = [
      prev({ id: 1, tipo: "ingreso", monto: 100000 }),
      prev({ id: 2, tipo: "gasto", monto: 30000 }),
      prev({ id: 3, tipo: "ahorro", monto: 20000 }),
      prev({ id: 4, tipo: "nota", monto: 5 }),
      prev({ id: 5, tipo: "ahorro", monto: 50, moneda: "USD" }),
    ];
    const t = totalesDelMes(
      ocurrenciasDelMes(datos({ previsiones: p, suscripciones: [sub({ monto: 5000 })] }), dic, HOY),
    );
    assert.deepEqual(t.ARS, { gastos: 35000, ahorros: 20000, ingresos: 100000, libre: 45000 });
    assert.deepEqual(t.USD, { gastos: 0, ahorros: 50, ingresos: 0, libre: -50 });
  });

  test("un mes sin nada no tiene ninguna moneda", () => {
    assert.deepEqual(totalesDelMes([]), {});
  });

  test("agrupa por día", () => {
    const mapa = agruparPorDia(
      ocurrenciasDelMes(
        datos({
          previsiones: [
            prev({ id: 1, fecha: "2026-12-05" }),
            prev({ id: 2, fecha: "2026-12-05" }),
            prev({ id: 3, fecha: "2026-12-09" }),
          ],
        }),
        dic,
        HOY,
      ),
    );
    assert.equal(mapa.get("2026-12-05")?.length, 2);
    assert.equal(mapa.get("2026-12-09")?.length, 1);
    assert.equal(mapa.get("2026-12-01"), undefined);
  });
});

const cuenta = (extra: Partial<Cuenta>): Cuenta => ({
  id: 1,
  nombre: "Mercado Pago",
  tipo: "digital",
  moneda: "ARS",
  saldo: 100000,
  ...extra,
});

describe("proyectarSaldo", () => {
  test("saldo actual más lo que falta entrar, menos lo que falta gastar; el ahorro se descuenta aparte", () => {
    const d = datos({
      previsiones: [
        prev({ id: 1, tipo: "ingreso", monto: 50000, fecha: "2026-12-20" }),
        prev({ id: 2, tipo: "gasto", monto: 30000, fecha: "2026-12-10" }),
        prev({ id: 3, tipo: "ahorro", monto: 10000, fecha: "2026-12-28" }),
      ],
    });
    const p = proyectarSaldo(d, [cuenta({ saldo: 100000 }), cuenta({ id: 2, saldo: 5000 })], dic, HOY).ARS;
    assert.deepEqual(p, {
      saldoActual: 105000,
      ingresos: 50000,
      gastos: 30000,
      ahorros: 10000,
      saldoEstimado: 125000,
      disponible: 115000,
    });
  });

  test("lo cumplido, las notas y las suscripciones ya cobradas no se vuelven a contar", () => {
    const d = datos({
      previsiones: [
        prev({ id: 1, monto: 30000, cumplida: true }),
        prev({ id: 2, tipo: "nota", monto: 9 }),
      ],
      suscripciones: [sub({ ultimo_cobro_periodo: "2026-12" })],
    });
    assert.equal(proyectarSaldo(d, [cuenta({})], dic, HOY).ARS?.gastos, 0);
  });

  test("hacia un mes futuro acumula todos los meses desde el actual", () => {
    const d = datos({
      previsiones: [prev({ id: 1, tipo: "gasto", monto: 1000, fecha: "2026-12-10", repetir: "mensual" })],
    });
    const feb = { year: 2027, month: 1 };
    assert.equal(proyectarSaldo(d, [cuenta({})], feb, HOY).ARS?.gastos, 3000); // dic + ene + feb
  });

  test("un mes pasado no tiene proyección, y una moneda sin cuentas no se proyecta", () => {
    assert.deepEqual(proyectarSaldo(datos(), [cuenta({})], { year: 2026, month: 10 }, HOY), {});
    const d = datos({ previsiones: [prev({ moneda: "USD", monto: 50 })] });
    const p = proyectarSaldo(d, [cuenta({})], dic, HOY);
    assert.equal(p.USD, undefined);
  });
});

describe("realDelMes", () => {
  const tx = (extra: Partial<Transaccion>): Transaccion => ({
    id: 1,
    cuenta_id: 1,
    tipo: "egreso",
    monto: 1000,
    moneda: "ARS",
    categoria: "Comida",
    descripcion: "x",
    fecha: new Date(2026, 11, 10, 12).toISOString(),
    ...extra,
  });

  test("suma gastos e ingresos del mes por moneda, sin eliminados ni cambios de divisa ni préstamos", () => {
    const r = realDelMes(
      [
        tx({ id: 1, monto: 4000 }),
        tx({ id: 2, tipo: "ingreso", monto: 90000 }),
        tx({ id: 3, monto: 777, eliminado: true }),
        tx({ id: 4, monto: 555, categoria: "Cambio de divisa" }),
        tx({ id: 5, tipo: "prestamo", monto: 321 }),
        tx({ id: 6, monto: 20, moneda: "USD" }),
        tx({ id: 7, monto: 999, fecha: new Date(2026, 10, 30, 12).toISOString() }),
      ],
      dic,
    );
    assert.deepEqual(r.ARS, { gastos: 4000, ingresos: 90000 });
    assert.deepEqual(r.USD, { gastos: 20, ingresos: 0 });
  });

  test("el mes se toma en hora local: un movimiento a las 23:30 del último día es de ese mes", () => {
    const r = realDelMes([tx({ fecha: new Date(2026, 11, 31, 23, 30).toISOString() })], dic);
    assert.equal(r.ARS?.gastos, 1000);
  });
});

describe("proximasOcurrencias", () => {
  test("trae lo no cumplido de los próximos días, cruzando de mes", () => {
    const hoy = new Date(2026, 11, 28); // 28 de diciembre
    const d = datos({
      previsiones: [
        prev({ id: 1, fecha: "2026-12-27", titulo: "ayer" }),
        prev({ id: 2, fecha: "2026-12-28", titulo: "hoy" }),
        prev({ id: 3, fecha: "2027-01-02", titulo: "en 5 días" }),
        prev({ id: 4, fecha: "2027-01-20", titulo: "lejos" }),
        prev({ id: 5, fecha: "2026-12-30", titulo: "hecha", cumplida: true }),
      ],
    });
    assert.deepEqual(
      proximasOcurrencias(d, 7, hoy).map((o) => o.titulo),
      ["hoy", "en 5 días"],
    );
  });
});

describe("sueldos marcados en el calendario", () => {
  const sueldo = (extra: Partial<Prevision>) =>
    prev({ tipo: "ingreso", titulo: TITULO_SUELDO, monto: 800000, ...extra });
  const dic = { year: 2026, month: 11 };

  test("sólo cuenta como sueldo un ingreso manual titulado Sueldo", () => {
    const o = ocurrenciasDelMes(
      datos({
        previsiones: [
          sueldo({ id: 1, fecha: "2026-12-05" }),
          prev({ id: 2, fecha: "2026-12-06", tipo: "gasto", titulo: TITULO_SUELDO }),
          prev({ id: 3, fecha: "2026-12-07", tipo: "ingreso", titulo: "Aguinaldo" }),
        ],
        suscripciones: [sub({ id: 1, descripcion: TITULO_SUELDO })],
      }),
      dic,
      new Date(2026, 11, 1),
    );
    assert.deepEqual(
      o.filter(esOcurrenciaSueldo).map((x) => x.fecha),
      ["2026-12-05"],
    );
  });

  test("sueldosPorDia indexa por fecha y resumenSueldos suma cantidad y total", () => {
    const o = ocurrenciasDelMes(
      datos({
        previsiones: [
          sueldo({ id: 1, fecha: "2026-12-05", monto: 800000 }),
          sueldo({ id: 2, fecha: "2026-12-20", monto: 400000, cumplida: true }),
          sueldo({ id: 3, fecha: "2026-12-25", monto: 100, moneda: "USD" }),
        ],
      }),
      dic,
    );
    const mapa = sueldosPorDia(o);
    assert.deepEqual([...mapa.keys()].sort(), ["2026-12-05", "2026-12-20", "2026-12-25"]);
    assert.equal(mapa.get("2026-12-20")?.cumplida, true);
    assert.deepEqual(resumenSueldos(o), {
      ARS: { cantidad: 2, total: 1200000, pendiente: 800000 },
      USD: { cantidad: 1, total: 100, pendiente: 100 },
    });
  });

  test("un sueldo mensual aparece cada mes y entra en la proyección de saldo", () => {
    const d = datos({ previsiones: [sueldo({ id: 1, fecha: "2026-12-05", repetir: "mensual" })] });
    const feb = ocurrenciasDelMes(d, { year: 2027, month: 1 });
    assert.deepEqual(feb.filter(esOcurrenciaSueldo).map((x) => x.fecha), ["2027-02-05"]);

    const p = proyectarSaldo(d, [cuenta({})], { year: 2027, month: 0 }, new Date(2026, 11, 1));
    assert.equal(p.ARS?.ingresos, 1600000); // dic + ene
    assert.equal(p.ARS?.saldoEstimado, 1700000);
  });
});

describe("sueldo diario automático", () => {
  const cfg = (extra: Partial<ConfigSueldoDiario> = {}): ConfigSueldoDiario => ({
    monto: 40000,
    domingos: true,
    diasLibres: [],
    feriados: [],
    feriadosTrabajados: [],
    ...extra,
  });
  const conSueldo = (extra: Partial<DatosCalendario> = {}, c: Partial<ConfigSueldoDiario> = {}) =>
    datos({ sueldoDiario: cfg(c), ...extra });

  test("prevé un ingreso por cada día del mes entero, domingos incluidos", () => {
    const o = sueldoDiarioEnMes(cfg(), dic, new Date(2026, 11, 10, 12)); // jueves 10
    assert.equal(o.length, 31);
    assert.deepEqual(
      [o[0].fecha, o[0].tipo, o[0].monto, o[0].moneda, o[0].titulo, o[0].origen],
      ["2026-12-01", "ingreso", 40000, "ARS", "Sueldo", "sueldo_diario"],
    );
    assert.ok(o.some((x) => x.fecha === "2026-12-13")); // domingo
    assert.ok(o.every((x) => x.repite));
  });

  test("los días anteriores a hoy vienen cumplidos (ya son reales); hoy y los siguientes, pendientes", () => {
    const o = sueldoDiarioEnMes(cfg(), dic, new Date(2026, 11, 10, 23, 59));
    assert.ok(o.filter((x) => x.fecha < "2026-12-10").every((x) => x.cumplida));
    assert.ok(o.filter((x) => x.fecha >= "2026-12-10").every((x) => !x.cumplida));
    assert.equal(o.filter((x) => x.cumplida).length, 9); // del 1 al 9
  });

  test("con domingos apagado se saltea todos los domingos", () => {
    const o = sueldoDiarioEnMes(cfg({ domingos: false }), dic, new Date(2026, 11, 10, 12));
    assert.equal(o.length, 27); // 31 menos los domingos 6, 13, 20 y 27
    assert.ok(!o.some((x) => ["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27"].includes(x.fecha)));
  });

  test("los días libres (feriados, días que no trabaja) no tienen sueldo", () => {
    const o = sueldoDiarioEnMes(cfg({ diasLibres: ["2026-12-25", "2026-12-08"] }), dic, HOY);
    assert.equal(o.length, 31 - 2);
    assert.ok(!o.some((x) => x.fecha === "2026-12-25" || x.fecha === "2026-12-08"));
  });

  test("un día libre de otro mes no afecta a éste", () => {
    assert.equal(sueldoDiarioEnMes(cfg({ diasLibres: ["2027-01-01"] }), dic, HOY).length, 31);
  });

  test("un mes futuro entero, y un mes pasado nada", () => {
    assert.equal(sueldoDiarioEnMes(cfg(), { year: 2027, month: 0 }, HOY).length, 31);
    assert.equal(sueldoDiarioEnMes(cfg({ domingos: false }), { year: 2027, month: 0 }, HOY).length, 26); // 31 − 5 domingos
    assert.deepEqual(sueldoDiarioEnMes(cfg(), { year: 2026, month: 10 }, HOY), []);
  });

  test("sin monto (0, negativo o NaN) no prevé nada", () => {
    for (const monto of [0, -5, Number.NaN]) assert.deepEqual(sueldoDiarioEnMes(cfg({ monto }), dic, HOY), []);
  });

  test("las claves son únicas dentro del mes", () => {
    const claves = sueldoDiarioEnMes(cfg(), dic, HOY).map((o) => o.clave);
    assert.equal(new Set(claves).size, claves.length);
  });

  test("ocurrenciasDelMes lo incluye sólo si datos.sueldoDiario está definido", () => {
    assert.equal(ocurrenciasDelMes(conSueldo(), dic, HOY).length, 31);
    assert.equal(ocurrenciasDelMes(datos(), dic, HOY).length, 0);
  });

  test("entra en los totales del mes como ingreso", () => {
    const t = totalesDelMes(ocurrenciasDelMes(conSueldo(), dic, HOY)).ARS;
    assert.equal(t?.ingresos, 31 * 40000);
    assert.equal(t?.libre, 31 * 40000);
  });

  test("a mitad de mes los totales siguen mostrando el mes completo", () => {
    const hoy = new Date(2026, 11, 20, 12);
    const t = totalesDelMes(ocurrenciasDelMes(conSueldo(), dic, hoy)).ARS;
    assert.equal(t?.ingresos, 31 * 40000);
  });

  test("pero el saldo estimado sólo suma lo que falta (lo anterior ya está en las cuentas)", () => {
    const hoy = new Date(2026, 11, 20, 12);
    const p = proyectarSaldo(conSueldo(), [cuenta({ saldo: 0 })], dic, hoy).ARS;
    assert.equal(p?.ingresos, 12 * 40000); // del 20 al 31
  });

  test("un sueldo marcado a mano ese día reemplaza al automático (no se duplica)", () => {
    const manual = prev({ id: 7, tipo: "ingreso", titulo: TITULO_SUELDO, monto: 20000, fecha: "2026-12-10" });
    const o = ocurrenciasDelMes(conSueldo({ previsiones: [manual] }), dic, HOY);
    const del10 = o.filter((x) => x.fecha === "2026-12-10" && x.tipo === "ingreso");
    assert.equal(del10.length, 1);
    assert.deepEqual([del10[0].origen, del10[0].monto], ["manual", 20000]);
    assert.equal(o.filter((x) => x.origen === "sueldo_diario").length, 30);
  });

  test("otra previsión de ingreso ese día (que no es 'Sueldo') convive con el automático", () => {
    const otro = prev({ id: 8, tipo: "ingreso", titulo: "Venta", monto: 5000, fecha: "2026-12-10" });
    const o = ocurrenciasDelMes(conSueldo({ previsiones: [otro] }), dic, HOY);
    assert.equal(o.filter((x) => x.fecha === "2026-12-10" && x.tipo === "ingreso").length, 2);
  });

  test("un sueldo manual que se repite cada mes también reemplaza al automático", () => {
    const mensual = prev({ id: 9, tipo: "ingreso", titulo: TITULO_SUELDO, monto: 800000, fecha: "2026-12-15", repetir: "mensual" });
    const o = ocurrenciasDelMes(conSueldo({ previsiones: [mensual] }), dic, HOY);
    assert.equal(o.filter((x) => x.fecha === "2026-12-15" && x.tipo === "ingreso").length, 1);
  });

  test("el automático no cuenta como 'sueldo marcado' (no toca el resumen de la barra)", () => {
    const o = ocurrenciasDelMes(conSueldo(), dic, HOY);
    assert.equal(o.some(esOcurrenciaSueldo), false);
    assert.deepEqual(resumenSueldos(o), {});
    assert.equal(sueldosPorDia(o).size, 0);
  });

  test("proyectarSaldo suma lo que falta cobrar hasta fin de mes, sin los días libres", () => {
    const hoy = new Date(2026, 11, 20, 12);
    const p = proyectarSaldo(conSueldo({}, { diasLibres: ["2026-12-25"] }), [cuenta({ saldo: 10000 })], dic, hoy).ARS;
    assert.equal(p?.ingresos, 11 * 40000); // del 20 al 31 son 12 días, menos el 25
    assert.equal(p?.saldoEstimado, 10000 + 11 * 40000);
  });

  test("proximasOcurrencias no lista el sueldo diario (taparía lo importante)", () => {
    const o = proximasOcurrencias(conSueldo({ previsiones: [prev({ fecha: "2026-12-03" })] }), 7, HOY);
    assert.deepEqual(o.map((x) => x.origen), ["manual"]);
  });
});

describe("feriados en el calendario", () => {
  const FER = {
    "2026-12-07": { nombre: "Puente turístico", tipo: "no_laborable" as const },
    "2026-12-08": { nombre: "Inmaculada Concepción de María", tipo: "feriado" as const },
    "2027-01-01": { nombre: "Año Nuevo", tipo: "feriado" as const },
  };
  const hoy = new Date(2026, 11, 4, 12);
  const cfg = (extra: Partial<ConfigSueldoDiario> = {}): ConfigSueldoDiario => ({
    monto: 40000,
    domingos: true,
    diasLibres: [],
    feriados: [],
    feriadosTrabajados: [],
    ...extra,
  });

  test("aparecen como notas del mes, sin plata", () => {
    const o = ocurrenciasDelMes(datos({ feriados: FER }), dic, hoy).filter((x) => x.origen === "feriado");
    assert.deepEqual(
      o.map((x) => [x.fecha, x.tipo, x.titulo, x.nota, x.monto]),
      [
        ["2026-12-07", "nota", "Puente turístico", "Día no laborable", 0],
        ["2026-12-08", "nota", "Inmaculada Concepción de María", "Feriado nacional", 0],
      ],
    );
  });

  test("los de otros meses no aparecen", () => {
    const o = ocurrenciasDelMes(datos({ feriados: FER }), dic, hoy);
    assert.ok(!o.some((x) => x.fecha === "2027-01-01"));
  });

  test("no suman a los totales ni a la proyección", () => {
    const o = ocurrenciasDelMes(datos({ feriados: FER }), dic, hoy);
    assert.deepEqual(totalesDelMes(o), {});
    assert.deepEqual(proyectarSaldo(datos({ feriados: FER }), [cuenta({})], dic, hoy).ARS?.ingresos, 0);
  });

  test("uno que ya pasó viene cumplido y no se lista como próximo", () => {
    const despues = new Date(2026, 11, 9, 12);
    const o = ocurrenciasDelMes(datos({ feriados: FER }), dic, despues).filter((x) => x.origen === "feriado");
    assert.ok(o.every((x) => x.cumplida));
  });

  test("proximasOcurrencias los lista dentro de la ventana", () => {
    const p = proximasOcurrencias(datos({ feriados: FER }), 7, hoy).map((x) => x.titulo);
    assert.deepEqual(p, ["Puente turístico", "Inmaculada Concepción de María"]);
  });

  test("el sueldo diario no se prevé en feriados por defecto", () => {
    const c = cfg({ feriados: ["2026-12-07", "2026-12-08"] });
    const o = sueldoDiarioEnMes(c, dic, hoy);
    assert.equal(o.length, 29);
    assert.ok(!o.some((x) => x.fecha === "2026-12-07" || x.fecha === "2026-12-08"));
  });

  test("pero sí si ese feriado está marcado como trabajado", () => {
    const c = cfg({ feriados: ["2026-12-07", "2026-12-08"], feriadosTrabajados: ["2026-12-08"] });
    const o = sueldoDiarioEnMes(c, dic, hoy);
    assert.equal(o.length, 30);
    assert.ok(o.some((x) => x.fecha === "2026-12-08"));
    assert.ok(!o.some((x) => x.fecha === "2026-12-07"));
  });

  test("un día libre que además es feriado sigue sin sueldo aunque esté marcado como trabajado", () => {
    const c = cfg({ feriados: ["2026-12-08"], feriadosTrabajados: ["2026-12-08"], diasLibres: ["2026-12-08"] });
    assert.ok(!sueldoDiarioEnMes(c, dic, hoy).some((x) => x.fecha === "2026-12-08"));
  });
});

describe("diaConSueldoAutomatico (qué días ofrecen el interruptor)", () => {
  const hoy = new Date(2026, 11, 10, 12); // jueves
  test("cualquier día del mes actual o de los siguientes sí; de meses pasados no", () => {
    assert.equal(diaConSueldoAutomatico("2026-12-10", true, hoy), true);
    assert.equal(diaConSueldoAutomatico("2026-12-24", true, hoy), true);
    assert.equal(diaConSueldoAutomatico("2026-12-01", true, hoy), true); // ya pasó, pero es de este mes
    assert.equal(diaConSueldoAutomatico("2027-03-05", true, hoy), true);
    assert.equal(diaConSueldoAutomatico("2026-11-30", true, hoy), false);
  });
  test("un domingo depende de si los domingos están incluidos", () => {
    assert.equal(diaConSueldoAutomatico("2026-12-13", true, hoy), true);
    assert.equal(diaConSueldoAutomatico("2026-12-13", false, hoy), false);
  });
  test("una fecha inválida no", () => {
    assert.equal(diaConSueldoAutomatico("hola", true, hoy), false);
  });
});

describe("saldoPorDia (saldo estimado de cada día)", () => {
  const hoy = new Date(2026, 11, 4, 12); // viernes 4
  const ctas = [cuenta({ saldo: 48500 })];
  const ingreso = (fecha: string, monto: number, extra: Partial<Prevision> = {}) =>
    prev({ id: Math.floor(Math.random() * 1e9), tipo: "ingreso", titulo: "Venta", fecha, monto, ...extra });
  const gasto = (fecha: string, monto: number, extra: Partial<Prevision> = {}) =>
    prev({ id: Math.floor(Math.random() * 1e9), tipo: "gasto", fecha, monto, ...extra });

  test("hoy arranca en el saldo actual (más lo que cae hoy) y los días anteriores no se calculan", () => {
    const m = saldoPorDia(datos(), ctas, dic, hoy);
    assert.equal(m.get("2026-12-04"), 48500);
    assert.equal(m.get("2026-12-03"), undefined);
    assert.equal(m.get("2026-12-01"), undefined);
  });

  test("un gasto previsto baja el saldo desde ese día en adelante", () => {
    const m = saldoPorDia(datos({ previsiones: [gasto("2026-12-10", 8500)] }), ctas, dic, hoy);
    assert.equal(m.get("2026-12-09"), 48500);
    assert.equal(m.get("2026-12-10"), 40000);
    assert.equal(m.get("2026-12-31"), 40000);
  });

  test("un ingreso lo sube, y varios movimientos se acumulan en orden", () => {
    const m = saldoPorDia(
      datos({ previsiones: [gasto("2026-12-10", 8500), ingreso("2026-12-12", 30000), gasto("2026-12-20", 50000)] }),
      ctas,
      dic,
      hoy,
    );
    assert.deepEqual(
      ["2026-12-11", "2026-12-12", "2026-12-19", "2026-12-20"].map((f) => m.get(f)),
      [40000, 70000, 70000, 20000],
    );
  });

  test("puede quedar negativo", () => {
    const m = saldoPorDia(datos({ previsiones: [gasto("2026-12-05", 60000)] }), ctas, dic, hoy);
    assert.equal(m.get("2026-12-05"), -11500);
  });

  test("las suscripciones y los resúmenes de tarjeta (gastos fijos) se descuentan solos", () => {
    const d = datos({
      suscripciones: [sub({ dia_cobro: 10, monto: 5000 })],
      tarjetas: [tarjeta({ dia_vencimiento: 15 })],
      deudas: [deuda({ periodo: "2026-12", monto_total: 20000 })],
    });
    const m = saldoPorDia(d, ctas, dic, hoy);
    assert.equal(m.get("2026-12-09"), 48500);
    assert.equal(m.get("2026-12-10"), 43500);
    assert.equal(m.get("2026-12-15"), 23500);
  });

  test("lo cumplido no se descuenta de nuevo (ya está en el saldo)", () => {
    const d = datos({ previsiones: [gasto("2026-12-10", 8500, { cumplida: true })], suscripciones: [sub({ ultimo_cobro_periodo: "2026-12" })] });
    assert.equal(saldoPorDia(d, ctas, dic, hoy).get("2026-12-31"), 48500);
  });

  test("lo vencido sin tildar sigue contando desde hoy (no se registró)", () => {
    const m = saldoPorDia(datos({ previsiones: [gasto("2026-12-02", 8500)] }), ctas, dic, hoy);
    assert.equal(m.get("2026-12-04"), 40000);
  });

  test("el ahorro y las notas no bajan el saldo; lo en dólares no se mezcla", () => {
    const d = datos({
      previsiones: [
        prev({ id: 1, tipo: "ahorro", fecha: "2026-12-10", monto: 10000 }),
        prev({ id: 2, tipo: "nota", fecha: "2026-12-10", monto: 99 }),
        gasto("2026-12-10", 50, { moneda: "USD" }),
      ],
    });
    assert.equal(saldoPorDia(d, ctas, dic, hoy).get("2026-12-31"), 48500);
  });

  test("incluye el sueldo diario automático: cada día suma", () => {
    const d = datos({ sueldoDiario: { monto: 40000, domingos: true, diasLibres: [], feriados: [], feriadosTrabajados: [] } });
    const m = saldoPorDia(d, ctas, dic, hoy);
    assert.equal(m.get("2026-12-04"), 88500);
    assert.equal(m.get("2026-12-05"), 128500);
  });

  test("el último día del mes coincide con el saldo estimado a fin de mes", () => {
    const d = datos({
      previsiones: [gasto("2026-12-10", 8500), ingreso("2026-12-12", 30000)],
      suscripciones: [sub({ dia_cobro: 20 })],
      sueldoDiario: { monto: 40000, domingos: false, diasLibres: ["2026-12-24"], feriados: [], feriadosTrabajados: [] },
    });
    const estimado = proyectarSaldo(d, ctas, dic, hoy).ARS?.saldoEstimado;
    assert.equal(saldoPorDia(d, ctas, dic, hoy).get("2026-12-31"), estimado);
  });

  test("un mes futuro sigue desde lo que pasa en los meses anteriores", () => {
    const d = datos({ previsiones: [gasto("2026-12-10", 8500), gasto("2027-01-05", 1500)] });
    const ene = { year: 2027, month: 0 };
    const m = saldoPorDia(d, ctas, ene, hoy);
    assert.equal(m.get("2027-01-01"), 40000);
    assert.equal(m.get("2027-01-05"), 38500);
    assert.equal(m.get("2027-01-31"), 38500);
  });

  test("un mes pasado no tiene saldo estimado", () => {
    assert.equal(saldoPorDia(datos(), ctas, { year: 2026, month: 10 }, hoy).size, 0);
  });

  test("suma sólo las cuentas en pesos; sin ninguna no hay saldo", () => {
    const mixtas = [cuenta({ saldo: 48500 }), cuenta({ id: 2, moneda: "USD", saldo: 900 })];
    assert.equal(saldoPorDia(datos(), mixtas, dic, hoy).get("2026-12-04"), 48500);
    assert.equal(saldoPorDia(datos(), [cuenta({ moneda: "USD", saldo: 900 })], dic, hoy).size, 0);
  });

  test("el último día de un mes de 28 días tiene valor y el día 29 no existe", () => {
    const feb = { year: 2027, month: 1 };
    const m = saldoPorDia(datos(), ctas, feb, hoy);
    assert.equal(m.get("2027-02-28"), 48500);
    assert.equal(m.has("2027-02-29"), false);
  });
});

describe("saldoRealPorDia (saldo real de los días cerrados)", () => {
  const hoy = new Date(2026, 11, 4, 12); // viernes 4
  const tx = (dia: number, extra: Partial<Transaccion> = {}): Transaccion => ({
    id: dia * 100 + Math.floor(Math.random() * 99),
    cuenta_id: 1,
    tipo: "egreso",
    monto: 1000,
    moneda: "ARS",
    categoria: "Comida",
    descripcion: "x",
    fecha: new Date(2026, 11, dia, 15).toISOString(),
    ...extra,
  });
  const ctas = [cuenta({ saldo: 48500 })];

  test("sin movimientos todos los días cerrados valen lo mismo que hoy; hoy y después no se calculan", () => {
    const m = saldoRealPorDia(ctas, [], dic, hoy);
    assert.deepEqual([...m.keys()], ["2026-12-01", "2026-12-02", "2026-12-03"]);
    assert.deepEqual([...m.values()], [48500, 48500, 48500]);
  });

  test("un gasto registrado le resta al saldo desde su día: antes de ese día había más", () => {
    const m = saldoRealPorDia(ctas, [tx(2, { monto: 5000 })], dic, hoy);
    assert.equal(m.get("2026-12-01"), 53500);
    assert.equal(m.get("2026-12-02"), 48500);
    assert.equal(m.get("2026-12-03"), 48500);
  });

  test("un gasto de hoy no estaba en el saldo de ayer: ayer había más", () => {
    // gasto de hoy: ayer había 1000 más que ahora
    const m = saldoRealPorDia(ctas, [tx(4, { monto: 1000 })], dic, hoy);
    assert.equal(m.get("2026-12-03"), 49500);
  });

  test("un ingreso extra suma desde su día", () => {
    const m = saldoRealPorDia(ctas, [tx(3, { tipo: "ingreso", monto: 20000 })], dic, hoy);
    assert.equal(m.get("2026-12-02"), 28500);
    assert.equal(m.get("2026-12-03"), 48500);
  });

  test("devolución suma y préstamo resta, igual que en el saldo de la cuenta", () => {
    const m = saldoRealPorDia(
      ctas,
      [tx(2, { tipo: "devolucion", monto: 3000 }), tx(3, { tipo: "prestamo", monto: 2000 })],
      dic,
      hoy,
    );
    assert.equal(m.get("2026-12-01"), 48500 - 3000 + 2000);
    assert.equal(m.get("2026-12-02"), 48500 + 2000);
    assert.equal(m.get("2026-12-03"), 48500);
  });

  test("ignora eliminados, otras monedas y cuentas que no son en pesos", () => {
    const usd = cuenta({ id: 2, moneda: "USD", saldo: 100 });
    const m = saldoRealPorDia(
      [...ctas, usd],
      [
        tx(2, { eliminado: true, monto: 9999 }),
        tx(2, { moneda: "USD", monto: 50 }),
        tx(2, { cuenta_id: 2, moneda: "USD", monto: 50 }),
        tx(2, { cuenta_id: 77, monto: 8888 }),
      ],
      dic,
      hoy,
    );
    assert.equal(m.get("2026-12-01"), 48500);
  });

  test("varias cuentas en pesos se suman", () => {
    const m = saldoRealPorDia(
      [cuenta({ id: 1, saldo: 10000 }), cuenta({ id: 2, saldo: 5000 })],
      [tx(2, { cuenta_id: 2, monto: 500 })],
      dic,
      hoy,
    );
    assert.equal(m.get("2026-12-01"), 15500);
    assert.equal(m.get("2026-12-02"), 15000);
  });

  test("un mes pasado se calcula completo y un mes futuro queda vacío", () => {
    const nov = saldoRealPorDia(ctas, [tx(2, { monto: 5000 })], { year: 2026, month: 10 }, hoy);
    assert.equal(nov.size, 30);
    assert.equal(nov.get("2026-11-30"), 53500);
    assert.equal(saldoRealPorDia(ctas, [], { year: 2027, month: 0 }, hoy).size, 0);
  });

  test("sin cuentas en pesos no hay saldo", () => {
    assert.equal(saldoRealPorDia([cuenta({ moneda: "USD" })], [], dic, hoy).size, 0);
  });

  test("una fecha ilegible se ignora en vez de romper", () => {
    const m = saldoRealPorDia(ctas, [tx(2, { fecha: "no-es-fecha", monto: 5000 })], dic, hoy);
    assert.equal(m.get("2026-12-01"), 48500);
  });
});

describe("saldosDelCalendario (real hasta ayer, estimado desde hoy)", () => {
  const hoy = new Date(2026, 11, 4, 12);
  const ctas = [cuenta({ saldo: 48500 })];
  const gastoReal: Transaccion = {
    id: 1,
    cuenta_id: 1,
    tipo: "egreso",
    monto: 5000,
    moneda: "ARS",
    categoria: "Comida",
    descripcion: "x",
    fecha: new Date(2026, 11, 2, 15).toISOString(),
  };

  test("marca como real los días anteriores a hoy y como estimado hoy y los siguientes", () => {
    const m = saldosDelCalendario(
      datos({ previsiones: [prev({ id: 5, fecha: "2026-12-10", monto: 8500 })] }),
      ctas,
      [gastoReal],
      dic,
      hoy,
    );
    assert.deepEqual(m.get("2026-12-01"), { saldo: 53500, real: true });
    assert.deepEqual(m.get("2026-12-03"), { saldo: 48500, real: true });
    assert.deepEqual(m.get("2026-12-04"), { saldo: 48500, real: false });
    assert.deepEqual(m.get("2026-12-10"), { saldo: 40000, real: false });
    assert.equal(m.size, 31);
  });

  test("un mes pasado es todo real y un mes futuro todo estimado", () => {
    const nov = saldosDelCalendario(datos(), ctas, [], { year: 2026, month: 10 }, hoy);
    assert.ok([...nov.values()].every((d) => d.real));
    const ene = saldosDelCalendario(datos(), ctas, [], { year: 2027, month: 0 }, hoy);
    assert.equal(ene.size, 31);
    assert.ok([...ene.values()].every((d) => !d.real));
  });

  test("un gasto registrado hoy baja el saldo estimado de hoy en adelante (ya está en la cuenta)", () => {
    const despues = [cuenta({ saldo: 48500 - 3000 })];
    const m = saldosDelCalendario(datos(), despues, [{ ...gastoReal, monto: 3000, fecha: new Date(2026, 11, 4, 9).toISOString() }], dic, hoy);
    assert.equal(m.get("2026-12-03")?.saldo, 48500); // al cierre de ayer todavía no había gastado
    assert.equal(m.get("2026-12-04")?.saldo, 45500);
    assert.equal(m.get("2026-12-31")?.saldo, 45500);
  });
});

describe("ocurrenciaParaConciliar (qué previsión cumple un movimiento)", () => {
  const p = (extra: Partial<Prevision>): Prevision => prev({ id: 1, fecha: "2026-12-10", monto: 30000, ...extra });
  const mov = { tipo: "gasto" as const, moneda: "ARS" as const, monto: 30000, fecha: "2026-12-10" };

  test("encuentra la previsión de mismo tipo, moneda y monto", () => {
    assert.equal(ocurrenciaParaConciliar([p({ id: 7 })], mov)?.prevision?.id, 7);
  });
  test("exige el mismo monto, tipo y moneda", () => {
    assert.equal(ocurrenciaParaConciliar([p({ monto: 30001 })], mov), undefined);
    assert.equal(ocurrenciaParaConciliar([p({ tipo: "ingreso" })], mov), undefined);
    assert.equal(ocurrenciaParaConciliar([p({ moneda: "USD" })], mov), undefined);
    assert.equal(ocurrenciaParaConciliar([p({ tipo: "ahorro" })], mov), undefined);
  });
  test("ignora las cumplidas y las borradas", () => {
    assert.equal(ocurrenciaParaConciliar([p({ cumplida: true })], mov), undefined);
    assert.equal(ocurrenciaParaConciliar([p({ eliminado: true })], mov), undefined);
  });
  test("una mensual concilia la ocurrencia de ese mes, no la fecha original", () => {
    const o = ocurrenciaParaConciliar([p({ fecha: "2026-03-10", repetir: "mensual" })], mov);
    assert.equal(o?.fecha, "2026-12-10");
    assert.equal(o?.prevision?.id, 1);
  });
  test("una mensual ya cumplida ese mes no se concilia, pero sí la de otro mes cercano", () => {
    const cumplida = p({ fecha: "2026-03-10", repetir: "mensual", cumplidas_meses: ["2026-12"] });
    assert.equal(ocurrenciaParaConciliar([cumplida], mov), undefined);
    assert.equal(ocurrenciaParaConciliar([cumplida], { ...mov, fecha: "2026-12-31" })?.fecha, "2027-01-10");
  });
  test("una anual sólo se concilia en su mes", () => {
    const anual = p({ fecha: "2025-12-10", repetir: "anual" });
    assert.equal(ocurrenciaParaConciliar([anual], mov)?.fecha, "2026-12-10");
    assert.equal(ocurrenciaParaConciliar([anual], { ...mov, fecha: "2026-06-10" }), undefined);
  });
  test("acepta hasta 10 días de diferencia, antes o después, y no más", () => {
    assert.equal(ocurrenciaParaConciliar([p({ fecha: "2026-12-20" })], mov)?.prevision?.id, 1);
    assert.equal(ocurrenciaParaConciliar([p({ fecha: "2026-11-30" })], mov)?.prevision?.id, 1);
    assert.equal(ocurrenciaParaConciliar([p({ fecha: "2026-12-21" })], mov), undefined);
    assert.equal(ocurrenciaParaConciliar([p({ fecha: "2026-11-29" })], mov), undefined);
  });
  test("con varias elige la más cercana en fecha y, si empatan, la de menor id", () => {
    const lejos = p({ id: 1, fecha: "2026-12-18" });
    const cerca = p({ id: 2, fecha: "2026-12-11" });
    assert.equal(ocurrenciaParaConciliar([lejos, cerca], mov)?.prevision?.id, 2);
    assert.equal(ocurrenciaParaConciliar([p({ id: 9 }), p({ id: 4 })], mov)?.prevision?.id, 4);
  });
  test("cruza el cambio de año sin romperse", () => {
    const m = { ...mov, fecha: "2027-01-02" };
    assert.equal(ocurrenciaParaConciliar([p({ fecha: "2026-12-28" })], m)?.prevision?.id, 1);
  });
});

describe("sueldo ya cobrado (no se suma dos veces)", () => {
  const cfg: ConfigSueldoDiario = { monto: 40000, domingos: true, diasLibres: [], feriados: [], feriadosTrabajados: [] };
  const hoy = new Date(2026, 11, 4, 12);
  const sueldo = (dia: number, extra: Partial<Transaccion> = {}): Transaccion => ({
    id: dia,
    cuenta_id: 1,
    tipo: "ingreso",
    monto: 40000,
    moneda: "ARS",
    categoria: "Sueldo",
    descripcion: "Cobro de sueldo",
    fecha: new Date(2026, 11, dia, 18).toISOString(),
    ...extra,
  });

  test("sueldoCobradoPorDia suma sólo ingresos de la categoría Sueldo en pesos, sin eliminados", () => {
    const dias = sueldoCobradoPorDia([
      sueldo(4),
      sueldo(4, { id: 99, monto: 5000 }),
      sueldo(3, { eliminado: true }),
      sueldo(2, { categoria: "Comisión" }),
      sueldo(1, { tipo: "egreso" }),
      sueldo(5, { moneda: "USD" }),
      sueldo(6, { fecha: "no-es-fecha" }),
    ]);
    assert.deepEqual(dias, { "2026-12-04": 45000 });
  });

  test("el sueldo automático de un día ya cobrado cuenta como cumplido; los demás siguen pendientes", () => {
    const o = sueldoDiarioEnMes(cfg, dic, hoy, { "2026-12-04": 40000 });
    assert.equal(o.find((x) => x.fecha === "2026-12-04")?.cumplida, true);
    assert.equal(o.find((x) => x.fecha === "2026-12-05")?.cumplida, false);
  });

  test("el saldo estimado no suma el sueldo de hoy si ya lo cobraste (ya está en la cuenta)", () => {
    const ctas = [cuenta({ saldo: 88500 })];
    const sin = saldoPorDia(datos({ sueldoDiario: cfg }), ctas, dic, hoy);
    const con = saldoPorDia(datos({ sueldoDiario: cfg, sueldoCobradoPorDia: { "2026-12-04": 40000 } }), ctas, dic, hoy);
    assert.equal(sin.get("2026-12-04"), 128500); // 88.500 + el sueldo de hoy otra vez
    assert.equal(con.get("2026-12-04"), 88500);
    assert.equal(con.get("2026-12-05"), 128500);
  });
});

describe("sueldo cobrado a medias y sueldoDeHoy", () => {
  const cfg: ConfigSueldoDiario = { monto: 40000, domingos: true, diasLibres: [], feriados: [], feriadosTrabajados: [] };
  const hoy = new Date(2026, 11, 4, 12); // viernes
  const cobro = (monto: number, extra: Partial<Transaccion> = {}): Transaccion => ({
    id: 1,
    cuenta_id: 1,
    tipo: "ingreso",
    monto,
    moneda: "ARS",
    categoria: "Sueldo",
    descripcion: "Cobro de sueldo",
    fecha: new Date(2026, 11, 4, 10).toISOString(),
    ...extra,
  });

  test("un cobro parcial deja previsto sólo lo que falta de ese día", () => {
    const o = sueldoDiarioEnMes(cfg, dic, hoy, { "2026-12-04": 15000 }).find((x) => x.fecha === "2026-12-04");
    assert.equal(o?.monto, 25000);
    assert.equal(o?.cumplida, false);
  });
  test("cobrar de más también lo da por cumplido y un día sin cobros no cambia", () => {
    const o = sueldoDiarioEnMes(cfg, dic, hoy, { "2026-12-04": 50000 });
    assert.equal(o.find((x) => x.fecha === "2026-12-04")?.cumplida, true);
    assert.equal(o.find((x) => x.fecha === "2026-12-05")?.monto, 40000);
  });
  test("el saldo estimado de hoy suma sólo lo que falta del sueldo", () => {
    const ctas = [cuenta({ saldo: 55000 })];
    const m = saldoPorDia(datos({ sueldoDiario: cfg, sueldoCobradoPorDia: { "2026-12-04": 15000 } }), ctas, dic, hoy);
    assert.equal(m.get("2026-12-04"), 80000);
  });

  test("sueldoDeHoy: previsto, cobrado y falta", () => {
    assert.deepEqual(sueldoDeHoy(datos({ sueldoDiario: cfg }), [], hoy), { previsto: 40000, cobrado: 0, arrastre: 0, saldo: 0, falta: 40000 });
    assert.deepEqual(sueldoDeHoy(datos({ sueldoDiario: cfg }), [cobro(15000)], hoy), {
      previsto: 40000,
      cobrado: 15000,
      arrastre: 0,
      saldo: 0,
      falta: 25000,
    });
  });
  test("sueldoDeHoy: cobrar de más no deja falta negativa, y el de otro día no cuenta", () => {
    const r = sueldoDeHoy(
      datos({ sueldoDiario: cfg }),
      [cobro(50000), cobro(40000, { fecha: new Date(2026, 11, 3, 10).toISOString() })],
      hoy,
    );
    assert.deepEqual(r, { previsto: 40000, cobrado: 50000, arrastre: 0, saldo: 0, falta: 0 });
  });
  test("sueldoDeHoy: un día sin sueldo previsto (domingo apagado, día libre) da 0", () => {
    const sinDomingos = { ...cfg, domingos: false };
    const domingo = new Date(2026, 11, 6, 12);
    assert.equal(sueldoDeHoy(datos({ sueldoDiario: sinDomingos }), [], domingo).previsto, 0);
    assert.equal(sueldoDeHoy(datos({ sueldoDiario: { ...cfg, diasLibres: ["2026-12-04"] } }), [], hoy).previsto, 0);
  });
  test("sueldoDeHoy: sin sueldo configurado da 0, y un sueldo marcado a mano cuenta", () => {
    assert.equal(sueldoDeHoy(datos(), [], hoy).previsto, 0);
    const manual = prev({ id: 3, tipo: "ingreso", titulo: "Sueldo", fecha: "2026-12-04", monto: 30000 });
    assert.equal(sueldoDeHoy(datos({ previsiones: [manual] }), [], hoy).previsto, 30000);
  });
});

describe("arrastre del sueldo diario (dos turnos de 20.000, lo cobrado de más o de menos pasa al día siguiente)", () => {
  const cfg = (extra: Partial<ConfigSueldoDiario> = {}): ConfigSueldoDiario => ({
    monto: 40000,
    montoTurno: 20000,
    domingos: true,
    diasLibres: [],
    feriados: [],
    feriadosTrabajados: [],
    arrastreDesde: "2026-12-10",
    ...extra,
  });
  const hoy = (d: number) => new Date(2026, 11, d, 12);
  const deHoy = (c: ConfigSueldoDiario, d: number, cobrados: Record<string, number> = {}) =>
    sueldoDiarioEnMes(c, dic, hoy(d), cobrados).find((o) => o.fecha === `2026-12-${String(d).padStart(2, "0")}`)!;

  test("arrastreSueldo: sin diferencias vale 0; apagado o sin empezar también", () => {
    assert.equal(arrastreSueldo(cfg(), hoy(10), {}), 0); // el arrastre empieza hoy: nada que arrastrar
    assert.equal(arrastreSueldo(cfg({ arrastreDesde: undefined }), hoy(12), {}), 0);
    assert.equal(arrastreSueldo(cfg(), hoy(12), { "2026-12-10": 40000, "2026-12-11": 40000 }), 0);
  });

  test("cobrar de más hoy: mañana se descuenta (retiró 60.000 → mañana corresponden 20.000)", () => {
    const cobrados = { "2026-12-10": 60000 };
    assert.equal(arrastreSueldo(cfg(), hoy(11), cobrados), -20000);
    assert.equal(deHoy(cfg(), 11, cobrados).monto, 20000);
    // y hoy mismo ya está cumplido, no queda nada por cobrar
    assert.equal(deHoy(cfg(), 10, cobrados).cumplida, true);
  });

  test("retiro de más que pasa de un día: se sigue descontando los días siguientes", () => {
    const cobrados = { "2026-12-10": 100000 }; // +60.000 de más
    assert.equal(arrastreSueldo(cfg(), hoy(11), cobrados), -60000);
    // Visto desde el 11: lo de los días siguientes se proyecta con el descuento que queda.
    const o = (d: number) => sueldoDiarioEnMes(cfg(), dic, hoy(11), cobrados).find((x) => x.fecha === `2026-12-${d}`)!;
    assert.equal(o(11).cumplida, true); // 40.000 − 60.000: nada que cobrar
    assert.equal(o(12).monto, 20000); // quedaban −20.000
    assert.equal(o(13).monto, 40000); // ya saldado
  });

  test("cobrar de menos hoy: lo que falta se suma a mañana (cobró 30.000 → mañana 50.000)", () => {
    const cobrados = { "2026-12-10": 30000 };
    assert.equal(arrastreSueldo(cfg(), hoy(11), cobrados), 10000);
    assert.equal(deHoy(cfg(), 11, cobrados).monto, 50000);
    const manana = sueldoDiarioEnMes(cfg(), dic, hoy(11), cobrados).find((x) => x.fecha === "2026-12-12")!;
    assert.equal(manana.monto, 40000); // se supone que lo adeudado se cobra hoy mismo
  });

  test("lo que se debe se acumula varios días si no se cobra", () => {
    // Nada cobrado el 10 y el 11: el 12 corresponden 3 días.
    assert.equal(arrastreSueldo(cfg(), hoy(12), {}), 80000);
    assert.equal(deHoy(cfg(), 12, {}).monto, 120000);
  });

  test("hoy se descuenta lo ya cobrado hoy del día más el arrastre", () => {
    const cobrados = { "2026-12-10": 30000, "2026-12-11": 20000 };
    assert.equal(deHoy(cfg(), 11, cobrados).monto, 30000); // 40.000 + 10.000 − 20.000
  });

  test("un domingo apagado no muestra sueldo: lo que te deben pasa al lunes", () => {
    const c = cfg({ domingos: false, arrastreDesde: "2026-12-09" });
    const o = sueldoDiarioEnMes(c, dic, hoy(13), { "2026-12-12": 30000 }); // 13 = domingo
    assert.equal(o.find((x) => x.fecha === "2026-12-13"), undefined);
    // 9, 10, 11 y 12 corresponden (160.000), se cobró 30.000; el lunes suma además su día.
    assert.equal(o.find((x) => x.fecha === "2026-12-14")?.monto, 170000);
    assert.equal(o.find((x) => x.fecha === "2026-12-15")?.monto, 40000);
  });

  test("tampoco en un día libre ni en un día marcado sin turno", () => {
    const libre = cfg({ diasLibres: ["2026-12-11"], arrastreDesde: "2026-12-10" });
    const o = sueldoDiarioEnMes(libre, dic, hoy(11), {});
    assert.equal(o.find((x) => x.fecha === "2026-12-11"), undefined);
    assert.equal(o.find((x) => x.fecha === "2026-12-12")?.monto, 80000);

    const sinTurno = cfg({ diasMarcados: { "2026-12-11": 0 }, arrastreDesde: "2026-12-10" });
    const p = sueldoDiarioEnMes(sinTurno, dic, hoy(11), {});
    assert.equal(p.find((x) => x.fecha === "2026-12-11"), undefined);
    assert.equal(p.find((x) => x.fecha === "2026-12-12")?.monto, 80000);
  });

  test("lo cobrado un domingo se descuenta de la deuda que pasa al lunes", () => {
    const c = cfg({ domingos: false, arrastreDesde: "2026-12-12" });
    const o = sueldoDiarioEnMes(c, dic, hoy(13), { "2026-12-13": 10000 });
    assert.equal(o.find((x) => x.fecha === "2026-12-14")?.monto, 70000); // 40.000 del sábado − 10.000 + lunes
  });

  test("en un día sin trabajo el saldo a favor se ve pero no hay nada para cobrar", () => {
    const c = cfg({ domingos: false, arrastreDesde: "2026-12-12" });
    const domingo = sueldoDeHoy(datos({ sueldoDiario: c }), [], hoy(13));
    assert.deepEqual([domingo.previsto, domingo.falta, domingo.saldo], [0, 0, 40000]);
    const lunes = sueldoDeHoy(datos({ sueldoDiario: c }), [], hoy(14));
    assert.deepEqual([lunes.previsto, lunes.falta], [40000, 80000]);
  });

  test("sin arrastre el sueldo diario se comporta como antes", () => {
    const sin = cfg({ arrastreDesde: undefined });
    assert.equal(deHoy(sin, 11, { "2026-12-10": 60000 }).monto, 40000);
  });

  test("sueldoDeHoy trae día, arrastre y lo que falta", () => {
    const c = cfg();
    const tx = (dia: number, monto: number) =>
      ({ cuenta_id: 2, tipo: "ingreso", monto, moneda: "ARS", categoria: "Sueldo", descripcion: "s", fecha: new Date(2026, 11, dia, 10).toISOString() }) as Transaccion;
    const r = sueldoDeHoy(datos({ sueldoDiario: c }), [tx(10, 60000), tx(11, 10000)], hoy(11));
    assert.deepEqual(
      { previsto: r.previsto, cobrado: r.cobrado, arrastre: r.arrastre, falta: r.falta, montoTurno: r.montoTurno },
      { previsto: 40000, cobrado: 10000, arrastre: -20000, falta: 10000, montoTurno: 20000 },
    );
  });
});

describe("sueldo diario sincronizado con la Cuenta sueldo (días marcados) y saldo a favor / en contra", () => {
  const cfg = (extra: Partial<ConfigSueldoDiario> = {}): ConfigSueldoDiario => ({
    monto: 40000,
    montoTurno: 20000,
    domingos: true,
    diasLibres: [],
    feriados: [],
    feriadosTrabajados: [],
    arrastreDesde: "2026-12-10",
    ...extra,
  });
  const hoy = (d: number) => new Date(2026, 11, d, 12);
  const del = (c: ConfigSueldoDiario, h: number, f: string, cobrados: Record<string, number> = {}) =>
    sueldoDiarioEnMes(c, dic, hoy(h), cobrados).find((o) => o.fecha === f);

  test("un medio turno marcado hoy corresponde la mitad", () => {
    const c = cfg({ diasMarcados: { "2026-12-10": 20000 } });
    assert.equal(del(c, 10, "2026-12-10")!.monto, 20000);
  });

  test("medio turno marcado en un día futuro: el calendario prevé sólo 20.000", () => {
    const c = cfg({ diasMarcados: { "2026-12-15": 20000 } });
    assert.equal(del(c, 10, "2026-12-15")!.monto, 20000);
    assert.equal(del(c, 10, "2026-12-16")!.monto, 40000);
  });

  test("lo marcado manda sobre libre, domingo apagado y feriado", () => {
    const c = cfg({ domingos: false, diasLibres: ["2026-12-14"], feriados: ["2026-12-08"], diasMarcados: { "2026-12-13": 40000, "2026-12-14": 20000 } });
    assert.equal(del(c, 10, "2026-12-13")!.monto, 40000); // domingo marcado completo
    assert.equal(del(c, 10, "2026-12-14")!.monto, 20000); // día libre marcado medio
  });

  test("sin arrastre también respeta el medio turno marcado", () => {
    const c = cfg({ arrastreDesde: undefined, diasMarcados: { "2026-12-15": 20000 } });
    assert.equal(del(c, 10, "2026-12-15")!.monto, 20000);
  });

  test("lo devengado de días pasados usa el medio turno: trabajó 20.000 el 10 y cobró 40.000 → en contra 20.000", () => {
    const c = cfg({ diasMarcados: { "2026-12-10": 20000 } });
    assert.equal(arrastreSueldo(c, hoy(11), { "2026-12-10": 40000 }), -20000);
    assert.equal(del(c, 11, "2026-12-11", { "2026-12-10": 40000 })!.monto, 20000);
  });

  test("saldoSueldo cuenta hoy: a favor (+) si te deben, en contra (−) si cobraste de más", () => {
    const c = cfg();
    assert.equal(saldoSueldo(c, hoy(10), {}), 40000); // trabajaste hoy y no cobraste nada: te deben
    assert.equal(saldoSueldo(c, hoy(10), { "2026-12-10": 40000 }), 0);
    assert.equal(saldoSueldo(c, hoy(10), { "2026-12-10": 60000 }), -20000);
    assert.equal(saldoSueldo(c, hoy(11), { "2026-12-10": 30000, "2026-12-11": 40000 }), 10000);
    assert.equal(saldoSueldo({ ...c, arrastreDesde: undefined }, hoy(10), {}), 0);
  });
});

describe("el saldo fijado el mismo día que arranca el arrastre", () => {
  const hoyD = new Date(2026, 11, 10, 15);
  const cfg = {
    monto: 40000,
    domingos: true,
    diasLibres: [],
    feriados: [],
    feriadosTrabajados: [],
    montoTurno: 20000,
    arrastreDesde: "2026-12-10",
    ajuste: -31450, // saldo 8.550 contando hoy: 8.550 − 40.000 de hoy
  };

  test("hoy sólo queda por cobrar el saldo fijado y el estimado de hoy suma 8.550", () => {
    assert.equal(saldoSueldo(cfg, hoyD, {}), 8550);
    const hoyOc = sueldoDiarioEnMes(cfg, { year: 2026, month: 11 }, hoyD, {}).find((o) => o.fecha === "2026-12-10");
    assert.equal(hoyOc?.monto, 8550);
    assert.equal(hoyOc?.cumplida, false);
  });

  test("al día siguiente vuelve a corresponder el día completo", () => {
    const m = sueldoDiarioEnMes(cfg, { year: 2026, month: 11 }, hoyD, {}).find((o) => o.fecha === "2026-12-11");
    assert.equal(m?.monto, 40000);
  });
});
