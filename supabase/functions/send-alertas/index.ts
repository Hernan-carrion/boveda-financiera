// GENERADO por `npm run build:alertas` desde main.ts y lib/. No lo edites a mano.
// deno-lint-ignore-file
// @ts-nocheck


// supabase/functions/send-alertas/main.ts
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";

// lib/clavesConfig.ts
var CLAVE_TARIFA_MEDIO_TURNO = "tarifa_medio_turno";
var CLAVE_TARIFA_TURNO_COMPLETO = "tarifa_turno_completo";
var CLAVE_SUELDO_DOMINGOS = "sueldo_diario_domingos";
var CLAVE_SUELDO_ARRASTRE_DESDE = "sueldo_diario_arrastre_desde";
var CLAVE_SUELDO_DIAS_LIBRES = "sueldo_diario_dias_libres";
var CLAVE_SUELDO_FERIADOS_TRABAJADOS = "sueldo_diario_feriados_trabajados";
var CLAVE_PUSH_ALERTA_SALDO = "push_alerta_saldo";
var CLAVE_PUSH_CIERRE_DIA = "push_cierre_dia";
var CLAVE_SUELDO_AJUSTE = "sueldo_diario_ajuste";

// lib/categorizer.ts
var CATEGORIA_CAMBIO_DIVISA = "Cambio de divisa";

// lib/historical.ts
function monthKey(d = /* @__PURE__ */ new Date()) {
  return { year: d.getFullYear(), month: d.getMonth() };
}

// lib/reintegroTarjeta.ts
var redondear = (n) => Math.round(n * 100) / 100;
function suscripcionesDescontables(suscripciones) {
  return suscripciones.filter(
    (s) => s.activa && !s.eliminado && s.descuenta_de_tarjeta === true
  );
}
function descuentoMensualPorMoneda(descontables) {
  const out = {};
  for (const s of descontables) {
    out[s.moneda] = redondear((out[s.moneda] ?? 0) + Math.abs(s.monto));
  }
  return out;
}

