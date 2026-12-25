import { Repeat } from "solid-js";

export function HomeSkeleton() {
  return (
    <div class="grid gap-3 pt-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-5">
      <div class="skeleton h-44 rounded-[var(--radius-lg)]" />
      <div class="skeleton h-32 rounded-[var(--radius-lg)]" />
      <div class="skeleton h-52 rounded-[var(--radius-lg)]" />
      <div class="skeleton h-52 rounded-[var(--radius-lg)]" />
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div class="card divide overflow-hidden">
      <Repeat count={4}>{() => <div class="skeleton m-4 h-16" />}</Repeat>
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div class="grid gap-3 pt-4">
      <div class="skeleton h-12 rounded-[var(--radius-lg)]" />
      <div class="skeleton h-40 rounded-[var(--radius-lg)]" />
      <div class="skeleton h-56 rounded-[var(--radius-lg)]" />
    </div>
  );
}

export function GridSkeleton() {
  return (
    <div class="grid grid-cols-3 gap-3 pt-4">
      <Repeat count={6}>
        {() => <div class="skeleton aspect-square rounded-[var(--radius)]" />}
      </Repeat>
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div class="grid gap-3 pt-4">
      <div class="skeleton h-12 rounded-[var(--radius)]" />
      <div class="skeleton h-28 rounded-[var(--radius-lg)]" />
      <div class="skeleton h-20 rounded-[var(--radius-lg)]" />
    </div>
  );
}
