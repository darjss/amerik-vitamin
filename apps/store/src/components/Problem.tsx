export function Problem(props: { message?: string }) {
  return (
    <div class="mx-auto max-w-lg px-4 py-16 text-center">
      <h1 class="text-[20px] font-bold tracking-tight text-ink">Алдаа гарлаа</h1>
      <p class="mt-2 text-[14px] text-ink-muted">
        {props.message ?? "Хуудсыг ачаалж чадсангүй. Дахин оролдоно уу."}
      </p>
      <a
        href="/"
        class="mt-6 inline-flex h-10 items-center justify-center rounded-full bg-ink px-5 text-[13px] font-semibold text-surface no-underline"
      >
        Нүүр хуудас руу буцах
      </a>
    </div>
  );
}

export function CatalogSkeleton() {
  return (
    <div class="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div class="h-8 w-56 animate-pulse rounded-lg bg-line/70" />
      <div class="mt-3 h-4 w-80 max-w-full animate-pulse rounded-lg bg-line/60" />
      <div class="mt-6 grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        <div class="aspect-[3/4] animate-pulse rounded-2xl bg-surface" />
        <div class="aspect-[3/4] animate-pulse rounded-2xl bg-surface" />
        <div class="aspect-[3/4] animate-pulse rounded-2xl bg-surface" />
        <div class="aspect-[3/4] animate-pulse rounded-2xl bg-surface" />
      </div>
    </div>
  );
}
