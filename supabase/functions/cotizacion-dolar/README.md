# Deploy de `cotizacion-dolar`

Trae la cotización del dólar (compra y venta) de
[dolarsanjuan.com](https://www.dolarsanjuan.com/) para que la app la use sola.
Hace falta porque esa web no tiene API ni deja que el navegador la lea directo
(CORS). **No usa secrets**: es un dato público.

El deploy hay que hacerlo desde tu cuenta de Supabase.

## Opción A — Dashboard de Supabase (sin instalar nada)

1. [supabase.com/dashboard](https://supabase.com/dashboard) → tu proyecto → **Edge Functions** → **Create a new function**.
2. Nombre: `cotizacion-dolar`.
3. Pegá el contenido completo de `index.ts` (este mismo folder) en el editor.
4. **Deploy**.
5. Probala con el botón **Test**: tiene que devolver algo como
   `{"fuente":"dolarsanjuan.com","dolar":{"compra":1610,"venta":1680},...}`.

## Opción B — Supabase CLI

```bash
supabase functions deploy cotizacion-dolar
```

## Cómo la usa la app

- Al abrir la app (como mucho cada 30 minutos) y con el botón **Actualizar ahora** de
  Configuración → Cotización del dólar, guarda el valor de **venta** como la cotización de la app.
- Si la función no está desplegada, no hay conexión o la web cambió de formato, la app sigue con
  la última cotización guardada y lo avisa en Configuración.
