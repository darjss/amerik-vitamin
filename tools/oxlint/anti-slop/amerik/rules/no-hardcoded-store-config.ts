import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

import { keyName } from "../shared/names.ts";

const EXEMPT_PATH =
  /(?:migrations\/|\/seed[^/]*\.|store-?config|\.test\.[cm]?[jt]sx?$|\.(?:config|d)\.[cm]?ts$|tools\/oxlint\/)/iu;

const DELIVERY_CONTEXT = /(?:delivery|fee|shipping|charge|хүргэлт)/iu;

const ACCOUNT_CONTEXT = /(?:khan|khaan|account|bank|данс)/iu;

const CUTOFF_CONTEXT = /(?:cutoff|deadline|dispatch|hour|until|өмнө|цаг)/iu;

const HARDCODED_DELIVERY_FEE_TEXT = /7,?000\s*₮/u;

const HARDCODED_OLD_FEE_TEXT = /5,?000\s*₮/u;

const HARDCODED_ACCOUNT_TEXT = /\b(?:5003\d{4,}|7435|4145)\b/u;

const HARDCODED_CUTOFF_TEXT = /^(?:13:00|12:00|10:30)$/u;

const FEE_NUMBERS = new Set([7000, 5000]);

const ACCOUNT_NUMBERS = new Set([7435, 4145]);

const contextName = (node: ESTree.Node): string => {
  const { parent } = node;

  if (!parent) return "";

  if (parent.type === "VariableDeclarator" && parent.id.type === "Identifier") {
    return parent.id.name;
  }

  if (parent.type === "Property") return keyName(parent.key) ?? "";

  if (parent.type === "AssignmentExpression" && parent.left.type === "Identifier") {
    return parent.left.name;
  }

  return "";
};

const hardcodedKind = (text: string, name: string) => {
  if (/^[0-9][0-9_]*$/u.test(text)) {
    const numeric = Number(text.replaceAll("_", ""));

    if (FEE_NUMBERS.has(numeric) && DELIVERY_CONTEXT.test(name)) return "delivery fee";

    return ACCOUNT_NUMBERS.has(numeric) && ACCOUNT_CONTEXT.test(name)
      ? "Khan bank account"
      : undefined;
  }

  if (
    HARDCODED_DELIVERY_FEE_TEXT.test(text) ||
    (HARDCODED_OLD_FEE_TEXT.test(text) && DELIVERY_CONTEXT.test(name))
  ) {
    return "delivery fee";
  }

  if (HARDCODED_ACCOUNT_TEXT.test(text) && (ACCOUNT_CONTEXT.test(name) || text.includes("5003"))) {
    return "Khan bank account";
  }

  return HARDCODED_CUTOFF_TEXT.test(text.replace(/^["']|["']$/gu, "").trim()) &&
    CUTOFF_CONTEXT.test(name)
    ? "order cutoff time"
    : undefined;
};

export const noHardcodedStoreConfigRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow hardcoded delivery fee, Khan account number, or cutoff literals in UI/API domain code.",
    },
    messages: {
      hardcodedConfig:
        "Read {{kind}} from `shop.store_config` instead of hardcoding {{value}} in domain or UI code.",
    },
  },
  create(context) {
    const file = context.filename.replaceAll("\\", "/");

    if (EXEMPT_PATH.test(file)) return {};

    return {
      Literal(node) {
        const text = node.raw;

        if (text === null) return;
        const kind = hardcodedKind(text, contextName(node));

        if (kind !== undefined) {
          context.report({ node, messageId: "hardcodedConfig", data: { kind, value: text } });
        }
      },
    };
  },
});
