import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { MP, ponerSaldo, reiniciarBase, saldo } from "./test-support/baseLimpia";
import { bovedaDB, type Transaccion } from "./db";
import {
  categoriaDeImportado,
  detectarColumnas,
  importarMovimientos,
  leerExtracto,
  marcarDuplicados,
  parsearCSV,
  parsearFecha,
  parsearMonto,
} from "./importarExtracto";

beforeEach(reiniciarBase);

describe("parsearCSV", () => {
  test("detecta ; , y tab, entiende comillas y comillas dobles", () => {
    assert.deepEqual(parsearCSV("a;b;c\n1;2;3"), [["a", "b", "c"], ["1", "2", "3"]]);
    assert.deepEqual(parsearCSV('a,b\n"x, y",2'), [["a", "b"], ["x, y", "2"]]);
    assert.deepEqual(parsearCSV('a\tb\n"di ""hola"""\t2'), [["a", "b"], ['di "hola"', "2"]]);
  });
  test("ignora el BOM, los CRLF y las líneas vacías", () => {
    assert.deepEqual(parsearCSV("﻿a;b\r\n1;2\r\n\r\n3;4\r\n"), [["a", "b"], ["1", "2"], ["3", "4"]]);
  });
  test("una celda con salto de línea entre comillas no parte la fila", () => {
    assert.deepEqual(parsearCSV('a;b\n"uno\ndos";2'), [["a", "b"], ["uno\ndos", "2"]]);
  });
});

describe("parsearMonto", () => {
  test("formatos argentinos y anglosajones", () => {
    assert.equal(parsearMonto("$ 1.234,56"), 1234.56);
    assert.equal(parsearMonto("1,234.56"), 1234.56);
    assert.equal(parsearMonto("1234,5"), 1234.5);
    assert.equal(parsearMonto("1.234"), 1234);
    assert.equal(parsearMonto("1.234.567"), 1234567);
    assert.equal(parsearMonto("12.5"), 12.5);
  });
  test("negativos con signo, con paréntesis y con el signo antes del $", () => {
    assert.equal(parsearMonto("-1.500,00"), -1500);
    assert.equal(parsearMonto("(1.500,00)"), -1500);
    assert.equal(parsearMonto("-$ 300"), -300);
  });
  test("lo que no es un monto da null", () => {
    for (const x of ["", "  ", "abc", "-"]) assert.equal(parsearMonto(x), null);
  });
});

describe("parsearFecha", () => {
  const dia = (iso: string | null) => {
    const d = new Date(iso as string);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  };
  test("dd/mm/yyyy, dd-mm-yyyy y yyyy-mm-dd, con o sin hora, sin correr el día", () => {
    assert.deepEqual(dia(parsearFecha("04/12/2026")), [2026, 12, 4]);
    assert.deepEqual(dia(parsearFecha("4-12-2026 18:30")), [2026, 12, 4]);
    assert.deepEqual(dia(parsearFecha("2026-12-04T23:59:00")), [2026, 12, 4]);
  });
  test("fechas imposibles o ilegibles dan null", () => {
    for (const x of ["31/02/2026", "13/13/2026", "hoy", ""]) assert.equal(parsearFecha(x), null);
  });
});

describe("detectarColumnas", () => {
  test("reconoce cabeceras en español y de Mercado Pago", () => {
    assert.deepEqual(detectarColumnas(["Fecha", "Descripción", "Importe"]), {
      fecha: 0, descripcion: 1, monto: 2, debito: -1, credito: -1,
    });
    const mp = detectarColumnas(["RELEASE_DATE", "TRANSACTION_TYPE", "REFERENCE_ID", "TRANSACTION_NET_AMOUNT"]);
    assert.deepEqual([mp?.fecha, mp?.descripcion, mp?.monto], [0, 1, 3]);
  });
  test("débito y crédito por separado", () => {
    const c = detectarColumnas(["Fecha", "Concepto", "Débito", "Crédito"]);
    assert.deepEqual([c?.monto, c?.debito, c?.credito], [-1, 2, 3]);
  });
  test("sin fecha o sin importe da null", () => {
    assert.equal(detectarColumnas(["Descripción", "Importe"]), null);
    assert.equal(detectarColumnas(["Fecha", "Descripción"]), null);
  });
});

const csv = `Fecha;Descripción;Importe
03/12/2026;Super Coto;-12.500,00
03/12/2026;Cobro comisión;30.000,00
fecha rota;algo;100
04/12/2026;Cine;-4.000,00
04/12/2026;Sin importe;`;

