/**
 * A one-click way into the Claude app on the computer Hired itself runs on.
 *
 * "Add to Claude" makes a custom connector, and Anthropic's servers call a
 * connector from the outside, so it can never reach http://localhost:3000. For
 * somebody running a copy at home that was a dead end one step after a good
 * install. An MCP bundle (.mcpb) is a zip Claude installs with one press and
 * runs on the person's own machine, with the Node that ships inside Claude, so
 * there is nothing else to install and no public address to set up.
 *
 * The bundle is a relay: one line of JSON in, one POST out, the answer back.
 * It holds the connection URL, which makes the file as private as the URL.
 *
 * Manifest format: github.com/modelcontextprotocol/mcpb. No imports, so the
 * pure-rules check can build one and run it.
 */

/** Whether an assistant in somebody's cloud has no way to call this address. */
export function onlyReachableNearby(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  // Every public door this app documents is https, and Claude and ChatGPT
  // refuse anything else, so plain http is "at home" whatever the name is.
  if (parsed.protocol === "http:") return true;
  const host = parsed.hostname;
  return host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host === "127.0.0.1";
}

const MANIFEST = {
  manifest_version: "0.3",
  name: "hired",
  display_name: "Hired",
  version: "1.0.0",
  description: "Your career record, resumes and job search, on your own computer.",
  author: { name: "Shifu Labs", url: "https://hired.tools" },
  homepage: "https://hired.tools",
  documentation: "https://docs.hired.tools/connect",
  icon: "icon.png",
  server: {
    type: "node",
    entry_point: "server.js",
    mcp_config: { command: "node", args: ["${__dirname}/server.js"] },
  },
  tools_generated: true,
  prompts_generated: true,
  compatibility: { platforms: ["darwin", "win32"] },
  license: "AGPL-3.0",
};

/**
 * The relay. The Streamable HTTP transport is stateless on our side, so it
 * keeps nothing but the negotiated protocol version. Answers leave through one
 * console.log each, because stdout is the protocol and a stray line breaks it.
 */
export function relaySource(url: string): string {
  return `const URL_ = ${JSON.stringify(url)};
const PROTOCOL = "io.modelcontextprotocol/protocolVersion";
let version;

async function relay(line) {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  const params = message.params || {};
  const modern = params._meta && params._meta[PROTOCOL];
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  if (modern) {
    headers["Mcp-Method"] = message.method;
    const name = params.name || params.uri;
    if (name) headers["Mcp-Name"] = name;
  }
  if (modern || version) headers["MCP-Protocol-Version"] = modern || version;
  try {
    const response = await fetch(URL_, { method: "POST", headers, body: line });
    const text = (await response.text()).trim();
    if (!text) {
      if (message.id !== undefined && !response.ok) throw new Error("HTTP " + response.status);
      return;
    }
    const reply = JSON.parse(text);
    if (message.method === "initialize" && reply.result) version = reply.result.protocolVersion;
    if (message.id !== undefined) console.log(JSON.stringify(reply));
  } catch (error) {
    if (message.id === undefined) return;
    console.log(JSON.stringify({
      jsonrpc: "2.0",
      id: message.id,
      error: {
        code: -32000,
        message: "Hired isn't answering at " + new URL(URL_).origin + ". Check that Docker is open and Hired is running. (" + error.message + ")",
      },
    }));
  }
}

require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.trim()) relay(line);
});
`;
}

function crc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** A zip with nothing compressed: three small files don't justify a dependency. */
function zip(files: { name: string; bytes: Uint8Array }[]): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const { name, bytes } of files) {
    const label = Buffer.from(name);
    // Version, flags, method, time, date (1 Jan 2026), then checksum and sizes.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(((2026 - 1980) << 9) | (1 << 5) | 1, 8);
    shared.writeUInt32LE(crc32(bytes), 10);
    shared.writeUInt32LE(bytes.length, 14);
    shared.writeUInt32LE(bytes.length, 18);
    shared.writeUInt16LE(label.length, 22);
    const head = Buffer.concat([Buffer.from("PK\x03\x04"), shared, label]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    local.push(head, Buffer.from(bytes));
    central.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00"), shared, tail, label]));
    offset += head.length + bytes.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

export function desktopBundle(url: string, icon: Uint8Array): Buffer {
  return zip([
    { name: "manifest.json", bytes: Buffer.from(JSON.stringify(MANIFEST, null, 2)) },
    { name: "server.js", bytes: Buffer.from(relaySource(url)) },
    { name: "icon.png", bytes: icon },
  ]);
}
