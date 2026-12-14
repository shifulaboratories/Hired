/**
 * The two faces, served from files in this directory by next/font/local.
 *
 * Inter was named in the token file for months and never actually loaded, so
 * every screen was rendering in whatever the system had. The type sizes here
 * are tuned to Inter's metrics — 11px metadata, 12.5px rows, 26px stat numbers —
 * so loading it is a correction rather than a change of direction.
 *
 * JetBrains Mono carries the metadata: eyebrows, tool names, connection URLs,
 * counts and dates. That is where the distinctiveness lives, which is why there
 * is no display face — a third font would have to earn its download on the
 * marketing page alone and it doesn't.
 *
 * Why local files and not next/font/google: the Google loader fetches the CSS at
 * build time, and on 2026-12-04 Railway's build died inside it ("Cannot read
 * properties of null (reading '1')") with no change to this file. A build that
 * needs Google to answer is a build a self-hoster can't trust. Both files are the
 * latin subset Google serves, variable (Inter: opsz 14–32, wght 100–900;
 * JetBrains Mono: wght 400–800), and both are under the SIL Open Font License.
 */
import localFont from "next/font/local";

export const inter = localFont({
  src: "./fonts/inter-latin.woff2",
  variable: "--font-inter",
  display: "swap",
  weight: "100 900",
  style: "normal",
});

export const mono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  variable: "--font-jetbrains",
  display: "swap",
  weight: "400 800",
  style: "normal",
  // The metric-matched fallback next/font generates is Arial, which is the wrong
  // shape for a monospace face; fall back to the system's own monospace instead.
  adjustFontFallback: false,
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
});
