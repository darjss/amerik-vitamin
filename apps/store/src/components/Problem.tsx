export function Problem(props: { message?: string }) {
  return (
    <div class="mx-auto max-w-lg px-4 py-16 text-center">
      <h1 class="text-[19px] font-bold tracking-tight text-ink">Алдаа гарлаа</h1>
      <p class="mt-2 text-[15px] text-ink-muted">
        {props.message ?? "Хуудсыг ачаалж чадсангүй. Дахин оролдоно уу."}
      </p>
      <a href="/" class="mt-6 inkbtn">
        Нүүр хуудас руу буцах
      </a>
    </div>
  );
}

export function CatalogSkeleton() {
  return (
    <div class="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div class="skeleton h-8 w-56 rounded-lg" />
      <div class="skeleton mt-3 h-4 w-80 max-w-full rounded-lg" />
      <div class="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        <div class="skeleton aspect-square rounded-2xl" />
        <div class="skeleton aspect-square rounded-2xl" />
        <div class="skeleton aspect-square rounded-2xl" />
        <div class="skeleton aspect-square rounded-2xl" />
      </div>
    </div>
  );
}
