import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { empaquetar, SALIDA } from "../scripts/empaquetar-alertas.mjs";

const normalizar = (s: string) => s.replace(/\r\n/g, "\n");

describe("Edge Function send-alertas empaquetada", () => {
  test("index.ts está al día con main.ts y lib/ (si falla: npm run build:alertas)", async () => {
    assert.equal(normalizar(readFileSync(SALIDA, "utf8")), normalizar(await empaquetar()));
  });

  test("no arrastra Dexie ni nada del navegador", async () => {
    const codigo: string = await empaquetar();
    assert.doesNotMatch(codigo, /indexedDB|from "dexie"|new Dexie/);
  });

  test("de punta a punta con Supabase y web-push de mentira: manda el aviso a cada dispositivo y borra los vencidos", async () => {
    // Los `npm:` se cambian por dobles que leen/escriben en `globalThis.__sim`.
    const dobles = {
      name: "dobles",
      setup(b: { onResolve: (o: { filter: RegExp }, f: (a: { path: string }) => unknown) => void; onLoad: (o: { filter: RegExp; namespace: string }, f: (a: { path: string }) => unknown) => void }) {
        b.onResolve({ filter: /^npm:/ }, (a) => ({ path: a.path, namespace: "doble" }));
        b.onLoad({ filter: /.*/, namespace: "doble" }, (a) => ({
          loader: "js",
          contents: a.path.includes("supabase-js")
            ? `export const createClient = () => globalThis.__sim.cliente;`
            : `export default { setVapidDetails() {}, sendNotification: (...a) => globalThis.__sim.enviar(...a) };`,
        }));
      },
    };
    const codigo: string = await empaquetar({ plugins: [dobles] });

    const g = globalThis as unknown as Record<string, unknown>;
    const enviados: { endpoint: string; payload: string }[] = [];
    const borrados: number[] = [];
    // 11/12 02:30 UTC = 10/12 23:30 en Argentina
    const RealDate = Date;
    const ahora = RealDate.parse("2026-12-11T02:30:00Z");
    const tablas: Record<string, unknown[]> = {
      configuracion: [],
      dias_trabajados: [],
      cuentas: [{ id: 2, nombre: "Mercado Pago", tipo: "digital", moneda: "ARS", saldo: 90000 }],
      transacciones: [{ id: 1, cuenta_id: 2, tipo: "egreso", monto: 7000, moneda: "ARS", categoria: "Comida", descripcion: "x", fecha: "2026-12-11T01:30:00Z", eliminado: null }],
      previsiones: [],
      suscripciones: [],
      tarjetas: [],
      deudas_tarjetas: [],
      push_subscriptions: [
        { id: 1, endpoint: "https://push/ok", p256dh: "a", auth: "b" },
        { id: 2, endpoint: "https://push/vencido", p256dh: "a", auth: "b" },
      ],
    };
    const consulta = (t: string) => {
      const q: Record<string, unknown> = {
        gte: () => q,
        then: (res: (v: unknown) => unknown) => res({ data: tablas[t], error: null }),
      };
      return q;
    };
    g.__sim = {
      cliente: {
        from: (t: string) => ({
          select: () => consulta(t),
          delete: () => ({ eq: async (_: string, id: number) => void borrados.push(id) }),
        }),
      },
      enviar: async (sub: { endpoint: string }, payload: string) => {
        if (sub.endpoint.endsWith("vencido")) throw Object.assign(new Error("gone"), { statusCode: 410 });
        enviados.push({ endpoint: sub.endpoint, payload });
      },
    };
    let handler: ((req: Request) => Promise<Response>) | undefined;
    g.Deno = {
      env: { get: (k: string) => (k === "SUPABASE_URL" ? "https://x.supabase.co" : "valor") },
      serve: (h: typeof handler) => void (handler = h),
    };
    // Congela la hora: el servidor decide "hoy" con Date.now().
    const dateNow = Date.now;
    Date.now = () => ahora;
    try {
      await import(`data:text/javascript;base64,${Buffer.from(codigo).toString("base64")}`);
      assert.ok(handler, "la función tiene que registrarse con Deno.serve");

      const mal = await handler!(new Request("https://f", { method: "POST", body: "{}" }));
      assert.equal(mal.status, 400);

      const res = await handler!(new Request("https://f", { method: "POST", body: JSON.stringify({ tipo: "cierre" }) }));
      const cuerpo = (await res.json()) as { ok: boolean; enviado: boolean; dispositivos: number };
      assert.deepEqual([cuerpo.ok, cuerpo.enviado, cuerpo.dispositivos], [true, true, 1]);
      assert.equal(enviados.length, 1);
      const p = JSON.parse(enviados[0].payload) as { title: string; body: string; url: string };
      assert.equal(p.title, "🌙 Cierre del día");
      assert.match(p.body, /gastaste \$7\.000/);
      assert.equal(p.url, "/boveda-financiera/hoy/");
      assert.deepEqual(borrados, [2]); // el dispositivo vencido (410) se da de baja

      // Sin riesgo, la alerta no manda nada.
      const alerta = await handler!(new Request("https://f", { method: "POST", body: JSON.stringify({ tipo: "alerta" }) }));
      assert.equal(((await alerta.json()) as { enviado: boolean }).enviado, false);
      assert.equal(enviados.length, 1);
    } finally {
      Date.now = dateNow;
      delete g.__sim;
      delete g.Deno;
    }
  });
});
