import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { EFECTIVO, MP, ponerSaldo, reiniciarBase, saldo } from "./test-support/baseLimpia";
import { bovedaDB, type Suscripcion } from "./db";
import { setTarifaMedioTurno, setTarifaTurnoCompleto } from "./config";
import {
  actualizarSuscripcion,
  avisarSuscripcionesProximas,
  borrarSuscripcion,
  cobrarIngresoExtra,
  cobrarSueldo,
  marcarDiaTrabajado,
  procesarSuscripcionesVencidas,
} from "./actions";

beforeEach(reiniciarBase);

const nuevaSub = async (extra: Partial<Suscripcion> = {}): Promise<number> =>
  Number(
    await bovedaDB.suscripciones.add({
      descripcion: "Netflix",
      monto: 5000,
      moneda: "ARS",
      categoria: "Suscripciones",
      cuenta_id: MP,
      dia_cobro: 5,
      activa: true,
      ...extra,
    }),
  );

const dic = (dia: number) => new Date(2026, 11, dia, 12);

describe("procesarSuscripcionesVencidas", () => {
  test("pasado el día de cobro genera el egreso, descuenta el saldo y marca el período", async () => {
    await ponerSaldo(MP, 20000);
    const id = await nuevaSub();
    const cobradas = await procesarSuscripcionesVencidas(dic(10));

    assert.deepEqual(cobradas, ["Netflix"]);
    assert.equal(await saldo(MP), 15000);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.deepEqual(
      [t.tipo, t.monto, t.categoria, t.descripcion, t.cuenta_id],
      ["egreso", 5000, "Suscripciones", "Suscripción: Netflix", MP],
    );
    assert.equal((await bovedaDB.suscripciones.get(id))?.ultimo_cobro_periodo, "2026-12");
  });

  test("el mismo día de cobro ya cobra; el día anterior todavía no", async () => {
    await nuevaSub({ dia_cobro: 5 });
    assert.deepEqual(await procesarSuscripcionesVencidas(dic(4)), []);
    assert.equal(await bovedaDB.transacciones.count(), 0);
    assert.deepEqual(await procesarSuscripcionesVencidas(dic(5)), ["Netflix"]);
  });

  test("no cobra dos veces el mismo período", async () => {
    await nuevaSub();
    await procesarSuscripcionesVencidas(dic(10));
    assert.deepEqual(await procesarSuscripcionesVencidas(dic(20)), []);
    assert.equal(await bovedaDB.transacciones.count(), 1);
    assert.equal(await saldo(MP), -5000);
  });

  test("al mes siguiente vuelve a cobrar", async () => {
    await nuevaSub();
    await procesarSuscripcionesVencidas(dic(10));
    assert.deepEqual(await procesarSuscripcionesVencidas(new Date(2027, 0, 10, 12)), ["Netflix"]);
    assert.equal(await saldo(MP), -10000);
  });

  test("llamadas superpuestas (dos pestañas) no duplican el cobro", async () => {
    await nuevaSub();
    await Promise.all([procesarSuscripcionesVencidas(dic(10)), procesarSuscripcionesVencidas(dic(10))]);
    assert.equal(await bovedaDB.transacciones.count(), 1);
    assert.equal(await saldo(MP), -5000);
  });

  test("ignora las pausadas y las eliminadas", async () => {
    await nuevaSub({ descripcion: "Pausada", activa: false });
    await nuevaSub({ descripcion: "Borrada", eliminado: true });
    assert.deepEqual(await procesarSuscripcionesVencidas(dic(10)), []);
    assert.equal(await saldo(MP), 0);
  });

  test("usa 'Suscripciones' si la suscripción no tiene categoría", async () => {
    await nuevaSub({ categoria: "" });
    await procesarSuscripcionesVencidas(dic(10));
    const [t] = await bovedaDB.transacciones.toArray();
    assert.equal(t.categoria, "Suscripciones");
  });

  // El formulario deja elegir hasta el día 31; en un mes más corto el cobro cae el
  // último día del mes, igual que en el calendario (previsiones.ts).
  describe("día de cobro mayor al largo del mes", () => {
    test("una suscripción del día 31 se cobra el 30 en un mes de 30 días", async () => {
      await nuevaSub({ dia_cobro: 31 });
      assert.deepEqual(await procesarSuscripcionesVencidas(new Date(2026, 3, 29, 12)), []);
      assert.deepEqual(await procesarSuscripcionesVencidas(new Date(2026, 3, 30, 12)), ["Netflix"]);
    });

    test("en febrero común una del 29, 30 o 31 se cobra el 28", async () => {
      await nuevaSub({ descripcion: "A", dia_cobro: 29 });
      await nuevaSub({ descripcion: "B", dia_cobro: 30 });
      await nuevaSub({ descripcion: "C", dia_cobro: 31 });
      assert.deepEqual(await procesarSuscripcionesVencidas(new Date(2027, 1, 27, 12)), []);
      assert.deepEqual(await procesarSuscripcionesVencidas(new Date(2027, 1, 28, 12)), ["A", "B", "C"]);
    });

    test("en febrero bisiesto una del 30 se cobra el 29, no el 28", async () => {
      await nuevaSub({ dia_cobro: 30 });
      assert.deepEqual(await procesarSuscripcionesVencidas(new Date(2028, 1, 28, 12)), []);
      assert.deepEqual(await procesarSuscripcionesVencidas(new Date(2028, 1, 29, 12)), ["Netflix"]);
    });

    test("en un mes de 31 días la del 31 sigue cobrando el 31", async () => {
      await nuevaSub({ dia_cobro: 31 });
      assert.deepEqual(await procesarSuscripcionesVencidas(dic(30)), []);
      assert.deepEqual(await procesarSuscripcionesVencidas(dic(31)), ["Netflix"]);
    });

    test("no la cobra dos veces si se vuelve a abrir la app ese mismo mes", async () => {
      await nuevaSub({ dia_cobro: 31 });
      await procesarSuscripcionesVencidas(new Date(2026, 3, 30, 12));
      assert.deepEqual(await procesarSuscripcionesVencidas(new Date(2026, 3, 30, 18)), []);
      assert.equal(await bovedaDB.transacciones.count(), 1);
    });
  });
});

