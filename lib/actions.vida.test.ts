import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { reiniciarBase } from "./test-support/baseLimpia";
import { bovedaDB } from "./db";
import {
  actualizarNota,
  actualizarRecordatorio,
  actualizarTarea,
  avisarRecordatoriosProximos,
  borrarHabito,
  borrarNota,
  borrarProyecto,
  borrarRecordatorio,
  borrarTarea,
  completarTarea,
  crearHabito,
  crearNota,
  crearProyecto,
  crearRecordatorio,
  crearTarea,
  fijarNota,
  marcarHabito,
} from "./actions";

beforeEach(reiniciarBase);

describe("proyectos", () => {
  test("se crea activo, con el nombre sin espacios y un color por defecto", async () => {
    const id = Number(await crearProyecto({ nombre: "  Viaje  ", descripcion: "  a Bariloche " }));
    const p = await bovedaDB.proyectos.get(id);
    assert.deepEqual([p?.nombre, p?.descripcion, p?.estado, p?.color_hex], ["Viaje", "a Bariloche", "activo", "#34d399"]);
  });
  test("una descripción vacía no se guarda y el color indicado se respeta", async () => {
    const id = Number(await crearProyecto({ nombre: "X", descripcion: "   ", color_hex: "#fff" }));
    const p = await bovedaDB.proyectos.get(id);
    assert.deepEqual([p?.descripcion, p?.color_hex], [undefined, "#fff"]);
  });
  test("rechaza un nombre vacío", async () => {
    await assert.rejects(crearProyecto({ nombre: "   " }), /nombre/);
    assert.equal(await bovedaDB.proyectos.count(), 0);
  });
  test("borrar es lógico y lo archiva", async () => {
    const id = Number(await crearProyecto({ nombre: "X" }));
    await borrarProyecto(id);
    const p = await bovedaDB.proyectos.get(id);
    assert.deepEqual([p?.eliminado, p?.estado], [true, "archivado"]);
  });
});

describe("tareas", () => {
  test("se crea pendiente, prioridad media y con los textos limpios", async () => {
    const id = Number(await crearTarea({ titulo: "  Pagar luz ", descripcion: "  " }));
    const t = await bovedaDB.tareas.get(id);
    assert.deepEqual(
      [t?.titulo, t?.descripcion, t?.prioridad, t?.estado, t?.fecha_vencimiento],
      ["Pagar luz", undefined, "media", "pendiente", undefined],
    );
  });
  test("guarda prioridad, vencimiento y proyecto", async () => {
    const id = Number(await crearTarea({ titulo: "x", prioridad: "alta", fecha_vencimiento: "2026-12-20", proyecto_id: 7 }));
    const t = await bovedaDB.tareas.get(id);
    assert.deepEqual([t?.prioridad, t?.fecha_vencimiento, t?.proyecto_id], ["alta", "2026-12-20", 7]);
  });
  test("rechaza un título vacío", async () => {
    await assert.rejects(crearTarea({ titulo: " " }), /título/);
  });
  test("completar marca la fecha de cierre y volver a pendiente la quita", async () => {
    const id = Number(await crearTarea({ titulo: "x" }));
    await completarTarea(id, true);
    let t = await bovedaDB.tareas.get(id);
    assert.equal(t?.estado, "hecha");
    assert.ok(t?.completada_en);
    await completarTarea(id, false);
    t = await bovedaDB.tareas.get(id);
    assert.deepEqual([t?.estado, t?.completada_en], ["pendiente", undefined]);
  });
  test("actualizar cambia sólo lo pedido y borrar es lógico", async () => {
    const id = Number(await crearTarea({ titulo: "x", prioridad: "baja" }));
    await actualizarTarea(id, { titulo: "y" });
    assert.deepEqual([(await bovedaDB.tareas.get(id))?.titulo, (await bovedaDB.tareas.get(id))?.prioridad], ["y", "baja"]);
    await borrarTarea(id);
    assert.equal((await bovedaDB.tareas.get(id))?.eliminado, true);
    assert.equal(await bovedaDB.tareas.count(), 1);
  });
});

