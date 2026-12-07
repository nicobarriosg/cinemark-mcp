# cinemark-mcp

Servidor MCP para consultar cartelera, funciones y precios de **Cinemark Chile**, desplegado en Cloudflare Workers. No necesita iniciar sesión: usa la misma API pública (`bff.cinemark.cl`) que el sitio web en modo invitado.

## Herramientas

| Herramienta | Qué hace |
|---|---|
| `listar_cines` | Cines con id, ciudad y dirección (filtro opcional `buscar`) |
| `cartelera` | Películas en cartelera, de todo Chile o de un `cine_id`, con `restriccion` (etiqueta RESTRICCIÓN de la distribuidora) |
| `funciones` | Horarios de una película en uno o varios cines, con butacas disponibles |
| `precios` | Precios de las entradas de una función, en pesos (total, sin cargo y cargo por servicio) |
| `ver_pelicula` | **Principal.** Una película en los cines favoritos (`CINES_FAVORITOS`): tarjeta con el afiche, si tiene restricción y el precio con las funciones por día. Con `cine` muestra un solo cine y el botón Comprar. Solo 2D por defecto |
| `comparar_precios` | Consultas grandes (otros cines, ciudades, comparaciones). Solo texto, sin tarjeta |

Flujo típico: `listar_cines` → `cartelera` → `funciones` → `precios`.

## Configuración

No necesita configuración. `precios` usa el canal de venta web `WWW` (el mismo que cinemark.cl); se puede cambiar con la variable `SALES_CHANNEL_TOKEN` si Cinemark lo modifica.

## Uso

- Estado: `https://<worker>.workers.dev/`
- Endpoint MCP (Streamable HTTP, SDK oficial vía `agents/mcp/server`): `https://<worker>.workers.dev/mcp`

En Claude: **Configuración → Conectores → Agregar conector personalizado** y pegar la URL de `/mcp`.

## Interfaz (MCP App)

`ver_pelicula` se muestra en Claude como una tarjeta con el estilo nativo de Claude. El código está en `ui/` y se empaqueta en `src/ui.generated.js` (se sube al repo para que Cloudflare no tenga que compilarlo). El Worker sirve el JS en `/ui/app-<hash>.js` y el recurso `ui://` es solo un HTML liviano que lo importa. Si cambias algo en `ui/`:

```
npm install
npm run build:ui
```

## Notas

- Es una API no oficial: si Cinemark cambia su web, puede dejar de funcionar.
- El endpoint es público; cualquiera con la URL puede usarlo.
