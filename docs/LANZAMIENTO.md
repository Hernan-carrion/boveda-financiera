# Antes de invitar gente (paso 5)

## Supabase
- [ ] Correr `supabase_multiusuario.sql` y `supabase_multiusuario_prueba.sql` (sin errores).
- [ ] Authentication → URL Configuration: Site URL y Redirect URLs con `.../boveda-financiera/acceso/`.
- [ ] Authentication → Providers → Email: registro activo, "Confirm email" activo, contraseña mínima 8.
- [ ] Authentication → SMTP propio (el de Supabase sirve sólo para pruebas).
- [ ] Desplegar las Edge Functions `eliminar-cuenta`, `send-alertas` y `send-recordatorios` (las versiones actuales).
- [ ] Authentication → Rate Limits: revisar los topes.

## GitHub
- [ ] Settings → Secrets and variables → Actions → **Variables**: `NEXT_PUBLIC_RESPONSABLE` (tu nombre o razón
      social) y `NEXT_PUBLIC_CONTACTO` (un email de contacto; va a ser público). Después volver a correr el deploy.

## Legal (hacelo revisar por un profesional)
- [ ] Leer `/legal/privacidad/` y `/legal/terminos/`: son un borrador, no asesoramiento legal.
- [ ] Ver si corresponde inscribir la base de datos en la AAIP (Ley 25.326, art. 21).
- [ ] Si vas a **cobrar**: defensa del consumidor (botón de arrepentimiento y botón de baja visibles,
      Disposición 954/2025), facturación e impuestos.

## Costos
- [ ] Plan gratuito de Supabase: puede pausar el proyecto por inactividad y tiene límites. Para clientes que pagan,
      conviene el plan Pro (desde USD 25 por mes). Verificar precios en https://supabase.com/pricing

## Prueba final
- [ ] Con dos cuentas de prueba: registrarse, confirmar el correo, cargar datos en cada una y comprobar que no se
      ven entre sí; recuperar contraseña; eliminar una cuenta; probar el aviso `{"tipo":"cierre"}`.
