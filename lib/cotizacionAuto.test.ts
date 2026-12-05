import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { reiniciarBase } from "./test-support/baseLimpia";
import { getCotizacionUSD, setCotizacionUSD } from "./config";
import {
  actualizarCotizacionAuto,
  getCotizacionActualizada,
  getCotizacionAuto,
  setCotizacionAuto,
  ventaDeLaRespuesta,
} from "./cotizacionAuto";
import { parsearDolarSanJuan, parsearMonto } from "../supabase/functions/cotizacion-dolar/index";

beforeEach(reiniciarBase);

const HTML = `<div id="contenedor"><div id="sub"><div id="f-dolar" class="sub">
 <div class="divisa-name"><img src="img/usa.png" alt="dolar">Dólar</div>
 <div class="sub-wrap"><div class="sub-in"><p>Compra</p><h1 class="precioC">$1.610</h1></div>
 <div class="sub-in"><p>Venta</p><h1 class="precioC">$1.680</h1></div></div>
 <span class="actualiz">Actualizado el  4/12/26 - 18:08 hs.<span></div>
<div id="f-euro" class="sub"><div class="sub-wrap"><div class="sub-in"><p>Compra</p><h1 class="precioC">$1.740</h1></div>
 <div class="sub-in"><p>Venta</p><h1 class="precioC">$1.890</h1></div></div></div></div>`;

const respuesta = (venta: number, compra = venta - 70) => ({ dolar: { compra, venta } });

describe("parser de dolarsanjuan.com", () => {
  test("lee compra, venta y fecha del dólar, y también el euro", () => {
    assert.deepEqual(parsearDolarSanJuan(HTML), {
      fuente: "dolarsanjuan.com",
      dolar: { compra: 1610, venta: 1680 },
      euro: { compra: 1740, venta: 1890 },
      actualizado: "4/12/26 - 18:08",
    });
  });
  test("lee el formato real de la página (saltos de línea y tabs entre las etiquetas)", () => {
    const real = [
      '<div id="f-dolar" class="sub">', '	<div class="sub-wrap">', '		<div  class="sub-in">',
      "			<p>Compra</p>", '			<h1 class="precioC">$1.610</h1>', "		</div>", '		<div class="sub-in">',
      "			<p>Venta</p>", '			<h1 class="precioC">$1.680</h1>', "		</div>	", "	</div>",
      '	<span class="actualiz">Actualizado el  4/12/26 - 18:08 hs.<span>', "</div>", '<div id="f-euro" class="sub">', "</div>",
    ].join("\r\n");
    assert.deepEqual(parsearDolarSanJuan(real)?.dolar, { compra: 1610, venta: 1680 });
    assert.equal(parsearDolarSanJuan(real)?.actualizado, "4/12/26 - 18:08");
  });
  test("sin el bloque del dólar, o con valores absurdos, devuelve null", () => {
    assert.equal(parsearDolarSanJuan("<html>nada</html>"), null);
    assert.equal(parsearDolarSanJuan(HTML.replace("$1.680", "$0")), null);
    assert.equal(parsearDolarSanJuan(HTML.replace("$1.610", "$9.999")), null); // compra > venta
    assert.equal(parsearDolarSanJuan(HTML.replace("$1.680", "abc")), null);
  });
  test("sin euro igual devuelve el dólar", () => {
    const r = parsearDolarSanJuan(HTML.slice(0, HTML.indexOf('<div id="f-euro"')));
    assert.deepEqual(r?.dolar, { compra: 1610, venta: 1680 });
    assert.equal(r?.euro, null);
  });
  test("parsearMonto entiende miles con punto y decimales con coma", () => {
    assert.equal(parsearMonto("$1.610"), 1610);
    assert.equal(parsearMonto("$ 1.610,50"), 1610.5);
    assert.ok(Number.isNaN(parsearMonto("n/d")));
  });
});

describe("ventaDeLaRespuesta", () => {
  test("toma la venta y rechaza lo que no es una cotización razonable", () => {
    assert.equal(ventaDeLaRespuesta(respuesta(1680)), 1680);
    for (const mala of [null, {}, { dolar: {} }, { dolar: { venta: "1680" } }, respuesta(0), respuesta(1), respuesta(5_000_000), { dolar: { compra: 2000, venta: 1680 } }]) {
      assert.equal(ventaDeLaRespuesta(mala), null);
    }
  });
});

describe("actualizarCotizacionAuto", () => {
  const ahora = new Date(2026, 11, 4, 12, 0);

  test("guarda la venta como cotización de la app y anota cuándo", async () => {
    const r = await actualizarCotizacionAuto({ ahora, hayNube: true, invocar: async () => respuesta(1680) });
    assert.deepEqual(r, { estado: "actualizada", venta: 1680 });
    assert.equal(await getCotizacionUSD(), 1680);
    assert.equal((await getCotizacionActualizada())?.getTime(), ahora.getTime());
  });

  test("si se actualizó hace menos de 30 minutos no vuelve a consultar, salvo que se fuerce", async () => {
    let llamadas = 0;
    const invocar = async () => (llamadas++, respuesta(1700));
    await actualizarCotizacionAuto({ ahora, hayNube: true, invocar });
    const casi = new Date(ahora.getTime() + 29 * 60_000);
    assert.equal((await actualizarCotizacionAuto({ ahora: casi, hayNube: true, invocar })).estado, "reciente");
    assert.equal(llamadas, 1);
    assert.equal((await actualizarCotizacionAuto({ ahora: casi, hayNube: true, invocar, forzar: true })).estado, "actualizada");
    const luego = new Date(casi.getTime() + 31 * 60_000); // 31 min después de la última (forzada)
    assert.equal((await actualizarCotizacionAuto({ ahora: luego, hayNube: true, invocar })).estado, "actualizada");
    assert.equal(llamadas, 3);
  });

  test("apagada no consulta nada y respeta la cotización manual", async () => {
    await setCotizacionAuto(false);
    await setCotizacionUSD(1234);
    const r = await actualizarCotizacionAuto({ ahora, hayNube: true, invocar: async () => assert.fail("no debe llamar") });
    assert.equal(r.estado, "desactivada");
    assert.equal(await getCotizacionUSD(), 1234);
    assert.equal(await getCotizacionAuto(), false);
  });

  test("por defecto está prendida", async () => {
    assert.equal(await getCotizacionAuto(), true);
  });

  test("sin la nube configurada avisa y no toca nada", async () => {
    const r = await actualizarCotizacionAuto({ ahora, hayNube: false, invocar: async () => assert.fail("no debe llamar") });
    assert.equal(r.estado, "sin_nube");
  });

  test("si la función falla o devuelve basura se queda con la última cotización y no marca fecha", async () => {
    await setCotizacionUSD(1500);
    const falla = await actualizarCotizacionAuto({ ahora, hayNube: true, invocar: async () => { throw new Error("sin conexión"); } });
    assert.deepEqual(falla, { estado: "error", mensaje: "sin conexión" });
    const basura = await actualizarCotizacionAuto({ ahora, hayNube: true, invocar: async () => ({ dolar: { venta: "x" } }) });
    assert.equal(basura.estado, "error");
    assert.equal(await getCotizacionUSD(), 1500);
    assert.equal(await getCotizacionActualizada(), null);
  });
});