describe("avisarSuscripcionesProximas", () => {
  test("avisa a 2 días del cobro y deja marcado el aviso", async () => {
    const id = await nuevaSub({ dia_cobro: 5 });
    const r = await avisarSuscripcionesProximas(dic(3));
    assert.deepEqual(r.map((s) => s.descripcion), ["Netflix"]);
    assert.equal((await bovedaDB.suscripciones.get(id))?.ultimo_aviso_periodo, "2026-12");
  });

  test("no repite el aviso al volver a abrir la app", async () => {
    await nuevaSub({ dia_cobro: 5 });
    await avisarSuscripcionesProximas(dic(3));
    assert.deepEqual(await avisarSuscripcionesProximas(dic(3)), []);
  });

  test("sólo avisa exactamente a 2 días, no antes ni después", async () => {
    await nuevaSub({ dia_cobro: 5 });
    assert.deepEqual(await avisarSuscripcionesProximas(dic(2)), []);
    assert.deepEqual(await avisarSuscripcionesProximas(dic(4)), []);
  });

  test("cruza el fin de mes: el 30/11 avisa un cobro del día 2", async () => {
    await nuevaSub({ dia_cobro: 2 });
    const r = await avisarSuscripcionesProximas(new Date(2026, 10, 30, 12));
    assert.equal(r.length, 1);
  });

  test("una del día 31 se avisa 2 días antes del último día de un mes de 30 días", async () => {
    await nuevaSub({ dia_cobro: 31 });
    assert.deepEqual(await avisarSuscripcionesProximas(new Date(2026, 3, 27, 12)), []);
    assert.equal((await avisarSuscripcionesProximas(new Date(2026, 3, 28, 12))).length, 1);
  });

  test("en febrero común una del 30 se avisa el 26", async () => {
    await nuevaSub({ dia_cobro: 30 });
    assert.equal((await avisarSuscripcionesProximas(new Date(2027, 1, 26, 12))).length, 1);
  });

  test("no avisa lo que ya se cobró ese período, ni pausadas ni eliminadas", async () => {
    await nuevaSub({ ultimo_cobro_periodo: "2026-12" });
    await nuevaSub({ activa: false });
    await nuevaSub({ eliminado: true });
    assert.deepEqual(await avisarSuscripcionesProximas(dic(3)), []);
  });

  test("llamadas superpuestas avisan una sola vez", async () => {
    await nuevaSub({ dia_cobro: 5 });
    const [a, b] = await Promise.all([avisarSuscripcionesProximas(dic(3)), avisarSuscripcionesProximas(dic(3))]);
    assert.equal(a.length + b.length, 1);
  });
});

describe("actualizarSuscripcion / borrarSuscripcion", () => {
  test("actualizar cambia sólo los campos pedidos", async () => {
    const id = await nuevaSub();
    await actualizarSuscripcion(id, { monto: 7000, dia_cobro: 12 });
    const s = await bovedaDB.suscripciones.get(id);
    assert.deepEqual([s?.monto, s?.dia_cobro, s?.descripcion], [7000, 12, "Netflix"]);
  });

  test("borrar es lógico: queda eliminada y pausada, y ya no cobra", async () => {
    const id = await nuevaSub();
    await borrarSuscripcion(id);
    const s = await bovedaDB.suscripciones.get(id);
    assert.deepEqual([s?.eliminado, s?.activa], [true, false]);
    assert.deepEqual(await procesarSuscripcionesVencidas(dic(10)), []);
  });
});

