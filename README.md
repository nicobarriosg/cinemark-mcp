# cinemark-mcp

Servidor MCP para consultar cartelera, funciones y precios de **Cinemark Chile**, desplegado en Cloudflare Workers. No necesita iniciar sesión: usa la misma API pública (`bff.cinemark.cl`) que el sitio web en modo invitado.

## Herramientas

| Herramienta | Qué hace |
|---|---|
| `listar_cines` | Cines con id, ciudad y dirección (filtro opcional `buscar`) |
| `cartelera` | Películas en cartelera, de todo Chile o de un `cine_id` |
| `funciones` | Horarios de una película en uno o varios cines, con butacas disponibles |
| `precios` | Precios de las entradas de una función, en pesos (total, sin cargo y cargo por servicio) |

Flujo típico: `listar_cines` → `cartelera` → `funciones` → `precios`.

## Configuración

`precios` necesita la variable `SALES_CHANNEL_TOKEN`: el código de 3 letras que cinemark.cl manda en la llamada a `/api/get-prices` (se ve en DevTools → Network al llegar a "Elija sus entradas").

En Cloudflare: Worker → **Settings → Variables and Secrets → Add** → tipo *Text*, nombre `SALES_CHANNEL_TOKEN`. `keep_vars = true` en `wrangler.toml` hace que no se borre en cada deploy.

## Uso

- Estado: `https://<worker>.workers.dev/`
- Endpoint MCP (Streamable HTTP): `https://<worker>.workers.dev/mcp`

En Claude: **Configuración → Conectores → Agregar conector personalizado** y pegar la URL de `/mcp`.

## Notas

- Es una API no oficial: si Cinemark cambia su web, puede dejar de funcionar.
- El endpoint es público; cualquiera con la URL puede usarlo.
