import { describe, expect, it } from "vite-plus/test";

import { IMAGE_HOST, responsiveImageProps } from "../packages/sdk/src/format.ts";
import {
  assertLoopbackTarget,
  buildAgentRoConfig,
  scrubBankDescription,
  scrubCustomerRecord,
} from "./sync-dev-db.ts";

describe("sync-dev-db guards and PII scrubber", () => {
  it("allows loopback database targets", () => {
    expect(assertLoopbackTarget("postgres://postgres:pw@127.0.0.1:5432/amerik").hostname).toBe(
      "127.0.0.1",
    );
    expect(assertLoopbackTarget("postgres://postgres:pw@localhost:5432/amerik").hostname).toBe(
      "localhost",
    );
  });

  it("refuses non-loopback targets", () => {
    expect(() => assertLoopbackTarget("postgres://user:pw@db.planetscale.com:5432/prod")).toThrow(
      /non-loopback/iu,
    );
  });

  it("builds single-connection PgBouncer config from AGENT_RO_* only", () => {
    const config = buildAgentRoConfig({
      AGENT_RO_HOST: "ps.example.com",
      AGENT_RO_USER: "agent_ro",
      AGENT_RO_PASSWORD: "secret",
      AGENT_RO_DATABASE: "amerik",
    });

    expect(config.port).toBe(6432);
    expect(config.max).toBe(1);
    expect(config.ssl).toBe("require");
  });

  it("scrubs customer PII deterministically", () => {
    const scrubbed = scrubCustomerRecord(
      {
        key: "cust-1",
        name: "Real Customer",
        phone: "99112233",
        address: "Real Apartment 42",
        email: "real@example.com",
        notes: "Leave at reception",
      },
      0,
    );

    expect(scrubbed.key).toBe("cust-1");
    expect(scrubbed.name).not.toContain("Real");
    expect(scrubbed.phone).toMatch(/^\+9768000\d{4}$/u);
    expect(scrubbed.address).not.toContain("Apartment 42");
    expect(scrubbed.email).toMatch(/@example\.invalid$/u);
    expect(scrubbed.notes).toBe("[scrubbed note #1]");
  });

  it("scrubs phone numbers and emails from bank descriptions", () => {
    const scrubbed = scrubBankDescription(
      {
        key: "tx-1",
        description: "99112233 test@example.com order #100",
      },
      2,
    );

    expect(scrubbed.description).not.toContain("99112233");
    expect(scrubbed.description).not.toContain("test@example.com");
    expect(scrubbed.description).toContain("SYNTH-3");
  });
});

describe("responsiveImageProps", () => {
  it("preserves the R2 CDN host on src and every srcset candidate", () => {
    const attrs = responsiveImageProps({
      src: `https://${IMAGE_HOST}/products/B074PYY8RP/0.jpg`,
      width: 360,
      breakpoints: [180, 240, 360, 480],
      sizes: "(max-width: 640px) 45vw, 260px",
      priority: true,
    });

    const prefix = `https://${IMAGE_HOST}/cdn-cgi/image/`;
    expect(attrs.src.startsWith(prefix)).toBe(true);
    expect(attrs.src.endsWith("/products/B074PYY8RP/0.jpg")).toBe(true);
    expect(attrs.loading).toBe("eager");
    expect(attrs.fetchpriority).toBe("high");
    expect(attrs.sizes).toBe("(max-width: 640px) 45vw, 260px");

    const candidates = (attrs.srcset ?? "").split(/,\s+(?=https?:|\/)/u);
    expect(candidates).toHaveLength(4);

    for (const [index, expectedWidth] of [180, 240, 360, 480].entries()) {
      const candidate = candidates[index] ?? "";
      const [url, descriptor, extra] = candidate.trim().split(/\s+/u);
      expect(extra).toBeUndefined();
      expect(url?.startsWith(prefix)).toBe(true);
      expect(url).toContain("fit=scale-down,quality=78,metadata=none");
      expect(url?.endsWith("/products/B074PYY8RP/0.jpg")).toBe(true);
      expect(descriptor).toBe(`${expectedWidth}w`);
    }
  });

  it("keeps lazy loading without fetchpriority for non-priority cards and passes through non-R2 paths", () => {
    const lazyCard = responsiveImageProps({
      src: `https://${IMAGE_HOST}/products/B074PYY8RP/0.jpg`,
      width: 360,
      breakpoints: [180, 360],
    });

    expect(lazyCard.loading).toBe("lazy");
    expect(lazyCard.fetchpriority).toBeUndefined();

    const local = responsiveImageProps({
      src: "/img/drafts/bottle.jpg",
      width: 360,
      eager: true,
    });

    expect(local.src).toBe("/img/drafts/bottle.jpg");
    expect(local.srcset).toBeUndefined();
    expect(local.loading).toBe("eager");
    expect(local.fetchpriority).toBeUndefined();
  });
});
