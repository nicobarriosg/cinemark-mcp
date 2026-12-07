// Empaqueta ui/app.js y genera src/ui.generated.js con:
//  - APP_JS: el código de la vista, que el Worker sirve en /ui/app-<hash>.js
//  - uiHtml(origin): el HTML liviano que Claude carga y que importa ese script.
// Correr con `npm run build:ui` cada vez que cambie algo en ui/.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const { outputFiles } = await build({
  entryPoints: ["ui/app.js"],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  write: false,
  legalComments: "none",
});

const js = outputFiles[0].text;
const hash = createHash("sha256").update(js).digest("hex").slice(0, 10);
const plantilla = await readFile("ui/index.html", "utf8");
const [antes, despues] = plantilla.split("<script>/*__APP_JS__*/</script>");
if (despues === undefined) throw new Error("ui/index.html no tiene el marcador del script");

// Versión de la vista completa (JS + HTML/CSS). Va en la URI ui:// para que Claude no use una copia vieja.
const version = createHash("sha256").update(js).update(plantilla).digest("hex").slice(0, 10);

await writeFile(
  "src/ui.generated.js",
  `// Archivo generado por build-ui.mjs. No editar a mano.
export const UI_VERSION = "${version}";
export const APP_JS_PATH = "/ui/app-${hash}.js";
export const APP_JS = ${JSON.stringify(js)};
const ANTES = ${JSON.stringify(antes)};
const DESPUES = ${JSON.stringify(despues)};
export const uiHtml = (origin) => ANTES + '<script type="module" src="' + origin + APP_JS_PATH + '"></script>' + DESPUES;
`
);
console.log(`vista ${version}: ${(js.length / 1024).toFixed(0)} KB de JS (app-${hash}.js), HTML ${((antes.length + despues.length) / 1024).toFixed(1)} KB`);
