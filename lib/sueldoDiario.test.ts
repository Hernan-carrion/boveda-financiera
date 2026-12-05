import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { bovedaDB } from "./db";
import { marcarDiaTrabajado } from "./actions";
import { saldoSueldo } from "./previsiones";
import { setTarifaTurnoCompleto } from "./config";
import {
  alternarDiaSinSueldo,
  fijarSaldoSueldo,
  getSueldoDiarioConfig,
  inicioCobrosSueldo,
  setArrastreSueldo,
  setSueldoDomingos,
} from "./sueldoDiario";
import { vaciarLocalStorage } from "./test-support/entorno";

beforeEach(async () => {
  vaciarLocalStorage();
  await bovedaDB.delete();
  await bovedaDB.open();
});

const hoy = new Date(2026, 11, 4, 12);

describe("getSueldoDiarioConfig", () => {
  test("sin configurar: tarifa de turno completo, domingos incluidos, ningún día libre ni feriado trabajado", async () => {
    const c = await getSueldoDiarioConfig();
    assert.deepEqual(
      [c.monto, c.domingos, c.diasLibres, c.feriadosTrabajados],
      [40000, true, [], []],
    );
  });

  test("trae los feriados cargados", async () => {
    const c = await getSueldoDiarioConfig();
    assert.ok(c.feriados.includes("2026-12-08"));
    assert.ok(c.feriados.includes("2027-06-21"));
  });

  test("sigue la tarifa de turno completo de la cuenta sueldo", async () => {
    await setTarifaTurnoCompleto(55000);
    assert.equal((await getSueldoDiarioConfig()).monto, 55000);
  });

  test("un valor guardado corrupto cae en los defaults sin romper", async () => {
    await bovedaDB.configuracion.bulkAdd([
      { clave: "sueldo_diario_dias_libres", valor: "{no es json", last_updated: "x" },
      { clave: "sueldo_diario_domingos", valor: "quizás", last_updated: "x" },
    ]);
    const c = await getSueldoDiarioConfig();
    assert.deepEqual([c.domingos, c.diasLibres], [true, []]);
  });

  test("ignora entradas que no son fechas yyyy-MM-dd", async () => {
    await bovedaDB.configuracion.add({
      clave: "sueldo_diario_dias_libres",
      valor: JSON.stringify(["2026-12-28", 7, "mañana", "2026-13-40", null]),
      last_updated: "x",
    });
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2026-12-28"]);
  });
});

describe("setSueldoDomingos", () => {
  test("apagar y volver a prender los domingos", async () => {
    await setSueldoDomingos(false);
    assert.equal((await getSueldoDiarioConfig()).domingos, false);
    await setSueldoDomingos(true);
    assert.equal((await getSueldoDiarioConfig()).domingos, true);
  });

  test("guardar dos veces reutiliza la misma fila", async () => {
    await setSueldoDomingos(false);
    await setSueldoDomingos(false);
    assert.equal(await bovedaDB.configuracion.where("clave").equals("sueldo_diario_domingos").count(), 1);
  });
});

describe("alternarDiaSinSueldo", () => {
  test("marca un día como sin sueldo y al repetir lo vuelve a activar", async () => {
    assert.equal(await alternarDiaSinSueldo("2026-12-28", hoy), "sin_sueldo");
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2026-12-28"]);
    assert.equal(await alternarDiaSinSueldo("2026-12-28", hoy), "con_sueldo");
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, []);
  });

  test("guarda varios días en orden y sin repetidos", async () => {
    await alternarDiaSinSueldo("2026-12-28", hoy);
    await alternarDiaSinSueldo("2026-12-09", hoy);
    await alternarDiaSinSueldo("2027-01-04", hoy);
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2026-12-09", "2026-12-28", "2027-01-04"]);
  });

  test("permite apagar un día anterior a hoy dentro del mes actual", async () => {
    assert.equal(await alternarDiaSinSueldo("2026-12-02", hoy), "sin_sueldo");
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2026-12-02"]);
  });

  test("al guardar descarta los días de meses que ya pasaron para que la lista no crezca", async () => {
    await alternarDiaSinSueldo("2026-12-05", hoy);
    await alternarDiaSinSueldo("2027-01-10", new Date(2027, 0, 20, 12)); // diciembre ya quedó atrás
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2027-01-10"]);
  });

  test("rechaza fechas inválidas y días de un mes que ya pasó, sin tocar nada", async () => {
    await assert.rejects(alternarDiaSinSueldo("hola", hoy), /fecha/i);
    await assert.rejects(alternarDiaSinSueldo("2026-11-30", hoy), /mes que ya pasó/);
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, []);
  });

  test("dos toques simultáneos sobre días distintos no pisan al otro", async () => {
    await Promise.all([alternarDiaSinSueldo("2026-12-24", hoy), alternarDiaSinSueldo("2026-12-28", hoy)]);
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2026-12-24", "2026-12-28"]);
  });

  test("renueva last_updated para que sincronice", async () => {
    await alternarDiaSinSueldo("2026-12-28", hoy);
    const fila = await bovedaDB.configuracion.where("clave").equals("sueldo_diario_dias_libres").first();
    assert.ok(fila?.last_updated);
  });
});

