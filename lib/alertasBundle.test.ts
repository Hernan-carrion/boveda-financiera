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
    const borrados: { id: number; user_id: string }[] = [];
    // 11/12 02:30 UTC = 10/12 23:30 en Argentina
    const RealDate = Date;
    const ahora = RealDate.parse("2026-12-11T02:30:00Z");
    const tablas: Record<string, unknown[]> = {
      configuracion: [],
      dias_trabajados: [],
      // Dos usuarios con los MISMOS ids (la clave real es user_id + id): cada uno tiene que recibir lo suyo.
      cuentas: [
        { id: 2, user_id: "A", nombre: "Mercado Pago", tipo: "digital", moneda: "ARS", saldo: 90000 },
        { id: 2, user_id: "B", nombre: "Mercado Pago", tipo: "digital", moneda: "ARS", saldo: 50000 },
      ],
      transacciones: [
        { id: 1, user_id: "A", cuenta_id: 2, tipo: "egreso", monto: 7000, moneda: "ARS", categoria: "Comida", descripcion: "x", fecha: "2026-12-11T01:30:00Z", eliminado: null },
        { id: 1, user_id: "B", cuenta_id: 2, tipo: "egreso", monto: 1234, moneda: "ARS", categoria: "Comida", descripcion: "y", fecha: "2026-12-11T01:30:00Z", eliminado: null },
      ],
      previsiones: [],
      suscripciones: [],
      tarjetas: [],
      deudas_tarjetas: [],
      push_subscriptions: [
        { id: 1, user_id: "A", endpoint: "https://push/ok", p256dh: "a", auth: "b" },
        { id: 2, user_id: "A", endpoint: "https://push/vencido", p256dh: "a", auth: "b" },
        { id: 3, user_id: "B", endpoint: "https://push/b", p256dh: "a", auth: "b" },
      ],
    };
    const consulta = (t: string) => {
      const filtros: Record<string, unknown> = {};
      const q: Record<string, unknown> = {
        gte: () => q,
        eq: (col: string, valor: unknown) => {
          filtros[col] = valor;
          return q;
        },
        then: (res: (v: unknown) => unknown) =>
          res({
            data: tablas[t].filter((f) => Object.entries(filtros).every(([c, v]) => (f as Record<string, unknown>)[c] === v)),
            error: null,
          }),
      };
      return q;
    };
    g.__sim = {
      cliente: {
        from: (t: string) => ({
          select: () => consulta(t),
          delete: () => {
            const f: Record<string, unknown> = {};
            const c: { eq: (col: string, v: unknown) => unknown; then: (r: (v: unknown) => unknown) => unknown } = {
              eq: (col, v) => {
                f[col] = v;
                return c;
              },
              then: (r) => {
                borrados.push({ id: f.id as number, user_id: f.user_id as string });
                return r({ error: null });
              },
            };
            return c;
          },
        }),
      },
      enviar: async (sub: { endpoint: string }, payload: string) => {
        if (sub.endpoint.endsWith("vencido")) throw Object.assign(new Error("gone"), { statusCode: 410 });
        enviados.push({ endpoint: sub.endpoint, payload });
      },
    };
    let secreto: string | undefined;
    let handler: ((req: Request) => Promise<Response>) | undefined;
    g.Deno = {
      env: { get: (k: string) => (k === "SUPABASE_URL" ? "https://x.supabase.co" : k === "CRON_SECRET" ? secreto : "valor") },
      serve: (h: typeof handler) => void (handler = h),
    };
    // Congela la hora: el servidor decide "hoy" con Date.now().
    const dateNow = Date.now;
    Date.now = () => ahora;
    try {
      await import(`data:text/javascript;base64,${Buffer.from(codigo).toString("base64")}`);
      assert.ok(handler, "la función tiene que registrarse con Deno.serve");

      // Con CRON_SECRET cargado, sin la cabecera no se hace nada.
      secreto = "clave-del-cron";
      const ajeno = await handler!(new Request("https://f", { method: "POST", body: JSON.stringify({ tipo: "cierre" }) }));
      assert.equal(ajeno.status, 401);
      assert.equal(enviados.length, 0);
      const conClave = await handler!(
        new Request("https://f", { method: "POST", headers: { "x-cron-secret": "clave-del-cron" }, body: "{}" }),
      );
      assert.equal(conClave.status, 400); // pasa el control y falla sólo por falta de "tipo"
      secreto = undefined;

      const mal = await handler!(new Request("https://f", { method: "POST", body: "{}" }));
      assert.equal(mal.status, 400);

      const res = await handler!(new Request("https://f", { method: "POST", body: JSON.stringify({ tipo: "cierre" }) }));
      const cuerpo = (await res.json()) as { ok: boolean; enviado: boolean; usuarios: number; dispositivos: number };
      assert.deepEqual([cuerpo.ok, cuerpo.enviado, cuerpo.usuarios, cuerpo.dispositivos], [true, true, 2, 2]);
      assert.equal(enviados.length, 2);
      const de = (endpoint: string) => JSON.parse(enviados.find((e) => e.endpoint === endpoint)!.payload) as { title: string; body: string; url: string };
      // Cada usuario recibe el aviso calculado con SUS datos, en SUS dispositivos.
      const a = de("https://push/ok");
      assert.equal(a.title, "🌙 Cierre del día");
      assert.match(a.body, /gastaste \$7\.000/);
      assert.doesNotMatch(a.body, /1\.234/);
      assert.equal(a.url, "/boveda-financiera/hoy/");
      const b = de("https://push/b");
      assert.match(b.body, /gastaste \$1\.234/);
      assert.doesNotMatch(b.body, /7\.000/);
      // El dispositivo vencido (410) se da de baja, sólo el de su dueño.
      assert.deepEqual(borrados, [{ id: 2, user_id: "A" }]);

      // Sin riesgo, la alerta no manda nada.
      const alerta = await handler!(new Request("https://f", { method: "POST", body: JSON.stringify({ tipo: "alerta" }) }));
      assert.equal(((await alerta.json()) as { enviado: boolean }).enviado, false);
      assert.equal(enviados.length, 2);
    } finally {
      Date.now = dateNow;
      delete g.__sim;
      delete g.Deno;
    }
  });
});
