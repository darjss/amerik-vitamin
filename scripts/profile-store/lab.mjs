import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { createSecureServer } from "node:http2";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

import { DOWNLOAD_BYTES_PER_SECOND, sleep } from "./shared.mjs";

const API_ORIGIN = process.env.PROFILE_API_ORIGIN ?? "https://api-v2.amerikvitamin.mn";

const HOP_HEADERS = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "host",
  "accept-encoding",
  "keep-alive",
  "transfer-encoding",
]);

const listen = (server, port = 0) =>
  new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.1", () => done(server.address().port));
  });

const readBody = async (stream) => {
  const chunks = [];

  for await (const chunk of stream) chunks.push(chunk);

  return Buffer.concat(chunks);
};

const forwardHeaders = (headers) =>
  Object.fromEntries(
    Object.entries(headers).filter(([name]) => !name.startsWith(":") && !HOP_HEADERS.has(name)),
  );

export const startReadOnlyApi = async () => {
  const cache = new Map();

  const server = createServer(async (request, response) => {
    if (request.method !== "GET") {
      response.writeHead(405).end("The profiler API is read-only");

      return;
    }

    const cached =
      cache.get(request.url) ??
      (await fetch(API_ORIGIN + request.url, { headers: forwardHeaders(request.headers) }).then(
        async (upstream) => ({
          status: upstream.status,
          type: upstream.headers.get("content-type") ?? "application/octet-stream",
          body: Buffer.from(await upstream.arrayBuffer()),
        }),
      ));

    cache.set(request.url, cached);
    response.writeHead(cached.status, { "content-type": cached.type }).end(cached.body);
  });

  return { server, port: await listen(server) };
};

const TICK_MS = 8;

const urgencyOf = (request) => Number(/u=(\d)/u.exec(request.headers.priority ?? "")?.[1] ?? 3);

export const startLink = () => {
  const edges = new Map();
  let last = performance.now();
  let credit = 0;

  const drain = (queue, bytes) => {
    let budget = bytes;

    while (budget > 0 && queue.length > 0) {
      const urgency = Math.min(...queue.map((job) => job.urgency));
      const job = queue.find((candidate) => candidate.urgency === urgency);
      const chunk = job.body.subarray(job.sent, job.sent + budget);
      job.sent += chunk.length;
      budget -= chunk.length;

      if (job.sent >= job.body.length || job.response.destroyed) {
        queue.splice(queue.indexOf(job), 1);
        job.response.end(chunk);
      } else job.response.write(chunk);
    }

    return budget;
  };

  const timer = setInterval(() => {
    const current = performance.now();
    const busy = [...edges.values()].filter((queue) => queue.length > 0);
    credit = busy.length > 0 ? credit + ((current - last) / 1000) * DOWNLOAD_BYTES_PER_SECOND : 0;
    last = current;
    const share = Math.floor(credit / Math.max(1, busy.length));

    if (share > 0)
      credit = busy.reduce((left, queue) => left - share + drain(queue, share), credit);
  }, TICK_MS);

  return {
    stop: () => clearInterval(timer),
    send: (edge, request, response, body) => {
      const queue = edges.get(edge) ?? [];
      edges.set(edge, queue);
      queue.push({ body, response, sent: 0, urgency: urgencyOf(request) });
    },
  };
};

export const startEdge = async (work, upstreamOrigin, link) => {
  const cache = new Map();

  const load = async (request) => {
    const body = await readBody(request);

    const upstream = await fetch(upstreamOrigin + request.url, {
      method: request.method,
      headers: forwardHeaders(request.headers),
      body: body.length > 0 ? body : undefined,
      redirect: "manual",
    });

    const raw = Buffer.from(await upstream.arrayBuffer());
    const type = upstream.headers.get("content-type") ?? "";
    const compress = /text|javascript|json|svg/u.test(type);

    return {
      status: upstream.status,
      headers: {
        ...forwardHeaders(Object.fromEntries(upstream.headers)),
        "content-encoding": compress ? "br" : "identity",
      },
      body: compress
        ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
        : raw,
    };
  };

  const server = createSecureServer(
    {
      key: readFileSync(join(work, "key.pem")),
      cert: readFileSync(join(work, "cert.pem")),
      allowHTTP1: true,
    },
    async (request, response) => {
      try {
        const cached = request.method === "GET" ? cache.get(request.url) : undefined;
        const entry = cached ?? (await load(request));

        if (request.method === "GET" && entry.status === 200) cache.set(request.url, entry);

        response.writeHead(entry.status, entry.headers);
        link.send(upstreamOrigin, request, response, entry.body);
      } catch (error) {
        response.writeHead(502);
        response.end(String(error));
      }
    },
  );

  return { server, port: await listen(server) };
};

export const freePort = async () => {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((done) => probe.close(done));

  return port;
};

const wranglerBin = () =>
  join(
    realpathSync("apps/store/node_modules/@cloudflare/vite-plugin"),
    "../../wrangler/bin/wrangler.js",
  );

export const startWorker = async (work, build, apiPort) => {
  const dist = join(build.dir, "apps/store/dist");
  const entry = join(dist, "server/server.js");

  if (!existsSync(entry))
    throw new Error(
      `${entry} is missing. Run ALCHEMY_CLOUDFLARE_VITE_INJECTED=1 vp build in ${build.dir}/apps/store`,
    );

  const home = join(work, build.label);
  mkdirSync(home);
  cpSync(join(dist, "client"), join(home, "client"), { recursive: true });
  rmSync(join(home, "client/wrangler.json"), { force: true });
  writeFileSync(
    join(home, "worker.mjs"),
    `import handler from ${JSON.stringify(entry)};\nexport default { fetch: (request, env, ctx) => typeof handler === "function" ? handler(request, env, ctx) : handler.fetch(request, env, ctx) };\n`,
  );
  writeFileSync(
    join(home, "wrangler.json"),
    JSON.stringify({
      name: `profile-${build.label}`,
      main: "worker.mjs",
      compatibility_date: "2026-09-08",
      compatibility_flags: ["nodejs_compat"],
      vars: { API_URL: `http://127.0.0.1:${apiPort}`, API_PUBLIC_URL: "" },
      assets: { directory: "client" },
    }),
  );

  const [port, inspector] = [await freePort(), await freePort()];

  const child = spawn(
    process.execPath,
    [
      wranglerBin(),
      ..."dev --ip 127.0.0.1".split(" "),
      "--port",
      String(port),
      "--inspector-port",
      String(inspector),
    ],
    {
      cwd: home,
      detached: true,
      stdio: "ignore",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    },
  );

  for (let attempt = 0; attempt < 120; attempt++) {
    const up = await fetch(`http://127.0.0.1:${port}/faq`).then(
      (response) => response.ok,
      () => false,
    );

    if (up) return { child, port };

    await sleep(500);
  }

  process.kill(-child.pid);
  throw new Error(`The ${build.label} worker did not start`);
};
