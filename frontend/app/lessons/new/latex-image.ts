import { liteAdaptor } from "@mathjax/src/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "@mathjax/src/js/handlers/html.js";
import { TeX } from "@mathjax/src/js/input/tex.js";
import "@mathjax/src/js/input/tex/ams/AmsConfiguration.js";
import { mathjax } from "@mathjax/src/js/mathjax.js";
import { SVG } from "@mathjax/src/js/output/svg.js";

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const mathDocument = mathjax.document("", {
  InputJax: new TeX({
    packages: ["base", "ams"],
    maxTemplateSubtitutions: 500,
    formatError: (_jax: unknown, error: unknown) => {
      throw error;
    },
  }),
  OutputJax: new SVG({ fontCache: "none" }),
});

export async function renderLatex(value: string, size: number, color: string) {
  const formula = await mathDocument.convertPromise(value, { display: false });
  const [svg] = adaptor.tags(formula, "svg");
  if (!svg) throw new Error("Could not render the formula.");
  const [, , width, height] = adaptor
    .getAttribute(svg, "viewBox")
    .split(/\s+/)
    .map(Number);
  const pixelWidth = Math.ceil((width * size) / 1000);
  const pixelHeight = Math.ceil((height * size) / 1000);
  if (!(
    pixelWidth > 0 &&
    pixelWidth <= 2048 &&
    pixelHeight > 0 &&
    pixelHeight <= 2048
  )) {
    throw new Error("The formula is too large to draw.");
  }
  adaptor.setAttribute(svg, "width", pixelWidth);
  adaptor.setAttribute(svg, "height", pixelHeight);
  adaptor.setStyle(svg, "color", color);

  const url = URL.createObjectURL(
    new Blob([adaptor.outerHTML(svg)], { type: "image/svg+xml" }),
  );
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}