describe("leerExtracto", () => {
  test("lee las filas válidas con su signo y cuenta las descartadas", () => {
    const r = leerExtracto(csv);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.deepEqual(r.lectura.filas.map((f) => [f.descripcion, f.monto]), [
      ["Super Coto", -12500],
      ["Cobro comisión", 30000],
      ["Cine", -4000],
    ]);
    assert.deepEqual(r.lectura.descartadas, [4, 6]);
  });
  test("débito y crédito separados dan el signo correcto", () => {
    const r = leerExtracto("Fecha,Concepto,Débito,Crédito\n05/12/2026,Alquiler,30000,\n05/12/2026,Venta,,8000");
    assert.ok(r.ok);
    if (r.ok) assert.deepEqual(r.lectura.filas.map((f) => f.monto), [-30000, 8000]);
  });
  test("un archivo vacío o sin columnas conocidas da un error claro", () => {
    assert.deepEqual(leerExtracto("Fecha;Importe"), { ok: false, error: "El archivo no tiene movimientos." });
    const sin = leerExtracto("x;y\n1;2");
    assert.ok(!sin.ok && /fecha e importe/.test(sin.error));
  });
});

describe("marcarDuplicados", () => {
  const tx = (extra: Partial<Transaccion>): Transaccion => ({
    cuenta_id: MP,
    tipo: "egreso",
    monto: 12500,
    moneda: "ARS",
    categoria: "Comida",
    descripcion: "x",
    fecha: new Date(2026, 11, 3, 20).toISOString(),
    ...extra,
  });
  test("mismo día, importe y sentido es duplicado aunque cambie la hora o la descripción", () => {
    const r = leerExtracto(csv, [tx({})]);
    assert.ok(r.ok);
    if (r.ok) assert.deepEqual(r.lectura.filas.map((f) => f.duplicado), [true, false, false]);
  });
  test("un egreso cargado no tapa un ingreso del mismo monto, ni un movimiento eliminado", () => {
    const f = [{ linea: 2, fecha: new Date(2026, 11, 3, 12).toISOString(), descripcion: "x", monto: 12500, duplicado: false }];
    assert.equal(marcarDuplicados(f, [tx({})])[0].duplicado, false);
    assert.equal(marcarDuplicados(f, [tx({ tipo: "ingreso", eliminado: true })])[0].duplicado, false);
    assert.equal(marcarDuplicados(f, [tx({ tipo: "ingreso" })])[0].duplicado, true);
  });
  test("con dos iguales en el archivo y uno cargado, sólo uno es duplicado", () => {
    const f = ["a", "b"].map((d, i) => ({ linea: i + 2, fecha: new Date(2026, 11, 3, 12).toISOString(), descripcion: d, monto: -12500, duplicado: false }));
    assert.deepEqual(marcarDuplicados(f, [tx({})]).map((x) => x.duplicado), [true, false]);
  });
});

describe("importarMovimientos", () => {
  const filas = [
    { linea: 2, fecha: new Date(2026, 11, 3, 12).toISOString(), descripcion: "Super Coto", monto: -12500, duplicado: false },
    { linea: 3, fecha: new Date(2026, 11, 3, 12).toISOString(), descripcion: "Cobro", monto: 30000, duplicado: false },
  ];
  test("crea los movimientos con su fecha y categoría y, por defecto, no toca el saldo", async () => {
    await ponerSaldo(MP, 1000);
    const cuenta = (await bovedaDB.cuentas.get(MP))!;
    assert.equal(await importarMovimientos(cuenta, filas), 2);
    assert.equal(await saldo(MP), 1000);
    const t = await bovedaDB.transacciones.toArray();
    assert.deepEqual(t.map((x) => [x.tipo, x.monto, x.categoria, x.cuenta_id]), [
      ["egreso", 12500, "Comida", MP],
      ["ingreso", 30000, "Ingresos", MP],
    ]);
    assert.equal(t[0].fecha, filas[0].fecha);
  });
  test("con ajustarSaldo suma el neto al saldo de la cuenta", async () => {
    await ponerSaldo(MP, 1000);
    await importarMovimientos((await bovedaDB.cuentas.get(MP))!, filas, { ajustarSaldo: true });
    assert.equal(await saldo(MP), 1000 - 12500 + 30000);
  });
  test("una cuenta sin id se rechaza", async () => {
    await assert.rejects(() => importarMovimientos({ nombre: "x", tipo: "digital", moneda: "ARS", saldo: 0 }, filas), /cuenta/);
  });
  test("categoriaDeImportado: ingresos, gastos conocidos y desconocidos", () => {
    assert.equal(categoriaDeImportado("lo que sea", 100), "Ingresos");
    assert.equal(categoriaDeImportado("Super Coto", -1), "Comida");
    assert.equal(categoriaDeImportado("xyz123", -1), "Sin categoría");
  });
});
