/**
 * The server's icon, for clients that show one beside a connection (MCP
 * 2025-11-25 `icons` on serverInfo).
 *
 * A data: URI rather than a link. The 2026-12 entry in the decision log skipped
 * icons because this server has no fixed public address to point one at — a
 * self-hosted instance is wherever its owner put it, and the handler would have
 * to work out its own URL on every request. The spec allows data: URIs, the
 * mark is 361 bytes of SVG, and it is only sent on `initialize` and
 * `server/discover`, so it costs nothing per tool call.
 *
 * The SVG is src/app/icon.svg, copied here because the production image does
 * not ship src/. tools/rules.test.mjs fails if the two drift apart.
 */
export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" rx="15" fill="#F4F5F6"/>
  <rect x="16" y="17" width="13" height="7" rx="1.5" fill="#191A1E"/>
  <rect x="16" y="28.5" width="22.5" height="7" rx="1.5" fill="#191A1E"/>
  <rect x="16" y="40" width="32" height="7" rx="1.5" fill="#191A1E"/>
</svg>
`;

export const SERVER_ICONS = [
  {
    src: `data:image/svg+xml;base64,${Buffer.from(ICON_SVG).toString("base64")}`,
    mimeType: "image/svg+xml",
    sizes: ["any"],
  },
];
