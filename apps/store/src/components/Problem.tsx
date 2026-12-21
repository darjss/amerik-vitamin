import { Skeleton } from "@amerik/ui/feedback";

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
    <div class="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <Skeleton class="h-8 w-56 rounded-lg" />
      <Skeleton class="mt-3 h-4 w-80 max-w-full rounded-lg" />
      <div class="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        <Skeleton class="aspect-square rounded-2xl" />
        <Skeleton class="aspect-square rounded-2xl" />
        <Skeleton class="aspect-square rounded-2xl" />
        <Skeleton class="aspect-square rounded-2xl" />
      </div>
    </div>
  );
}