// lib/previsiones.ts
var pad = (n) => String(n).padStart(2, "0");
var fechaIso = (year, mes0, dia) => `${year}-${pad(mes0 + 1)}-${pad(dia)}`;
var diasEnMes = (year, mes0) => new Date(year, mes0 + 1, 0).getDate();
var RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
function partesFecha(fecha) {
  const r = RE_FECHA.exec(fecha);
  if (!r) return null;
  const y = Number(r[1]);
  const m0 = Number(r[2]) - 1;
  const d = Number(r[3]);
  if (m0 < 0 || m0 > 11 || d < 1 || d > 31) return null;
  return { y, m0, d };
}
var compararMes = (a, b) => a.year * 12 + a.month - (b.year * 12 + b.month);
var periodoDe = (key) => `${key.year}-${pad(key.month + 1)}`;
var sumarMeses = (key, delta) => {
  const total = key.year * 12 + key.month + delta;
  return { year: Math.floor(total / 12), month: (total % 12 + 12) % 12 };
};
var ORDEN_TIPO = {
  ingreso: 0,
  gasto: 1,
  ahorro: 2,
  nota: 3
};
function ordenar(ocurrencias) {
  return [...ocurrencias].sort(
    (a, b) => a.fecha.localeCompare(b.fecha) || ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] || a.titulo.localeCompare(b.titulo)
  );
}
function previsionesEnMes(previsiones, key) {
  const out = [];
  for (const p of previsiones) {
    if (p.eliminado) continue;
    const f2 = partesFecha(p.fecha);
    if (!f2) continue;
    let dia = null;
    if (p.repetir === "mensual") {
      if (compararMes(key, { year: f2.y, month: f2.m0 }) >= 0) {
        dia = Math.min(f2.d, diasEnMes(key.year, key.month));
      }
    } else if (p.repetir === "anual") {
      if (key.month === f2.m0 && key.year >= f2.y) {
        dia = Math.min(f2.d, diasEnMes(key.year, key.month));
      }
    } else if (key.year === f2.y && key.month === f2.m0) {
      dia = f2.d;
    }
    if (dia == null) continue;
    const fecha = fechaIso(key.year, key.month, dia);
    out.push({
      clave: `p${p.id}-${fecha}`,
      fecha,
      tipo: p.tipo,
      titulo: p.titulo,
      monto: p.tipo === "nota" ? 0 : p.monto,
      moneda: p.moneda,
      nota: p.nota,
      origen: "manual",
      prevision: p,
      // Una previsión que se repite se cumple mes a mes (`cumplidas_meses`).
      cumplida: p.repetir === "ninguna" ? !!p.cumplida : !!p.cumplidas_meses?.includes(periodoDe(key)),
      repite: p.repetir !== "ninguna"
    });
  }
  return ordenar(out);
}
function suscripcionesEnMes(suscripciones, key, hoy = /* @__PURE__ */ new Date()) {
  if (compararMes(key, monthKey(hoy)) < 0) return [];
  const periodo = periodoDe(key);
  const out = [];
  for (const s of suscripciones) {
    if (s.eliminado || !s.activa) continue;
    const fecha = fechaIso(
      key.year,
      key.month,
      Math.min(Math.max(1, s.dia_cobro), diasEnMes(key.year, key.month))
    );
    out.push({
      clave: `s${s.id}-${fecha}`,
      fecha,
      tipo: "gasto",
      titulo: s.descripcion,
      monto: s.monto,
      moneda: s.moneda,
      origen: "suscripcion",
      cumplida: !!s.ultimo_cobro_periodo && s.ultimo_cobro_periodo >= periodo,
      repite: true
    });
  }
  return ordenar(out);
}
function tarjetasEnMes(tarjetas, deudas, key, suscripciones = []) {
  const periodo = periodoDe(key);
  const descuento = descuentoMensualPorMoneda(suscripcionesDescontables(suscripciones));
  const porMoneda = /* @__PURE__ */ new Map();
  for (const t of tarjetas) {
    if (t.id == null) continue;
    const deuda = deudas.find((d) => d.tarjeta_id === t.id && d.periodo === periodo);
    if (!deuda || !(deuda.monto_total > 0)) continue;
    const dia = Math.min(Math.max(1, t.dia_vencimiento), diasEnMes(key.year, key.month));
    const acc = porMoneda.get(t.moneda) ?? { total: 0, pendiente: 0, dia };
    acc.total += deuda.monto_total;
    acc.pendiente += Math.max(0, deuda.monto_total - deuda.monto_pagado);
    acc.dia = Math.min(acc.dia, dia);
    porMoneda.set(t.moneda, acc);
  }
  const out = [];
  for (const [moneda, acc] of porMoneda) {
    const rest = descuento[moneda] ?? 0;
    const cumplida = acc.pendiente < 5e-3;
    const monto = Math.round(((cumplida ? acc.total : acc.pendiente) - rest) * 100) / 100;
    if (monto <= 0) continue;
    const fecha = fechaIso(key.year, key.month, acc.dia);
    out.push({
      clave: `t-${moneda}-${fecha}`,
      fecha,
      tipo: "gasto",
      titulo: "Pago de tarjetas",
      monto,
      moneda,
      origen: "tarjeta",
      cumplida,
      repite: false
    });
  }
  return ordenar(out);
}
var TITULO_SUELDO = "Sueldo";
var esOcurrenciaSueldo = (o) => o.origen === "manual" && o.tipo === "ingreso" && o.titulo === TITULO_SUELDO;
function diaConSueldoAutomatico(fecha, domingos, hoy = /* @__PURE__ */ new Date()) {
  const f2 = partesFecha(fecha);
  if (!f2) return false;
  if (!domingos && new Date(f2.y, f2.m0, f2.d).getDay() === 0) return false;
  return fecha >= fechaIso(hoy.getFullYear(), hoy.getMonth(), 1);
}
function diaCobraSueldo(config, fecha) {
  const f2 = partesFecha(fecha);
  if (!f2) return false;
  if (!config.domingos && new Date(f2.y, f2.m0, f2.d).getDay() === 0) return false;
  if (config.diasLibres.includes(fecha)) return false;
  if (config.feriados.includes(fecha) && !config.feriadosTrabajados.includes(fecha)) return false;
  return true;
}
function montoDelDia(config, fecha) {
  const marcado = config.diasMarcados?.[fecha];
  if (marcado !== void 0) return marcado;
  return diaCobraSueldo(config, fecha) ? config.monto : 0;
}
var fechaDe = (d) => fechaIso(d.getFullYear(), d.getMonth(), d.getDate());
var hoyIso = fechaDe;
function arrastreSueldo(config, hoy, cobrados) {
  const desde = config.arrastreDesde ?? "";
  const hasta = hoyIso(hoy);
  const inicio = partesFecha(desde);
  if (!inicio || !(config.monto > 0) || desde > hasta) return 0;
  if (desde === hasta) return Math.round((config.ajuste ?? 0) * 100) / 100;
  let devengado = 0;
  for (let i = 0; i < 3650; i++) {
    const f2 = fechaDe(new Date(inicio.y, inicio.m0, inicio.d + i));
    if (f2 >= hasta) break;
    devengado += montoDelDia(config, f2);
  }
  let cobrado = 0;
  for (const [f2, m] of Object.entries(cobrados)) if (f2 >= desde && f2 < hasta) cobrado += m;
  return Math.round((devengado - cobrado + (config.ajuste ?? 0)) * 100) / 100;
}
function arrastresDesdeHoy(config, hasta, hoy, cobrados) {
  const out = /* @__PURE__ */ new Map();
  const h = hoyIso(hoy);
  let c = arrastreSueldo(config, hoy, cobrados);
  for (let i = 0; i < 800; i++) {
    const f2 = fechaDe(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + i));
    if (f2 > hasta) break;
    out.set(f2, c);
    const base = montoDelDia(config, f2);
    const resto = c + base - (f2 === h ? cobrados[f2] ?? 0 : 0);
    c = base > 0 ? Math.min(0, resto) : resto;
  }
  return out;
}
function sueldoDiarioEnMes(config, key, hoy = /* @__PURE__ */ new Date(), cobrados = {}) {
  if (!(config.monto > 0)) return [];
  const libres = new Set(config.diasLibres);
  const feriados = new Set(config.feriados);
  const trabajados = new Set(config.feriadosTrabajados);
  const desdeHoy = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const arrastre = config.arrastreDesde && config.arrastreDesde <= desdeHoy ? arrastresDesdeHoy(config, fechaIso(key.year, key.month, diasEnMes(key.year, key.month)), hoy, cobrados) : null;
  const out = [];
  for (let dia = 1; dia <= diasEnMes(key.year, key.month); dia++) {
    const fecha = fechaIso(key.year, key.month, dia);
    const marcado = config.diasMarcados?.[fecha];
    const trabaja = marcado !== void 0 ? fecha >= fechaIso(hoy.getFullYear(), hoy.getMonth(), 1) : diaConSueldoAutomatico(fecha, config.domingos, hoy) && !libres.has(fecha) && !(feriados.has(fecha) && !trabajados.has(fecha));
    const base = marcado ?? config.monto;
    if (arrastre && fecha >= desdeHoy) {
      if (!trabaja || base <= 0) continue;
      const debe = Math.max(
        0,
        base + (arrastre.get(fecha) ?? 0) - (fecha === desdeHoy ? cobrados[fecha] ?? 0 : 0)
      );
      out.push({
        clave: `sd-${fecha}`,
        fecha,
        tipo: "ingreso",
        titulo: TITULO_SUELDO,
        monto: debe > 0 ? debe : base,
        moneda: "ARS",
        origen: "sueldo_diario",
        cumplida: debe <= 0,
        repite: true
      });
      continue;
    }
    if (!trabaja) continue;
    const cobrado = cobrados[fecha] ?? 0;
    const falta = base - cobrado;
    out.push({
      clave: `sd-${fecha}`,
      fecha,
      tipo: "ingreso",
      titulo: TITULO_SUELDO,
      monto: falta > 0 && cobrado > 0 ? falta : base,
      moneda: "ARS",
      origen: "sueldo_diario",
      cumplida: fecha < desdeHoy || falta <= 0,
      repite: true
    });
  }
  return out;
}
function feriadosEnMes(feriados, key, hoy = /* @__PURE__ */ new Date()) {
  const prefijo = periodoDe(key);
  const desdeHoy = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return Object.entries(feriados).filter(([fecha]) => fecha.startsWith(`${prefijo}-`)).map(([fecha, f2]) => ({
    clave: `f-${fecha}`,
    fecha,
    tipo: "nota",
    titulo: f2.nombre,
    monto: 0,
    moneda: "ARS",
    nota: f2.tipo === "feriado" ? "Feriado nacional" : "D\xEDa no laborable",
    origen: "feriado",
    cumplida: fecha < desdeHoy,
    repite: false
  }));
}
function ocurrenciasDelMes(datos, key, hoy = /* @__PURE__ */ new Date()) {
  const manuales = previsionesEnMes(datos.previsiones, key);
  const diasConSueldoManual = new Set(manuales.filter(esOcurrenciaSueldo).map((o) => o.fecha));
  const sueldoAutomatico = (datos.sueldoDiario ? sueldoDiarioEnMes(datos.sueldoDiario, key, hoy, datos.sueldoCobradoPorDia) : []).filter((o) => !diasConSueldoManual.has(o.fecha));
  return ordenar([
    ...manuales,
    ...suscripcionesEnMes(datos.suscripciones, key, hoy),
    ...tarjetasEnMes(datos.tarjetas, datos.deudas, key, datos.suscripciones),
    ...feriadosEnMes(datos.feriados ?? {}, key, hoy),
    ...sueldoAutomatico
  ]);
}
function proyectarSaldo(datos, cuentas, hasta, hoy = /* @__PURE__ */ new Date()) {
  const actual = monthKey(hoy);
  if (compararMes(hasta, actual) < 0) return {};
  const out = {};
  for (const c of cuentas) {
    const p = out[c.moneda] ??= {
      saldoActual: 0,
      ingresos: 0,
      gastos: 0,
      ahorros: 0,
      saldoEstimado: 0,
      disponible: 0
    };
    p.saldoActual += c.saldo || 0;
  }
  for (let i = 0; compararMes(sumarMeses(actual, i), hasta) <= 0; i++) {
    for (const o of ocurrenciasDelMes(datos, sumarMeses(actual, i), hoy)) {
      if (o.cumplida || o.tipo === "nota") continue;
      const p = out[o.moneda];
      if (!p) continue;
      if (o.tipo === "ingreso") p.ingresos += o.monto;
      else if (o.tipo === "gasto") p.gastos += o.monto;
      else p.ahorros += o.monto;
    }
  }
  for (const p of Object.values(out)) {
    p.saldoEstimado = p.saldoActual + p.ingresos - p.gastos;
    p.disponible = p.saldoEstimado - p.ahorros;
  }
  return out;
}
function saldoPorDia(datos, cuentas, key, hoy = /* @__PURE__ */ new Date()) {
  const out = /* @__PURE__ */ new Map();
  const actual = monthKey(hoy);
  if (compararMes(key, actual) < 0) return out;
  const enPesos = cuentas.filter((c) => c.moneda === "ARS");
  if (enPesos.length === 0) return out;
  const movimientos = [];
  for (let i2 = 0; compararMes(sumarMeses(actual, i2), key) <= 0; i2++) {
    for (const o of ocurrenciasDelMes(datos, sumarMeses(actual, i2), hoy)) {
      if (o.cumplida || o.moneda !== "ARS") continue;
      if (o.tipo === "ingreso") movimientos.push({ fecha: o.fecha, delta: o.monto });
      else if (o.tipo === "gasto") movimientos.push({ fecha: o.fecha, delta: -o.monto });
    }
  }
  movimientos.sort((a, b) => a.fecha.localeCompare(b.fecha));
  const hoyIso2 = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  let saldo = enPesos.reduce((s, c) => s + (c.saldo || 0), 0);
  let i = 0;
  for (let dia = 1; dia <= diasEnMes(key.year, key.month); dia++) {
    const fecha = fechaIso(key.year, key.month, dia);
    while (i < movimientos.length && movimientos[i].fecha <= fecha) saldo += movimientos[i++].delta;
    if (fecha >= hoyIso2) out.set(fecha, saldo);
  }
  return out;
}
function sueldoCobradoPorDia(transacciones) {
  const dias = {};
  for (const t of transacciones) {
    if (t.eliminado || t.tipo !== "ingreso" || t.moneda !== "ARS" || t.categoria !== "Sueldo") continue;
    const d = new Date(t.fecha);
    if (Number.isNaN(d.getTime())) continue;
    const dia = fechaIso(d.getFullYear(), d.getMonth(), d.getDate());
    dias[dia] = (dias[dia] ?? 0) + Math.abs(t.monto);
  }
  return dias;
}