describe("recordatorios: alta, edición y baja", () => {
  test("se crea activo, sin repetición y con valores por defecto", async () => {
    const id = Number(await crearRecordatorio({ titulo: "  VTV ", categoria: "", fecha: "2027-03-01" }));
    const r = await bovedaDB.recordatorios.get(id);
    assert.deepEqual(
      [r?.titulo, r?.categoria, r?.repetir, r?.dias_aviso, r?.activo],
      ["VTV", "General", "ninguna", 0, true],
    );
  });
  test("exige título y fecha", async () => {
    await assert.rejects(crearRecordatorio({ titulo: " ", categoria: "x", fecha: "2027-03-01" }), /título/);
    await assert.rejects(crearRecordatorio({ titulo: "x", categoria: "x", fecha: "" }), /fecha/);
  });
  test("borrar es lógico y lo desactiva; actualizar cambia los campos", async () => {
    const id = Number(await crearRecordatorio({ titulo: "x", categoria: "Salud", fecha: "2027-03-01" }));
    await actualizarRecordatorio(id, { dias_aviso: 5, repetir: "anual" });
    const r = await bovedaDB.recordatorios.get(id);
    assert.deepEqual([r?.dias_aviso, r?.repetir, r?.categoria], [5, "anual", "Salud"]);
    await borrarRecordatorio(id);
    const b = await bovedaDB.recordatorios.get(id);
    assert.deepEqual([b?.eliminado, b?.activo], [true, false]);
  });
});

