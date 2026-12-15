# Depof Ai Bridge

Quisiera a mi web llamado depof hacer aparte una web donde pueda conseguir un mcp real y conéctalo a las IA para depof. Revisar los archivos de diseño e interfaz de depof del repositorio (no depof mcp) y copiales y haz depof mcp real.

Contexto (hechos verificados):
- depof es una web en vivo en https://depof.lovable.app. Su código está en el repo público de GitHub samluar2026-bit/depof. Allí la gente entra solo con su nombre (se guarda en localStorage, sin cuentas), crea "espacios" con archivos y carpetas, ve una vista previa y lo publica en /p/<dominio>.
- La base de datos de depof es Supabase. Su URL y su clave publicable están en el repo público: archivo `.env.production` (VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY). Léelas de ahí y guárdalas como secretos o config del servidor.
- Tablas (las políticas RLS están abiertas a anon por decisión del usuario):
  - spaces(id uuid, name text, owner_name text, created_at, domain text unique)
  - files(id uuid, space_id uuid, path text, is_folder bool, content text, updated_at, versions jsonb, version_initialized bool, unique(space_id, path))
  - members(id, space_id, user_name, status 'pending'/…, created_at)
  - RPC public.save_file_version(p_file_id uuid, p_space_id uuid, p_content text), ejecutable por anon. Guarda el historial de versiones al editar.
- Existe un repo samluar2026-bit/Depof.mcp con un servidor MCP en Node/Express que nunca se publicó. Sirve como referencia de las herramientas: list_spaces, get_space, list_files, read_file, edit_file (vía save_file_version), create_file y delete_file (exige confirm_path igual a path). Valida las rutas (sin absolutas ni ".."), limita el contenido a 1 MB y pide un token Bearer. No copies su diseño: la interfaz se copia de depof.

Locked:
- La interfaz copia el diseño de depof (repo samluar2026-bit/depof, src/styles.css y src/routes/index.tsx), porque el usuario pidió "copiales". Solo modo oscuro, con tokens oklch:
  - background oklch(0.17 0.02 260), foreground oklch(0.95 0.01 260)
  - card y popover oklch(0.2 0.02 260)
  - primary (verde neón) oklch(0.82 0.17 150), primary-foreground oklch(0.18 0.03 150)
  - secondary oklch(0.26 0.02 260), muted oklch(0.24 0.02 260), muted-foreground oklch(0.68 0.02 260)
  - accent oklch(0.3 0.06 150), destructive oklch(0.65 0.22 25)
  - border oklch(0.3 0.02 260), input oklch(0.22 0.02 260), ring = primary
  - radius 0.5rem
- Tipografía de sistema. El logo es el texto "depof" en font-mono, negrita y color primary. Aquí será "depof mcp" o "depof" más una etiqueta "MCP".
- Componentes como en depof:
  - Header: flex justify-between, border-b, px-6 py-4, logo a la izquierda; a la derecha "Hola, {nombre}" en muted y el botón "Salir" (rounded-md border px-3 py-1).
  - Contenido en main con mx-auto max-w-4xl p-6.
  - Tarjetas rounded-lg border bg-card p-4 con hover:border-primary. Inputs rounded-md border bg-input px-3 py-2. Botón principal rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground.
  - Pantalla de entrada: tarjeta centrada max-w-sm, título "depof" font-mono text-4xl, "Escribe tu nombre para entrar.", input "Tu nombre" y botón "Entrar".
- Entrada solo con nombre, igual que depof ("sin nada de lovable ni nada solo te pide un nombre").
- Textos en español.
- Debe ser un MCP real: un endpoint remoto /mcp (Streamable HTTP) publicado y funcionando, que lea y edite los espacios reales de depof en su base de datos. Debe poder conectarse a Claude, ChatGPT y Cursor.

Open:
- Arquitectura del servidor MCP en este proyecto, autenticación por token o OAuth según lo que necesiten los clientes de IA, almacenamiento de tokens y cómo se limita cada token a los espacios del usuario. Ten en cuenta que en depof la propiedad es solo owner_name, sin cuentas.
- Página para conseguir el MCP: elegir los espacios, generar y revocar el token, ver la URL del MCP e instrucciones para conectarlo en Claude, ChatGPT y Cursor, con botones de copiar.
- Estados vacíos, de carga y de error; accesibilidad; diseño móvil.

Construye una app real que funcione, no un prototipo clicable.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://depof-ai-bridge.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/995175e3-f0f0-4497-9c22-3125cbbc5295).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
