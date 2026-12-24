import { useNavigate } from "@solidjs/router";
import { createSignal, Show, untrack } from "solid-js";

import { readSearchPlace } from "../lib/search-place";
import { SearchSheet } from "../ui/SearchSheet";
import { BagButton } from "./BagButton";
import { SEARCH_INPUT, SearchBox } from "./SearchForm";
import { SearchPanel } from "./SearchPanel";

export function SearchOverlay(props: { keyboard: HTMLInputElement; onClose: () => void }) {
  const navigate = useNavigate();
  const [input, setInput] = createSignal<HTMLInputElement>();
  const [dialog, setDialog] = createSignal<HTMLDialogElement>();
  const keyboard = untrack(() => props.keyboard);
  const typing = document.activeElement === keyboard;
  let field!: HTMLInputElement;

  return (
    <SearchSheet
      ref={setDialog}
      onShown={() => {
        field.value = keyboard.value || (readSearchPlace()?.query ?? "");
        keyboard.value = "";
        setInput(field);
        const _taken = typing ? field.focus() : undefined;
      }}
      onClose={() => props.onClose()}
      field={
        <form
          action="/c/all"
          onSubmit={(event) => {
            event.preventDefault();
            navigate(`/c/all?q=${encodeURIComponent(field.value.trim())}`);
          }}
        >
          <SearchBox>
            <input
              ref={(element) => {
                field = element;
              }}
              type="search"
              name="q"
              aria-label="Бараа хайх"
              enterkeyhint="search"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              required
              minlength={2}
              placeholder="Д3, магни, омега-3"
              class={SEARCH_INPUT}
            />
          </SearchBox>
        </form>
      }
      aside={
        <div class="md:hidden">
          <BagButton onOpen={() => dialog()?.close()} />
        </div>
      }
    >
      <Show when={input()}>{(ready) => <SearchPanel input={ready()} />}</Show>
    </SearchSheet>
  );
}
