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
const UI_URI = `ui://cinemark/comparar-precios-${UI_VERSION}.html`;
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

  registerAppResource(
    server,
    "Comparador de precios Cinemark",
    UI_URI,
    { description: "Tabla de funciones y precios por cine, ordenada del más barato al más caro." },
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

  registerAppTool(
    server,
    "comparar_precios",
    {
      title: "Cinemark: comparar precios",
      description:
        "Compara en una sola llamada los precios y horarios de una película. Por defecto revisa los cines favoritos del usuario " +
        "(Mallplaza Oeste y Mid Mall Maipú) y TODA la semana publicada (Cinemark publica hasta el miércoles; el precio cambia según el día). " +
        "Usa 'ciudad' o 'cine_ids' solo si el usuario pide otros cines, y 'fecha' solo si pide un día puntual. " +
        "Usa esta herramienta para preguntas como '¿dónde está más barato ver X hoy en Santiago?'. Muestra una tarjeta visual ordenada por precio; " +
        "no repitas la tabla completa en tu respuesta, resume lo importante (el más barato, diferencias de formato) y menciona siempre si la " +
        "película tiene restricción de distribuidora (pelicula.restriccion), porque con restricción no aplican convenios ni la mayoría de los descuentos. " +
        "No menciones promociones bancarias salvo que el usuario las pida (incluir_promos).",
      inputSchema: z.object({
        pelicula: z.string().min(1).describe("Título (o parte) o pelicula_id. Ej: 'Duna', 'Spider-Man'."),
        ciudad: z.string().optional().describe("Ciudad o parte del nombre del cine (ej: 'Santiago', 'Viña'). Sin ella ni cine_ids: los cines favoritos."),
        cine_ids: z.array(z.number().int()).max(25).optional().describe("Ids de cines específicos; reemplaza a 'ciudad'."),
        fecha: z.string().optional().describe("'semana' (por defecto), 'hoy', 'mañana' o YYYY-MM-DD. Nunca muestra funciones que ya empezaron."),
        formato: z.string().optional().describe("Por defecto solo '2D' normal. Usa otro ('XD', 'IMAX', 'DBOX', '4D', 'PREMIER'…) o 'todos' solo si el usuario lo pide."),
        incluir_promos: z.boolean().optional().describe("Incluir promociones bancarias (ej. Banco Falabella). Por defecto no; solo si el usuario las pide."),
      }),
      annotations: readOnly,
      _meta: { ui: { resourceUri: UI_URI } },
    },
    async (args) => {
      try {
        const favoritos = String(env.CINES_FAVORITOS ?? "").split(",").map((x) => Number(x.trim())).filter(Boolean);
        const usarFavoritos = !args.ciudad && !args.cine_ids?.length && favoritos.length > 0;
        const data = await compararPrecios(
          usarFavoritos ? { ...args, cine_ids: favoritos } : args,
          env.SALES_CHANNEL_TOKEN || "WWW"
        );
        // Para el modelo: versión compacta (sin ids internos de sesión).
        const resumen = {
          nota_precios: "Los precios NO incluyen el cargo por servicio de la compra online (cargo_servicio, ~$700 por entrada). Muéstralos así, sin sumarlo.",
          ...data,
          filas: data.filas.map(({ horarios, ...f }) => ({ ...f, horarios: horarios.map((h) => `${h.hora} ${h.idioma ?? ""}`.trim()) })),
        };
        return { content: [{ type: "text", text: JSON.stringify(resumen) }], structuredContent: data };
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
        herramientas: ["listar_cines", "cartelera", "funciones", "precios", "comparar_precios"],
      });
    }
    return mcp(request, env, ctx);
  },
};
