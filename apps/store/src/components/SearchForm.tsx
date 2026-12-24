import type { JSX } from "@solidjs/web";

export function SearchBox(props: { children: JSX.Element }) {
  return (
    <div class="flex rounded-cloth border-2 border-ink bg-surface shadow-butter transition-shadow focus-within:shadow-thread">
      {props.children}
    </div>
  );
}

export const SEARCH_INPUT =
  "h-12 min-w-0 flex-1 px-3.5 text-md font-semibold outline-0 placeholder:text-ink-muted";

export function SearchForm(props: {
  field: string;
  value?: string;
  onInput?: (text: string) => void;
  autofocus?: boolean;
}) {
  return (
    <form action="/c/all" role="search">
      <SearchBox>
        <label for={props.field} class="sr-only">
          Бараа хайх
        </label>
        <input
          id={props.field}
          type="search"
          name="q"
          autocomplete="off"
          value={props.value}
          onInput={(event) => props.onInput?.(event.currentTarget.value)}
          required
          minlength={2}
          autofocus={props.autofocus}
          placeholder="Д3, магни, омега-3"
          class={SEARCH_INPUT}
        />
        <button type="submit" aria-label="Хайх" class="icon-line grid w-12 place-items-center">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 7 7" />
          </svg>
        </button>
      </SearchBox>
    </form>
  );
}