// lib/cierreDia.ts
var esDeHoy = (t, hoy) => {
  const d = new Date(t.fecha);
  return !Number.isNaN(d.getTime()) && d.getFullYear() === hoy.getFullYear() && d.getMonth() === hoy.getMonth() && d.getDate() === hoy.getDate();
};
function cierreDelDia(datos, transacciones, hoy = /* @__PURE__ */ new Date()) {
  const fecha = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  let gastos = 0;
  let ingresos = 0;
  let cantidadMovimientos = 0;
  for (const t of transacciones) {
    if (t.eliminado || t.moneda !== "ARS" || !esDeHoy(t, hoy)) continue;
    if (t.categoria === CATEGORIA_CAMBIO_DIVISA) continue;
    if (t.tipo === "egreso" && !t.reintegrable) {
      gastos += t.monto;
      cantidadMovimientos += 1;
    } else if ((t.tipo === "ingreso" || t.tipo === "devolucion") && t.categoria !== "Reintegros") {
      ingresos += t.monto;
      cantidadMovimientos += 1;
    }
  }
  const previstas = ocurrenciasDelMes({ ...datos, sueldoCobradoPorDia: void 0 }, monthKey(hoy), hoy);
  let previstoGastos = 0;
  let previstoIngresos = 0;
  const pendientes = [];
  for (const o of previstas) {
    if (o.moneda !== "ARS" || o.tipo !== "gasto" && o.tipo !== "ingreso") continue;
    if (o.fecha === fecha) {
      if (o.tipo === "gasto") previstoGastos += o.monto;
      else previstoIngresos += o.monto;
    }
    if (!o.cumplida && o.fecha <= fecha && o.origen !== "sueldo_diario") pendientes.push(o);
  }
  return { gastos, ingresos, cantidadMovimientos, previstoGastos, previstoIngresos, pendientes };
}

