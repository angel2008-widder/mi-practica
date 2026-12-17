# Activar sincronización entre dispositivos

La app móvil funciona sin cuenta y guarda los registros en el dispositivo. Para sincronizarlos entre el móvil y otros dispositivos, configura un proyecto de Supabase:

1. Crea una cuenta en [supabase.com](https://supabase.com/) y un proyecto nuevo.
2. En **SQL Editor**, crea una consulta y ejecuta el contenido de `supabase-schema.sql`.
3. En **Project Settings → API**, copia la **Project URL** y la clave pública **anon / publishable**.
4. Pega esos dos valores en ambos archivos `supabase-config.js` (en la carpeta principal y en `app-movil`), en los campos `url` y `anonKey`.
5. Publica la página y la carpeta `app-movil` en una URL HTTPS. En Supabase, abre **Authentication → URL Configuration**, configura esa dirección como **Site URL** y agrégala a **Redirect URLs**. GitHub Pages para un repositorio privado depende del plan y la configuración de la cuenta.
6. Abre la app desde esa dirección. En Android usa **Instalar aplicación** o **Añadir a pantalla de inicio** en el menú del navegador. En iPhone, usa **Compartir → Añadir a pantalla de inicio** en Safari.
7. Regístrate desde la página principal o desde la app móvil y usa el mismo correo y contraseña en cada dispositivo. Si Supabase solicita confirmar el correo, abre el mensaje de confirmación antes de iniciar sesión.

La sesión iniciada en la PWA también permite sincronizar la página principal cuando ambas se abren desde el mismo sitio HTTPS. La clave `anon`/`publishable` está diseñada para usarse en el cliente y las políticas RLS del esquema limitan cada sesión a sus propios registros. **Nunca copies una clave `service_role` o `secret` a `supabase-config.js` ni al navegador.**

Sin una URL y clave de proyecto válidas, la app sigue funcionando localmente, pero no sincroniza.
