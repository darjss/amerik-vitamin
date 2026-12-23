export function SearchForm(props: { field: string; autofocus?: boolean }) {
  return (
    <form class="search" action="/c/all" role="search">
      <label for={props.field} class="sr-only">
        Бараа хайх
      </label>
      <input
        id={props.field}
        type="search"
        name="q"
        required
        minlength={2}
        autofocus={props.autofocus}
        placeholder="Д3, магни, омега-3"
      />
      <button type="submit" aria-label="Хайх">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 7 7" />
        </svg>
      </button>
    </form>
  );
}