describe("cobrarSueldo / cobrarIngresoExtra", () => {
  test("el sueldo entra a Mercado Pago como ingreso 'Sueldo'", async () => {
    const r = await cobrarSueldo(800000);
    assert.deepEqual(r, { moneda: "ARS", monto: 800000 });
    assert.equal(await saldo(MP), 800000);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.deepEqual([t.tipo, t.categoria, t.cuenta_id, t.descripcion], ["ingreso", "Sueldo", MP, "Cobro de sueldo"]);
  });

  test("cobrado en efectivo entra a la cuenta de efectivo en pesos y no toca Mercado Pago", async () => {
    await cobrarSueldo(20000, "efectivo");
    assert.equal(await saldo(EFECTIVO), 20000);
    assert.equal(await saldo(MP), 0);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.deepEqual([t.tipo, t.categoria, t.cuenta_id], ["ingreso", "Sueldo", EFECTIVO]);
  });

  test("efectivo renombrado: usa la cuenta de efectivo en pesos, nunca la de dólares", async () => {
    await bovedaDB.cuentas.update(EFECTIVO, { nombre: "Billetera" });
    await cobrarSueldo(5000, "efectivo");
    assert.equal(await saldo(EFECTIVO), 5000);
  });

  test("sin cuenta de efectivo en pesos falla y no guarda nada", async () => {
    await bovedaDB.cuentas.delete(EFECTIVO);
    await assert.rejects(cobrarSueldo(1000, "efectivo"), /efectivo/i);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });

  test("rechaza montos que no son mayores a 0 sin tocar nada", async () => {
    for (const m of [0, -5, Number.NaN]) {
      await assert.rejects(cobrarSueldo(m), /mayor a 0/);
    }
    assert.equal(await saldo(MP), 0);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });

  test("si no existe la cuenta Mercado Pago falla y no guarda nada", async () => {
    await bovedaDB.cuentas.delete(MP);
    await assert.rejects(cobrarSueldo(1000), /Mercado Pago/);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });

  test("un ingreso extra usa su categoría, y la descripción por defecto es la categoría", async () => {
    await cobrarIngresoExtra("Comisiones", 15000);
    await cobrarIngresoExtra("Trabajo independiente", 20000, "  instalación de cámaras  ");
    assert.equal(await saldo(MP), 35000);
    const txs = await bovedaDB.transacciones.toArray();
    assert.deepEqual(
      txs.map((t) => [t.categoria, t.descripcion]),
      [
        ["Comisiones", "Comisiones"],
        ["Trabajo independiente", "instalación de cámaras"],
      ],
    );
  });

  test("un ingreso extra también rechaza montos inválidos", async () => {
    await assert.rejects(cobrarIngresoExtra("Comisiones", 0), /mayor a 0/);
  });
});

describe("marcarDiaTrabajado", () => {
  const dia = (fecha: string) => bovedaDB.dias_trabajados.where("fecha").equals(fecha).toArray();

  test("congela el monto con la tarifa por defecto", async () => {
    await marcarDiaTrabajado("2026-12-01", "completo");
    await marcarDiaTrabajado("2026-12-02", "medio");
    assert.equal((await dia("2026-12-01"))[0].monto, 40000);
    assert.equal((await dia("2026-12-02"))[0].monto, 20000);
  });

  test("desmarcar actualiza la misma fila en vez de borrarla, con monto 0", async () => {
    await marcarDiaTrabajado("2026-12-01", "completo");
    await marcarDiaTrabajado("2026-12-01", "ninguno");
    const filas = await dia("2026-12-01");
    assert.equal(filas.length, 1);
    assert.deepEqual([filas[0].turno, filas[0].monto], ["ninguno", 0]);
  });

  test("hay una sola fila por fecha aunque se marque muchas veces", async () => {
    await marcarDiaTrabajado("2026-12-01", "medio");
    await marcarDiaTrabajado("2026-12-01", "completo");
    await marcarDiaTrabajado("2026-12-01", "medio");
    assert.equal((await dia("2026-12-01")).length, 1);
  });

  test("cambiar la tarifa después no reescribe los días ya marcados", async () => {
    await marcarDiaTrabajado("2026-12-01", "completo");
    await setTarifaTurnoCompleto(50000);
    await setTarifaMedioTurno(25000);
    await marcarDiaTrabajado("2026-12-02", "completo");
    assert.equal((await dia("2026-12-01"))[0].monto, 40000);
    assert.equal((await dia("2026-12-02"))[0].monto, 50000);
  });

  test("un doble toque simultáneo no falla ni duplica la fila", async () => {
    await Promise.all([marcarDiaTrabajado("2026-12-01", "medio"), marcarDiaTrabajado("2026-12-01", "medio")]);
    assert.equal((await dia("2026-12-01")).length, 1);
  });

  test("no mueve plata de ninguna cuenta", async () => {
    await marcarDiaTrabajado("2026-12-01", "completo");
    assert.equal(await saldo(MP), 0);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });
});
