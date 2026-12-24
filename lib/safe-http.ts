import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

const blocked = new net.BlockList();
for (const [address, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const)
  blocked.addSubnet(address, bits, "ipv4");
for (const [address, bits] of [["::", 128], ["::1", 128], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const)
  blocked.addSubnet(address, bits, "ipv6");

const isPrivate = (address: string) => {
  const inner = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  return inner ? blocked.check(inner, "ipv4") : blocked.check(address, net.isIPv6(address) ? "ipv6" : "ipv4");
};

/** Test apps are saved as a path on our own site. */
export const fullAddress = (value: string) => (value.startsWith("/") ? new URL(value, process.env.APP_URL).toString() : value);

/** Our own address is always fine: the test apps live there. */
const isOurs = (url: URL) => !!process.env.APP_URL && url.origin === new URL(process.env.APP_URL).origin;

/**
 * Anyone can type an address into Connections, so without this a stranger could
 * make our server call machines inside our own network. Returns what's wrong, or undefined.
 */
export function problemWithUrl(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "That isn’t a full web address. It should start with https://";
  }
  if (isOurs(url)) return undefined;
  if (url.protocol !== "https:") return "The address must start with https://";
  if (url.username || url.password) return "Leave the user name and password out of the address.";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) ? isPrivate(host) : host === "localhost" || !host.includes(".")) return "That address is private, so we can’t reach it from here.";
  return undefined;
}

export type Reply =
  | { kind: "answered"; status: number; body: string; ms: number }
  | { kind: "never-reached"; why: string; ms: number } // nothing was delivered, safe to try again
  | { kind: "no-answer"; why: string; ms: number }; // it may have been delivered, we can't tell

/** The name is checked again at the moment of connecting, so a name can't change its mind in between. */
const guardedLookup: net.LookupFunction = (host, options, done) =>
  dns.lookup(host, { ...options, all: true }, (error, found) => {
    const list = found as unknown as dns.LookupAddress[];
    if (error) return done(error, "", 4);
    if (list.some((a) => isPrivate(a.address))) return done(new Error("private address"), "", 4);
    if (options.all) return (done as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    done(null, list[0]!.address, list[0]!.family);
  });

export function send(to: string, init: { method: "GET" | "POST"; headers?: Record<string, string>; body?: string; timeoutMs: number }): Promise<Reply> {
  const address = fullAddress(to);
  const start = performance.now();
  const ms = () => Math.round(performance.now() - start);
  const problem = problemWithUrl(address);
  if (problem) return Promise.resolve({ kind: "never-reached", why: problem, ms: 0 });

  const url = new URL(address);
  return new Promise((resolve) => {
    let handedOver = false; // true once the whole message has left us
    let settled = false;
    const finish = (reply: Reply) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(reply);
      request.destroy();
    };
    const body = init.body === undefined ? undefined : Buffer.from(init.body, "utf8");
    const request = (url.protocol === "https:" ? https : http).request(url, {
      method: init.method,
      headers: { ...init.headers, ...(body ? { "content-length": String(body.length) } : {}) },
      ...(isOurs(url) ? {} : { lookup: guardedLookup }),
    });
    const timer = setTimeout(
      () => finish({ kind: handedOver ? "no-answer" : "never-reached", why: `No answer in ${Math.round(init.timeoutMs / 1000)} seconds`, ms: ms() }),
      init.timeoutMs,
    );
    request.on("finish", () => (handedOver = request.socket?.connecting === false));
    request.on("error", (error: NodeJS.ErrnoException) =>
      finish({ kind: handedOver ? "no-answer" : "never-reached", why: handedOver ? "It hung up before answering" : explain(error), ms: ms() }),
    );
    request.on("response", (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const done = () => finish({ kind: "answered", status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8").replaceAll("\0", "").slice(0, 2_000), ms: ms() });
      response.on("data", (chunk: Buffer) => {
        if ((size += chunk.length) <= 8_000) chunks.push(chunk);
        else done();
      });
      response.on("end", done);
      response.on("error", done);
    });
    request.end(body);
  });
}

function explain(error: NodeJS.ErrnoException) {
  if (error.code === "ECONNREFUSED") return "The machine is on, but nothing is answering there";
  if (error.code === "ENOTFOUND" || error.code === "EAI_AGAIN") return "That address doesn’t exist, or its name can’t be looked up";
  if (error.code === "ECONNRESET" || error.code === "EPIPE") return "The connection was cut";
  if (error.message === "private address") return "That address is private, so we can’t reach it from here.";
  if (error.code?.startsWith("ERR_TLS") || error.code?.includes("CERT")) return "Its security certificate isn’t valid";
  return "We couldn’t connect";
}
