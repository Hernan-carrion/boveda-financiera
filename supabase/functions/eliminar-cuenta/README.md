# Deploy de `eliminar-cuenta`

Borra los datos y el usuario de quien la llama (botón "Eliminar mi cuenta" en
Configuración). Hay que desplegarla desde tu cuenta de Supabase:

1. Supabase → **Edge Functions** → **Create a new function** → nombre `eliminar-cuenta`.
2. Pegá el contenido de `index.ts` y hacé **Deploy**. Dejá **Verify JWT** activado.
3. No necesita secrets: `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los inyecta Supabase.

La identidad sale del token de la sesión, no de ningún parámetro.