// lib/feriados.ts
var f = (nombre) => ({ nombre, tipo: "feriado" });
var nl = (nombre) => ({ nombre, tipo: "no_laborable" });
var FERIADOS = {
  // 2026 (desde diciembre; lo anterior ya pasó)
  "2026-12-07": nl("Puente tur\xEDstico"),
  "2026-12-08": f("Inmaculada Concepci\xF3n de Mar\xEDa"),
  "2026-12-25": f("Navidad"),
  // 2027
  "2027-01-01": f("A\xF1o Nuevo"),
  "2027-02-08": f("Carnaval"),
  "2027-02-09": f("Carnaval"),
  "2027-03-24": f("D\xEDa de la Memoria por la Verdad y la Justicia"),
  "2027-03-25": nl("Jueves Santo"),
  "2027-03-26": f("Viernes Santo"),
  "2027-04-02": f("D\xEDa del Veterano y de los Ca\xEDdos en Malvinas"),
  "2027-05-01": f("D\xEDa del Trabajador"),
  "2027-05-25": f("D\xEDa de la Revoluci\xF3n de Mayo"),
  "2027-06-20": f("Paso a la Inmortalidad del Gral. Belgrano"),
  "2027-06-21": f("Paso a la Inmortalidad del Gral. G\xFCemes"),
  "2027-07-09": f("D\xEDa de la Independencia"),
  "2027-08-16": f("Paso a la Inmortalidad del Gral. San Mart\xEDn"),
  "2027-10-11": f("D\xEDa del Respeto a la Diversidad Cultural"),
  "2027-11-20": f("D\xEDa de la Soberan\xEDa Nacional"),
  "2027-12-08": f("Inmaculada Concepci\xF3n de Mar\xEDa"),
  "2027-12-25": f("Navidad")
};