describe("avisarRecordatoriosProximos", () => {
  const hoy = new Date(2026, 11, 15, 12);
  const nuevo = async (extra: Partial<Parameters<typeof crearRecordatorio>[0]> = {}) =>
    Number(await crearRecordatorio({ titulo: "Turno", categoria: "Salud", fecha: "2026-12-17", dias_aviso: 3, ...extra }));

  test("avisa si faltan hasta `dias_aviso` días y deja marcada la fecha avisada", async () => {
    const id = await nuevo();
    assert.deepEqual(await avisarRecordatoriosProximos(hoy), [{ titulo: "Turno", fecha: "2026-12-17", dias: 2 }]);
    assert.equal((await bovedaDB.recordatorios.get(id))?.ultimo_aviso_fecha, "2026-12-17");
  });

  test("no repite el aviso para la misma fecha", async () => {
    await nuevo();
    await avisarRecordatoriosProximos(hoy);
    assert.deepEqual(await avisarRecordatoriosProximos(hoy), []);
  });

  test("no avisa antes de tiempo ni uno ya vencido sin repetición", async () => {
    await nuevo({ fecha: "2026-12-25" });
    await nuevo({ fecha: "2026-12-10" });
    assert.deepEqual(await avisarRecordatoriosProximos(hoy), []);
  });

  test("con 0 días de aviso sólo avisa el mismo día", async () => {
    await nuevo({ fecha: "2026-12-16", dias_aviso: 0 });
    assert.deepEqual(await avisarRecordatoriosProximos(hoy), []);
    const r = await avisarRecordatoriosProximos(new Date(2026, 11, 16, 9));
    assert.equal(r.length, 1);
  });

  test("uno que se repite y ya pasó se corre a la próxima ocurrencia, y avisa si está en ventana", async () => {
    const id = await nuevo({ fecha: "2026-11-10", repetir: "mensual", dias_aviso: 30 });
    const r = await avisarRecordatoriosProximos(hoy);
    assert.deepEqual(r, [{ titulo: "Turno", fecha: "2027-01-10", dias: 26 }]);
    assert.equal((await bovedaDB.recordatorios.get(id))?.fecha, "2027-01-10");
  });

  test("uno que se repite y pasó, sin aviso por ahora, igual se corre a la fecha nueva", async () => {
    const id = await nuevo({ fecha: "2026-11-10", repetir: "mensual", dias_aviso: 0 });
    assert.deepEqual(await avisarRecordatoriosProximos(hoy), []);
    assert.equal((await bovedaDB.recordatorios.get(id))?.fecha, "2027-01-10");
  });

  describe("un recordatorio mensual del 31", () => {
    const abrirApp = (y: number, m0: number, d: number) => avisarRecordatoriosProximos(new Date(y, m0, d, 12));
    const fecha = async (id: number) => (await bovedaDB.recordatorios.get(id))?.fecha;

    test("abriendo la app todos los meses vuelve al 31 después de febrero", async () => {
      const id = await nuevo({ fecha: "2026-01-31", repetir: "mensual", dias_aviso: 0 });
      await abrirApp(2026, 1, 1);
      assert.equal(await fecha(id), "2026-02-28");
      await abrirApp(2026, 2, 1);
      assert.equal(await fecha(id), "2026-03-31");
      await abrirApp(2026, 3, 1);
      assert.equal(await fecha(id), "2026-04-30");
      await abrirApp(2026, 4, 1);
      assert.equal(await fecha(id), "2026-05-31");
    });

    test("guarda el ancla sólo mientras la fecha está recortada", async () => {
      const id = await nuevo({ fecha: "2026-01-31", repetir: "mensual", dias_aviso: 0 });
      await abrirApp(2026, 1, 1);
      assert.equal((await bovedaDB.recordatorios.get(id))?.dia_ancla, 31);
    });

    test("un recordatorio común no recibe ancla", async () => {
      const id = await nuevo({ fecha: "2026-11-10", repetir: "mensual", dias_aviso: 0 });
      await abrirApp(2026, 11, 15);
      assert.equal((await bovedaDB.recordatorios.get(id))?.dia_ancla, undefined);
    });

    test("editar la fecha o la repetición descarta el ancla", async () => {
      const id = await nuevo({ fecha: "2026-01-31", repetir: "mensual", dias_aviso: 0 });
      await abrirApp(2026, 1, 1);
      await actualizarRecordatorio(id, { fecha: "2026-03-15" });
      assert.equal((await bovedaDB.recordatorios.get(id))?.dia_ancla ?? null, null);
      await abrirApp(2026, 2, 16);
      assert.equal(await fecha(id), "2026-04-15");
    });

    test("pasar un recordatorio a 'anual' también descarta el ancla", async () => {
      const id = await nuevo({ fecha: "2026-01-31", repetir: "mensual", dias_aviso: 0 });
      await abrirApp(2026, 1, 1);
      await actualizarRecordatorio(id, { repetir: "anual" });
      assert.equal((await bovedaDB.recordatorios.get(id))?.dia_ancla ?? null, null);
    });

    test("reenviar la misma fecha y repetición (guardar sin cambios) conserva el ancla", async () => {
      const id = await nuevo({ fecha: "2026-01-31", repetir: "mensual", dias_aviso: 0 });
      await abrirApp(2026, 1, 1);
      await actualizarRecordatorio(id, { fecha: "2026-02-28", repetir: "mensual", titulo: "Alquiler" });
      assert.equal((await bovedaDB.recordatorios.get(id))?.dia_ancla, 31);
    });

    test("cambiar sólo el título no toca el ancla", async () => {
      const id = await nuevo({ fecha: "2026-01-31", repetir: "mensual", dias_aviso: 0 });
      await abrirApp(2026, 1, 1);
      await actualizarRecordatorio(id, { titulo: "Alquiler" });
      assert.equal((await bovedaDB.recordatorios.get(id))?.dia_ancla, 31);
    });
  });

  test("ignora los inactivos y los eliminados", async () => {
    const a = await nuevo();
    const b = await nuevo();
    await actualizarRecordatorio(a, { activo: false });
    await borrarRecordatorio(b);
    assert.deepEqual(await avisarRecordatoriosProximos(hoy), []);
  });

  test("llamadas superpuestas avisan una sola vez", async () => {
    await nuevo();
    const [a, b] = await Promise.all([avisarRecordatoriosProximos(hoy), avisarRecordatoriosProximos(hoy)]);
    assert.equal(a.length + b.length, 1);
  });
});

