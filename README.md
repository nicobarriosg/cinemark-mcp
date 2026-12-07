# cinemark-mcp

Servidor MCP para consultar cartelera, funciones y precios de **Cinemark Chile**, desplegado en Cloudflare Workers. No necesita iniciar sesión: usa la misma API pública (`bff.cinemark.cl`) que el sitio web en modo invitado.

## Herramientas

| Herramienta | Qué hace |
|---|---|
| `listar_cines` | Cines con id, ciudad y dirección (filtro opcional `buscar`) |
| `cartelera` | Películas en cartelera, de todo Chile o de un `cine_id`, con `restriccion` (etiqueta RESTRICCIÓN de la distribuidora) |
| `funciones` | Horarios de una película en uno o varios cines, con butacas disponibles |
| `precios` | Precios de las entradas de una función, en pesos (total, sin cargo y cargo por servicio) |
| `comparar_precios` | Película → precios y horarios de toda la semana publicada (hasta el miércoles) en los cines favoritos (`CINES_FAVORITOS` en wrangler.toml), o en otra ciudad/cines/fecha si se pide. Tarjeta visual con la semana completa (días como columnas). Por defecto solo 2D (`formato: "todos"` para ver todo). Promos bancarias solo con `incluir_promos` |

Flujo típico: `listar_cines` → `cartelera` → `funciones` → `precios`.

## Configuración

No necesita configuración. `precios` usa el canal de venta web `WWW` (el mismo que cinemark.cl); se puede cambiar con la variable `SALES_CHANNEL_TOKEN` si Cinemark lo modifica.

## Uso

- Estado: `https://<worker>.workers.dev/`
- Endpoint MCP (Streamable HTTP, SDK oficial vía `agents/mcp/server`): `https://<worker>.workers.dev/mcp`

En Claude: **Configuración → Conectores → Agregar conector personalizado** y pegar la URL de `/mcp`.

## Interfaz (MCP App)

`comparar_precios` se muestra en Claude como una tarjeta interactiva. El código está en `ui/` y se empaqueta en `src/ui.generated.js` (se sube al repo para que Cloudflare no tenga que compilarlo). El Worker sirve el JS en `/ui/app-<hash>.js` y el recurso `ui://` es solo un HTML liviano que lo importa. Si cambias algo en `ui/`:

```
npm install
npm run build:ui
```

## Notas

- Es una API no oficial: si Cinemark cambia su web, puede dejar de funcionar.
- El endpoint es público; cualquiera con la URL puede usarlo.
