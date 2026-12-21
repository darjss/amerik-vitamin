export type CopyMethod = "clipboard" | "execCommand" | "manual";

const execCommandCopy = (text: string): CopyMethod => {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.cssText =
    "position:fixed;opacity:0;top:0;left:0;width:1px;height:1px;font-size:16px;pointer-events:none;";
  document.body.appendChild(textarea);

  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);

    return document.execCommand("copy") ? "execCommand" : "manual";
  } catch {
    return "manual";
  } finally {
    textarea.remove();
  }
};

export const copyTextWithFallback = async (text: string): Promise<CopyMethod> => {
  try {
    const clipboard = navigator.clipboard;

    return clipboard ? (await clipboard.writeText(text), "clipboard") : execCommandCopy(text);
  } catch {
    return execCommandCopy(text);
  }
};
