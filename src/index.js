// MCP de Cinemark Chile sobre Cloudflare Workers.
// Usa el SDK oficial de MCP (@modelcontextprotocol/server) con el handler sin estado de
// Cloudflare (agents/mcp/server), el mismo esquema que steam-mcp.

import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { cartelera, compararPrecios, funciones, listarCines, precios } from "./cinemark.js";
import { APP_JS, APP_JS_PATH, UI_VERSION, uiHtml } from "./ui.generated.js";

// La URI cambia con cada versión de la vista: Claude guarda la vista por URI.
const UI_URI = `ui://cinemark/pelicula-${UI_VERSION}.html`;
const ORIGEN_POR_DEFECTO = "https://cinemark-mcp.nicoabg.workers.dev";
let origen = ORIGEN_POR_DEFECTO; // se actualiza con la URL real en cada request

const readOnly = { readOnlyHint: true, openWorldHint: true, destructiveHint: false };

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
const fail = (e) => ({ content: [{ type: "text", text: String(e?.message ?? e) }], isError: true });
const safe = (fn) => async (args) => {
  try {
    return ok(await fn(args));
  } catch (e) {
    return fail(e);
  }
};

function createServer() {
  const server = new McpServer(
    { name: "cinemark-chile", version: "1.1.0" },
    {
      instructions:
        "Flujo típico: listar_cines → cartelera → funciones → precios. Precios en pesos chilenos (CLP); horas en hora de Chile.",
    }
  );

  server.registerTool(
    "listar_cines",
    {
      title: "Cinemark: cines",
      description: "Lista los cines Cinemark de Chile con su id, ciudad y dirección. El id se usa en las demás herramientas.",
      inputSchema: z.object({
        buscar: z.string().optional().describe("Filtra por nombre, ciudad o dirección (ej: 'Alto Las Condes', 'Viña')."),
      }),
      annotations: readOnly,
    },
    safe(listarCines)
  );

  server.registerTool(
    "cartelera",
    {
      title: "Cinemark: cartelera",
      description:
        "Películas en cartelera (todo Chile o de un cine). Devuelve el pelicula_id que pide 'funciones' y si la película tiene " +
        "restricción de distribuidora (restriccion=true: no aplican convenios ni la mayoría de los descuentos).",
      inputSchema: z.object({
        cine_id: z.number().int().optional().describe("Id del cine (de listar_cines)."),
        buscar: z.string().optional().describe("Filtra por título."),
      }),
      annotations: readOnly,
    },
    safe(cartelera)
  );

  server.registerTool(
    "funciones",
    {
      title: "Cinemark: funciones",
      description:
        "Horarios de una película en uno o varios cines, con butacas disponibles. Devuelve el sesion_id que pide 'precios'.",
      inputSchema: z.object({
        pelicula_id: z.string().min(1).describe("pelicula_id de 'cartelera'."),
        cine_ids: z.array(z.number().int()).min(1).max(25).describe("Ids de cines (de listar_cines)."),
        fecha: z.string().optional().describe("YYYY-MM-DD en hora de Chile, o 'hoy'. Sin ella trae todas las fechas."),
      }),
      annotations: readOnly,
    },
    safe(funciones)
  );

  server.registerTool(
    "precios",
    {
      title: "Cinemark: precios",
      description:
        "Precios de las entradas de una función, en pesos chilenos, con el cargo por servicio ya incluido. " +
        "Por defecto omite las promociones bancarias (ej. Banco Falabella); pídelas con incluir_promos solo si el usuario las quiere.",
      inputSchema: z.object({
        cine_id: z.number().int().describe("Id del cine."),
        sesion_id: z.union([z.string(), z.number()]).describe("sesion_id de 'funciones'."),
        incluir_promos: z.boolean().optional().describe("Incluir promociones bancarias. Por defecto no."),
      }),
      annotations: readOnly,
    },
    safe((args) => precios(args, env.SALES_CHANNEL_TOKEN || "WWW"))
  );

  const favoritos = () => String(env.CINES_FAVORITOS ?? "").split(",").map((x) => Number(x.trim())).filter(Boolean);
  const NOTA_PRECIOS = "Los precios NO incluyen el cargo por servicio de la compra online (cargo_servicio, ~$700 por entrada). Muéstralos así, sin sumarlo.";
  // Para el modelo: versión compacta (sin ids internos de sesión).
  const compacto = (data) => ({
    nota_precios: NOTA_PRECIOS,
    ...data,
    filas: data.filas.map(({ horarios, ...f }) => ({ ...f, horarios: horarios.map((h) => `${h.hora} ${h.idioma ?? ""}`.trim()) })),
  });

  registerAppResource(
    server,
    "Película en mis cines",
    UI_URI,
    { description: "Afiche, restricción y funciones con precio por día en los cines favoritos." },
    async () => ({
      contents: [
        {
          uri: UI_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: uiHtml(origen),
          _meta: {
            ui: {
              // assets.claude.ai: la fuente de Claude (Anthropic Sans) que inyecta applyHostFonts.
              csp: { resourceDomains: [origen, "https://cdn.cinemark.cl", "https://assets.claude.ai"] },
              prefersBorder: false,
            },
          },
        },
      ],
    })
  );

  // Herramienta principal y visual: una película en los cines favoritos.
  registerAppTool(
    server,
    "ver_pelicula",
    {
      title: "Cinemark: horarios y precios",
      description:
        "Herramienta principal. Muestra una tarjeta visual con los horarios y el precio de UNA película en los cines habituales del " +
        "usuario (Mallplaza Oeste y Mid Mall Maipú), para toda la semana publicada (hasta el miércoles) o un día puntual. " +
        "Úsala siempre que el usuario pregunte por horarios o precios de una película sin pedir otros cines. " +
        "La tarjeta ya muestra todo: responde con 1 o 2 frases como máximo (por ejemplo el día y cine más barato) y menciona si la " +
        "película tiene restricción de distribuidora. No repitas los horarios. No menciones promociones bancarias salvo que las pida.",
      inputSchema: z.object({
        pelicula: z.string().min(1).describe("Título (o parte) o pelicula_id. Ej: 'Duna', 'Spider-Man'."),
        cine: z.string().optional().describe("Solo si el usuario pide UN cine (ej: 'Maipú', 'Oeste'). Sin él: los dos cines habituales."),
        fecha: z.string().optional().describe("'semana' (por defecto), 'hoy', 'mañana' o YYYY-MM-DD."),
        formato: z.string().optional().describe("Por defecto solo '2D' normal. Otro formato ('XD', 'IMAX', 'DBOX'…) o 'todos' solo si el usuario lo pide."),
      }),
      annotations: readOnly,
      _meta: { ui: { resourceUri: UI_URI } },
    },
    async ({ cine, ...args }) => {
      try {
        let cine_ids = favoritos();
        if (cine) {
          // Un cine: primero entre los habituales; si no está, en todo Chile.
          const todos = await listarCines({ buscar: cine });
          const fav = todos.filter((c) => cine_ids.includes(c.id));
          const elegido = (fav.length ? fav : todos)[0];
          if (!elegido) throw new Error(`No encontré un cine Cinemark que coincida con "${cine}".`);
          cine_ids = [elegido.id];
        }
        const data = await compararPrecios({ ...args, cine_ids }, env.SALES_CHANNEL_TOKEN || "WWW");
        return { content: [{ type: "text", text: JSON.stringify(compacto(data)) }], structuredContent: data };
      } catch (e) {
        return fail(e);
      }
    }
  );

  // Consultas grandes (otros cines, ciudades, comparaciones): solo texto, sin tarjeta.
  server.registerTool(
    "comparar_precios",
    {
      title: "Cinemark: comparar precios (texto)",
      description:
        "Solo para consultas grandes: otros cines, otra ciudad, muchos cines o comparaciones amplias. Devuelve datos para responder " +
        "en TEXTO (sin tarjeta visual); resume en una lista o tabla corta. Para una película en los cines habituales usa 'ver_pelicula'. " +
        "Menciona si la película tiene restricción de distribuidora. No menciones promociones bancarias salvo que las pida (incluir_promos).",
      inputSchema: z.object({
        pelicula: z.string().min(1).describe("Título (o parte) o pelicula_id."),
        ciudad: z.string().optional().describe("Ciudad o parte del nombre del cine (ej: 'Santiago', 'Viña'). Sin ella ni cine_ids: los cines favoritos."),
        cine_ids: z.array(z.number().int()).max(25).optional().describe("Ids de cines específicos; reemplaza a 'ciudad'."),
        fecha: z.string().optional().describe("'semana' (por defecto), 'hoy', 'mañana' o YYYY-MM-DD."),
        formato: z.string().optional().describe("Por defecto solo '2D' normal; otro o 'todos' solo si el usuario lo pide."),
        incluir_promos: z.boolean().optional().describe("Incluir promociones bancarias (ej. Banco Falabella). Solo si el usuario las pide."),
      }),
      annotations: readOnly,
    },
    async (args) => {
      try {
        const usarFavoritos = !args.ciudad && !args.cine_ids?.length;
        const data = await compararPrecios(usarFavoritos ? { ...args, cine_ids: favoritos() } : args, env.SALES_CHANNEL_TOKEN || "WWW");
        return { content: [{ type: "text", text: JSON.stringify(compacto(data)) }] };
      } catch (e) {
        return fail(e);
      }
    }
  );

  return server;
}

const mcp = createMcpHandler(createServer, { route: "/mcp" });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    origen = url.origin;
    if (url.pathname === APP_JS_PATH) {
      return new Response(APP_JS, {
        headers: {
          "content-type": "text/javascript; charset=utf-8",
          "access-control-allow-origin": "*",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/") {
      return Response.json({
        nombre: "cinemark-chile",
        mcp: `${url.origin}/mcp`,
        herramientas: ["listar_cines", "cartelera", "funciones", "precios", "ver_pelicula", "comparar_precios"],
      });
    }
    return mcp(request, env, ctx);
  },
};