// lib/riesgo.ts
function riesgoDelMes(datos, cuentas, hoy = /* @__PURE__ */ new Date()) {
  const mes = monthKey(hoy);
  const dias = saldoPorDia(datos, cuentas, mes, hoy);
  const proyeccion = proyectarSaldo(datos, cuentas, mes, hoy).ARS;
  if (dias.size === 0 || !proyeccion) return null;
  const hoyIso2 = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  let masBajo;
  let negativo = null;
  for (const [fecha, saldo] of [...dias.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!masBajo || saldo < masBajo.saldo) masBajo = { fecha, saldo };
    if (!negativo && saldo < 0) negativo = { fecha, saldo };
  }
  if (!masBajo) return null;
  const diasRestantes = dias.size;
  const margen = Math.min(proyeccion.disponible, masBajo.saldo);
  return {
    saldoHoy: dias.get(hoyIso2) ?? proyeccion.saldoActual,
    saldoFinMes: proyeccion.saldoEstimado,
    disponible: proyeccion.disponible,
    diaMasBajo: masBajo,
    primerDiaNegativo: negativo,
    diasRestantes,
    gastoDiarioSeguro: Math.max(0, Math.floor(margen / diasRestantes))
  };
}

// lib/sueldoDiarioConfig.ts
var TARIFA_MEDIO_TURNO_DEFAULT = 2e4;
var TARIFA_TURNO_COMPLETO_DEFAULT = 4e4;
function tarifasTurnoDe(medioRaw, completoRaw) {
  const medio = Number(medioRaw);
  const completo = Number(completoRaw);
  return {
    medio: Number.isFinite(medio) && medio > 0 ? medio : TARIFA_MEDIO_TURNO_DEFAULT,
    completo: Number.isFinite(completo) && completo > 0 ? completo : TARIFA_TURNO_COMPLETO_DEFAULT
  };
}
var RE_FECHA2 = /^(\d{4})-(\d{2})-(\d{2})$/;
function esFechaValida(valor) {
  if (typeof valor !== "string") return false;
  const m = RE_FECHA2.exec(valor);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return fechaIso(d.getFullYear(), d.getMonth(), d.getDate()) === valor;
}
function leerListaFechas(raw) {
  if (!raw) return [];
  try {
    const lista = JSON.parse(raw);
    if (!Array.isArray(lista)) return [];
    return [...new Set(lista.filter(esFechaValida))].sort();
  } catch {
    return [];
  }
}
function numeroOCero(raw) {
  const n = Number(raw);
  return raw !== void 0 && raw !== "" && Number.isFinite(n) ? n : 0;
}
function diasMarcadosDe(filas) {
  const out = {};
  for (const f2 of filas) {
    if ((f2.turno === "medio" || f2.turno === "completo") && f2.monto > 0 && esFechaValida(f2.fecha)) out[f2.fecha] = f2.monto;
  }
  return out;
}
function construirConfigSueldoDiario(leer, diasTrabajados = []) {
  const tarifas = tarifasTurnoDe(leer(CLAVE_TARIFA_MEDIO_TURNO), leer(CLAVE_TARIFA_TURNO_COMPLETO));
  const arrastre = leer(CLAVE_SUELDO_ARRASTRE_DESDE);
  return {
    monto: tarifas.completo,
    domingos: leer(CLAVE_SUELDO_DOMINGOS) !== "0",
    diasLibres: leerListaFechas(leer(CLAVE_SUELDO_DIAS_LIBRES)),
    feriados: Object.keys(FERIADOS),
    feriadosTrabajados: leerListaFechas(leer(CLAVE_SUELDO_FERIADOS_TRABAJADOS)),
    montoTurno: tarifas.medio,
    arrastreDesde: arrastre && esFechaValida(arrastre) ? arrastre : void 0,
    diasMarcados: diasMarcadosDe(diasTrabajados),
    ajuste: numeroOCero(leer(CLAVE_SUELDO_AJUSTE))
  };
}
function inicioCobrosSueldo(config, hoy = /* @__PURE__ */ new Date()) {
  const inicioDelDia = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const a = config.arrastreDesde ? /* @__PURE__ */ new Date(config.arrastreDesde + "T00:00:00") : null;
  return (a && !Number.isNaN(a.getTime()) && a < inicioDelDia ? a : inicioDelDia).toISOString();
}

