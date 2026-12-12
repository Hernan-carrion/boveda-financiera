# Deploy de `send-alertas`

Manda por push dos avisos a tus dispositivos suscriptos (los mismos de
`send-recordatorios`):

- **Saldo en riesgo** (8:00 de Argentina): sólo si el saldo estimado del mes
  llega a negativo. Dice qué día y cuánto podés gastar por día de más.
- **Cierre del día** (21:00): lo que gastaste hoy y lo previsto que quedó sin
  cumplir (o te pregunta si hubo gastos que no cargaste).

Calcula con el mismo código que la app. `index.ts` es un **archivo generado**
(`npm run build:alertas`) con ese código empaquetado; un test avisa si quedó
desactualizado. Lo que se despliega es `index.ts`; `main.ts` es la fuente.

Los avisos se apagan por separado en **Configuración → Notificaciones push**
(se guardan en la tabla `configuracion`, no hace falta SQL).

## Requisitos
- Las notificaciones push ya andando: `send-recordatorios` desplegada y los
  secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_CONTACT_EMAIL`
  cargados (son del proyecto, esta función usa los mismos). Ver
  `../send-recordatorios/README.md`.
- La sincronización con la nube activa: el servidor lee tus datos de Supabase,
  así que los avisos reflejan lo último que subió la app.

## Deploy (Dashboard)
1. **Edge Functions → Deploy a new function → Via Editor**, nombre `send-alertas`.
2. Pegá todo el contenido de `index.ts` (esta carpeta) y **Deploy**.

## Cron (SQL Editor)
Reemplazá `<ANON_KEY>` por tu `NEXT_PUBLIC_SUPABASE_ANON_KEY`:

```sql
select cron.schedule(
  'send-alertas-saldo',
  '0 11 * * *', -- 11:00 UTC = 8:00 de Argentina
  $$
  select net.http_post(
    url := 'https://chrvjpjehfjyugbkxuki.supabase.co/functions/v1/send-alertas',
    headers := jsonb_build_object('Authorization', 'Bearer <ANON_KEY>', 'Content-Type', 'application/json'),
    body := '{"tipo":"alerta"}'::jsonb
  );
  $$
);

select cron.schedule(
  'send-alertas-cierre',
  '0 0 * * *', -- 00:00 UTC = 21:00 de Argentina
  $$
  select net.http_post(
    url := 'https://chrvjpjehfjyugbkxuki.supabase.co/functions/v1/send-alertas',
    headers := jsonb_build_object('Authorization', 'Bearer <ANON_KEY>', 'Content-Type', 'application/json'),
    body := '{"tipo":"cierre"}'::jsonb
  );
  $$
);
```

## Probarla ya
En **Edge Functions → send-alertas → Test**, con el cuerpo
`{"tipo":"cierre"}` (siempre manda algo) o `{"tipo":"alerta"}` (sólo manda si
hay riesgo; responde `"enviado": false` si no). Si responde 400, falta el
`tipo`; si responde 500, el campo `error` dice qué tabla falló.

## Proteger la función (recomendado)

La anon key es pública, así que con ella sola cualquiera podría disparar los
avisos. Cargá en **Edge Functions → Secrets** un `CRON_SECRET` (una clave larga
al azar, no la subas al repo) y agregá en el `headers` de cada cron:

```sql
'x-cron-secret', '<CRON_SECRET>'
```
