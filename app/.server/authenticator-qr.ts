// Auth JS wraps raw SVG in a data URL without escaping SVG color references.
export function authenticatorImage(image: string | undefined) {
  const svg = (image ?? "").replace(/^data:image\/svg\+xml[^,]*,/i, "");
  return svg.trimStart().startsWith("<")
    ? "data:image/svg+xml;base64," + Buffer.from(svg, "utf8").toString("base64")
    : null;
}