// lib/alertasPush.ts
var OFFSET_ARGENTINA_MS = 3 * 60 * 60 * 1e3;
function agruparSuscripcionesPorUsuario(subs) {
  const porUsuario = /* @__PURE__ */ new Map();
  for (const sub of subs) {
    if (!sub.user_id) continue;
    porUsuario.set(sub.user_id, [...porUsuario.get(sub.user_id) ?? [], sub]);
  }
  return porUsuario;
}
function paredArgentina(instanteMs) {
  const a = new Date(instanteMs - OFFSET_ARGENTINA_MS);
  return new Date(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate(), a.getUTCHours(), a.getUTCMinutes(), a.getUTCSeconds());
}
function sinNulos(fila) {
  return Object.fromEntries(Object.entries(fila).filter(([, v]) => v !== null));
}
function desdeMovimientos(configuracion, ahoraMs) {
  const leer = leerDe(configuracion);
  const desdePared = new Date(inicioCobrosSueldo(construirConfigSueldoDiario(leer), paredArgentina(ahoraMs)));
  return new Date(desdePared.getTime() - 24 * 60 * 60 * 1e3).toISOString();
}
var leerDe = (configuracion) => {
  const m = new Map(configuracion.map((f2) => [f2.clave, f2.valor]));
  return (clave) => m.get(clave);
};
function armarContexto(filas, ahoraMs) {
  const hoy = paredArgentina(ahoraMs);
  const leer = leerDe(filas.configuracion);
  const transacciones = filas.transacciones.map((t) => {
    const fila = sinNulos(t);
    const ms = new Date(fila.fecha).getTime();
    return Number.isNaN(ms) ? fila : { ...fila, fecha: paredArgentina(ms).toISOString() };
  });
  const datos = {
    previsiones: filas.previsiones.map(sinNulos),
    suscripciones: filas.suscripciones.map(sinNulos),
    tarjetas: filas.tarjetas.map(sinNulos),
    deudas: filas.deudas_tarjetas.map(sinNulos),
    sueldoDiario: construirConfigSueldoDiario(leer, filas.dias_trabajados.map(sinNulos)),
    feriados: FERIADOS,
    sueldoCobradoPorDia: sueldoCobradoPorDia(transacciones)
  };
  return { hoy, datos, cuentas: filas.cuentas.map(sinNulos), transacciones, leer };
}
var pesos = (n) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("es-AR")}`;
var diaMes = (fecha) => `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
function avisoSaldoEnRiesgo(c) {
  if (c.leer(CLAVE_PUSH_ALERTA_SALDO) === "0") return null;
  const r = riesgoDelMes(c.datos, c.cuentas, c.hoy);
  if (!r?.primerDiaNegativo) return null;
  return {
    title: "\u26A0\uFE0F Saldo en riesgo",
    body: `El ${diaMes(r.primerDiaNegativo.fecha)} quedar\xEDas en ${pesos(r.primerDiaNegativo.saldo)}. ` + (r.gastoDiarioSeguro > 0 ? `Pod\xE9s gastar hasta ${pesos(r.gastoDiarioSeguro)} por d\xEDa de m\xE1s.` : "No hay margen para gastos extra este mes."),
    url: "/calendario/"
  };
}
function avisoCierreDelDia(c) {
  if (c.leer(CLAVE_PUSH_CIERRE_DIA) === "0") return null;
  const r = cierreDelDia(c.datos, c.transacciones, c.hoy);
  const partes = [];
  if (r.cantidadMovimientos === 0) partes.push("Hoy no cargaste movimientos: \xBFhubo gastos?");
  else partes.push(`Hoy: gastaste ${pesos(r.gastos)}${r.ingresos > 0 ? ` e ingresaron ${pesos(r.ingresos)}` : ""}.`);
  if (r.pendientes.length > 0) {
    const nombres = r.pendientes.slice(0, 3).map((o) => o.titulo).join(", ");
    partes.push(`Quedan ${r.pendientes.length} previstos sin cumplir (${nombres}${r.pendientes.length > 3 ? "\u2026" : ""}).`);
  }
  return { title: "\u{1F319} Cierre del d\xEDa", body: partes.join(" "), url: "/hoy/" };
}