describe("notas", () => {
  test("se crean sin fijar y con el texto limpio", async () => {
    const id = Number(await crearNota("  comprar pan "));
    const n = await bovedaDB.notas.get(id);
    assert.deepEqual([n?.texto, n?.fijada], ["comprar pan", false]);
  });
  test("no admite texto vacío al crear ni al editar", async () => {
    await assert.rejects(crearNota("  "), /vacía/);
    const id = Number(await crearNota("x"));
    await assert.rejects(actualizarNota(id, ""), /vacía/);
    assert.equal((await bovedaDB.notas.get(id))?.texto, "x");
  });
  test("editar, fijar y borrar (lógico)", async () => {
    const id = Number(await crearNota("x"));
    await actualizarNota(id, " y ");
    await fijarNota(id, true);
    let n = await bovedaDB.notas.get(id);
    assert.deepEqual([n?.texto, n?.fijada], ["y", true]);
    await borrarNota(id);
    n = await bovedaDB.notas.get(id);
    assert.equal(n?.eliminado, true);
    assert.equal(await bovedaDB.notas.count(), 1);
  });
});

describe("hábitos", () => {
  test("se crea activo con color por defecto, y exige nombre", async () => {
    const id = Number(await crearHabito({ nombre: "  Leer " }));
    const h = await bovedaDB.habitos.get(id);
    assert.deepEqual([h?.nombre, h?.activo, h?.color_hex], ["Leer", true, "#a78bfa"]);
    await assert.rejects(crearHabito({ nombre: " " }), /nombre/);
  });

  test("borrar es lógico y lo desactiva", async () => {
    const id = Number(await crearHabito({ nombre: "x" }));
    await borrarHabito(id);
    const h = await bovedaDB.habitos.get(id);
    assert.deepEqual([h?.eliminado, h?.activo], [true, false]);
  });

  test("marcar crea la fila del día; marcar de nuevo la actualiza (una sola fila por hábito y fecha)", async () => {
    const id = Number(await crearHabito({ nombre: "x" }));
    await marcarHabito(id, "2026-12-01", true);
    await marcarHabito(id, "2026-12-01", true);
    const filas = await bovedaDB.habito_registros.where("habito_id").equals(id).toArray();
    assert.equal(filas.length, 1);
    assert.equal(filas[0].hecho, true);
  });

  test("desmarcar guarda hecho=false en la misma fila, no la borra", async () => {
    const id = Number(await crearHabito({ nombre: "x" }));
    await marcarHabito(id, "2026-12-01", true);
    await marcarHabito(id, "2026-12-01", false);
    const filas = await bovedaDB.habito_registros.toArray();
    assert.deepEqual(filas.map((f) => f.hecho), [false]);
  });

  test("cada día y cada hábito tienen su propia fila", async () => {
    const a = Number(await crearHabito({ nombre: "a" }));
    const b = Number(await crearHabito({ nombre: "b" }));
    await marcarHabito(a, "2026-12-01", true);
    await marcarHabito(a, "2026-12-02", true);
    await marcarHabito(b, "2026-12-01", true);
    assert.equal(await bovedaDB.habito_registros.count(), 3);
  });

  test("un doble toque rápido no duplica la fila", async () => {
    const id = Number(await crearHabito({ nombre: "x" }));
    await Promise.all([marcarHabito(id, "2026-12-01", true), marcarHabito(id, "2026-12-01", true)]);
    assert.equal(await bovedaDB.habito_registros.count(), 1);
  });
});