describe("alternarDiaSinSueldo en un feriado", () => {
  test("por defecto un feriado no suma: prender lo marca como trabajado, y apagar lo desmarca", async () => {
    assert.equal(await alternarDiaSinSueldo("2026-12-08", hoy), "con_sueldo");
    let c = await getSueldoDiarioConfig();
    assert.deepEqual([c.feriadosTrabajados, c.diasLibres], [["2026-12-08"], []]);
    assert.equal(await alternarDiaSinSueldo("2026-12-08", hoy), "sin_sueldo");
    c = await getSueldoDiarioConfig();
    assert.deepEqual([c.feriadosTrabajados, c.diasLibres], [[], []]);
  });

  test("un día común sigue usando la lista de días libres", async () => {
    await alternarDiaSinSueldo("2026-12-28", hoy);
    const c = await getSueldoDiarioConfig();
    assert.deepEqual([c.diasLibres, c.feriadosTrabajados], [["2026-12-28"], []]);
  });

  test("los feriados trabajados de meses que ya pasaron se descartan al guardar", async () => {
    await alternarDiaSinSueldo("2026-12-08", hoy);
    await alternarDiaSinSueldo("2027-01-01", new Date(2027, 0, 20, 12));
    assert.deepEqual((await getSueldoDiarioConfig()).feriadosTrabajados, ["2027-01-01"]);
  });

  test("renueva last_updated para que sincronice", async () => {
    await alternarDiaSinSueldo("2026-12-08", hoy);
    const fila = await bovedaDB.configuracion.where("clave").equals("sueldo_diario_feriados_trabajados").first();
    assert.ok(fila?.last_updated);
  });
});

describe("arrastre del sueldo (configuración)", () => {
  test("viene apagado y trae el valor de un turno (la mitad de la tarifa por defecto)", async () => {
    const c = await getSueldoDiarioConfig();
    assert.equal(c.arrastreDesde, undefined);
    assert.equal(c.montoTurno, 20000);
  });

  test("al prenderlo guarda desde cuándo y al apagarlo lo borra", async () => {
    await setArrastreSueldo(true, "2026-12-10");
    assert.equal((await getSueldoDiarioConfig()).arrastreDesde, "2026-12-10");
    await setArrastreSueldo(false);
    assert.equal((await getSueldoDiarioConfig()).arrastreDesde, undefined);
  });

  test("una fecha inválida no se guarda", async () => {
    await assert.rejects(setArrastreSueldo(true, "2026-13-40"), /fecha no es válida/);
    assert.equal((await getSueldoDiarioConfig()).arrastreDesde, undefined);
  });

  test("inicioCobrosSueldo: hoy sin arrastre, y el inicio del arrastre si es anterior", async () => {
    const base = await getSueldoDiarioConfig();
    const hoyDia = new Date(2026, 11, 11, 15);
    assert.equal(inicioCobrosSueldo(base, hoyDia), new Date(2026, 11, 11).toISOString());
    assert.equal(
      inicioCobrosSueldo({ ...base, arrastreDesde: "2026-12-05" }, hoyDia),
      new Date(2026, 11, 5).toISOString(),
    );
    assert.equal(
      inicioCobrosSueldo({ ...base, arrastreDesde: "2026-12-20" }, hoyDia),
      new Date(2026, 11, 11).toISOString(),
    );
  });
});

describe("días marcados en la Cuenta sueldo llegan a la config del calendario", () => {
  test("medio y completo entran con su monto; sin marcar y lo desmarcado no", async () => {
    await marcarDiaTrabajado("2026-12-10", "medio");
    await marcarDiaTrabajado("2026-12-11", "completo");
    await marcarDiaTrabajado("2026-12-12", "completo");
    await marcarDiaTrabajado("2026-12-12", "ninguno");
    const c = await getSueldoDiarioConfig();
    assert.deepEqual(c.diasMarcados, { "2026-12-10": 20000, "2026-12-11": 40000 });
  });

  test("el monto queda congelado aunque después cambie la tarifa", async () => {
    await marcarDiaTrabajado("2026-12-10", "completo");
    await setTarifaTurnoCompleto(99000);
    assert.equal((await getSueldoDiarioConfig()).diasMarcados?.["2026-12-10"], 40000);
  });
});

describe("fijarSaldoSueldo", () => {
  const hoyDia = new Date(2026, 11, 10, 15);

  test("fijar 8550 a favor contando hoy: el saldo queda en 8550 y prende el arrastre", async () => {
    await fijarSaldoSueldo(8550, hoyDia);
    const cfg = await getSueldoDiarioConfig();
    assert.equal(cfg.arrastreDesde, "2026-12-10");
    assert.equal(saldoSueldo(cfg, hoyDia, {}), 8550);
  });

  test("fijar un saldo en contra queda negativo", async () => {
    await fijarSaldoSueldo(-3000, hoyDia);
    assert.equal(saldoSueldo(await getSueldoDiarioConfig(), hoyDia, {}), -3000);
  });

  test("fijar dos veces no acumula: manda el último valor", async () => {
    await fijarSaldoSueldo(8550, hoyDia);
    await fijarSaldoSueldo(1000, hoyDia);
    assert.equal(saldoSueldo(await getSueldoDiarioConfig(), hoyDia, {}), 1000);
  });

  test("apagar el arrastre borra el ajuste", async () => {
    await fijarSaldoSueldo(8550, hoyDia);
    await setArrastreSueldo(false);
    assert.equal((await getSueldoDiarioConfig()).ajuste ?? 0, 0);
  });
});