// supabase/functions/send-alertas/main.ts
var BASE_APP = "/boveda-financiera";
var json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  const secreto = Deno.env.get("CRON_SECRET");
  if (secreto && req.headers.get("x-cron-secret") !== secreto) return json({ ok: false, error: "No autorizado" }, 401);
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  webpush.setVapidDetails(
    `mailto:${Deno.env.get("VAPID_CONTACT_EMAIL")}`,
    Deno.env.get("VAPID_PUBLIC_KEY"),
    Deno.env.get("VAPID_PRIVATE_KEY")
  );
  let tipo;
  try {
    tipo = (await req.json()).tipo;
  } catch {
  }
  if (tipo !== "alerta" && tipo !== "cierre") {
    return json({ ok: false, error: 'Mand\xE1 {"tipo":"alerta"} o {"tipo":"cierre"}.' }, 400);
  }
  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const ahora = Date.now();
  const leer = async (tabla, usuario, desdeFecha) => {
    let q = supabase.from(tabla).select("*");
    if (usuario) q = q.eq("user_id", usuario);
    if (desdeFecha) q = q.gte("fecha", desdeFecha);
    const { data, error } = await q;
    if (error) throw new Error(`${tabla}: ${error.message}`);
    return data ?? [];
  };
  const avisarUsuario = async (usuario, subs) => {
    const configuracion = await leer("configuracion", usuario);
    const desde = desdeMovimientos(configuracion, ahora);
    const filas = {
      configuracion,
      cuentas: await leer("cuentas", usuario),
      transacciones: await leer("transacciones", usuario, desde),
      previsiones: await leer("previsiones", usuario),
      suscripciones: await leer("suscripciones", usuario),
      tarjetas: await leer("tarjetas", usuario),
      deudas_tarjetas: await leer("deudas_tarjetas", usuario),
      dias_trabajados: await leer("dias_trabajados", usuario)
    };
    const contexto = armarContexto(filas, ahora);
    const aviso = tipo === "alerta" ? avisoSaldoEnRiesgo(contexto) : avisoCierreDelDia(contexto);
    if (!aviso) return { aviso: null, enviados: 0 };
    const payload = JSON.stringify({ title: aviso.title, body: aviso.body, url: BASE_APP + aviso.url });
    let enviados = 0;
    for (const sub of subs) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
        enviados += 1;
      } catch (err) {
        const status = err.statusCode;
        if (status === 404 || status === 410) {
          await supabase.from("push_subscriptions").delete().eq("id", sub.id).eq("user_id", usuario);
        }
      }
    }
    return { aviso, enviados };
  };
  try {
    const suscripciones = await leer("push_subscriptions");
    let usuarios = 0;
    let dispositivos = 0;
    let fallidos = 0;
    for (const [usuario, subs] of agruparSuscripcionesPorUsuario(suscripciones)) {
      try {
        const r = await avisarUsuario(usuario, subs);
        if (r.aviso) {
          usuarios += 1;
          dispositivos += r.enviados;
        }
      } catch {
        fallidos += 1;
      }
    }
    return json({ ok: true, enviado: usuarios > 0, usuarios, dispositivos, fallidos });
  } catch (err) {
    return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
