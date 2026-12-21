import { createServer } from "vite-plus";

process.env.ALCHEMY_CLOUDFLARE_VITE_INJECTED = "1";

const server = await createServer({ logLevel: "warn", server: { middlewareMode: true } });

await server.close();
