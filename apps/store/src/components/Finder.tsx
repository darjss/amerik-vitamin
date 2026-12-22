import { createSignal, For, Show, onSettled } from "solid-js";

export function Finder(props: { close: () => void }) {
  let dialog!: HTMLDialogElement;
  const [age, setAge] = createSignal("");
  const [goal, setGoal] = createSignal("");
  const child = () => age() === "kids";

  const choices = () =>
    child()
      ? [
          ["Дархлаа · D3", "kids-immunity"],
          ["Омега-3", "kids-omega"],
          ["Бүгдийг харъя", "kids"],
        ]
      : [
          ["Дархлаа · C, D, цайр", "immunity"],
          ["Дасгал, спорт", "sports"],
          ["Арьс, үс · коллаген", "collagen"],
          ["Өдөр тутмын витамин", "daily"],
          ["Одоохондоо мэдэхгүй", "adult"],
        ];

  onSettled(() => {
    dialog.showModal();
  });

  return (
    <dialog
      class="notebook"
      ref={dialog}
      onClose={() => props.close()}
      aria-labelledby="finder-title"
    >
      <button class="close" type="button" aria-label="Хаах" onClick={() => dialog.close()}>
        ×
      </button>
      <img src="/print/sun.svg" alt="" width="90" height="86" />
      <b>0{goal() ? 3 : age() ? 2 : 1} / 03</b>
      <h2 id="finder-title" aria-live="polite">
        {goal()
          ? "Хэдэн төгрөгт багтаах вэ?"
          : age()
            ? "Таны зорилго юу вэ?"
            : "Хэдэн настай хүнд авах вэ?"}
      </h2>
      <Show when={!age()}>
        <button type="button" onClick={() => setAge("adult")}>
          18 ба түүнээс дээш
        </button>
        <button type="button" onClick={() => setAge("kids")}>
          18-аас доош
        </button>
      </Show>
      <Show when={age() && !goal()}>
        <For each={choices()} keyed={false}>
          {(option) => (
            <button type="button" onClick={() => setGoal(option()[1] ?? "")}>
              {option()[0]}
            </button>
          )}
        </For>
      </Show>
      <Show when={goal()}>
        <a href={`/c/${goal()}-budget`}>100,000₮ хүртэл</a>
        <a href={`/c/${goal()}`}>Бүх үнийг харъя →</a>
      </Show>
      <Show when={age()}>
        <button type="button" onClick={() => (goal() ? setGoal("") : setAge(""))}>
          ← Буцах
        </button>
      </Show>
      <p>Энэ бол бараа хайх шүүлтүүр. Насны заалт, хэрэглэх зааврыг шошгоноос шалгаарай.</p>
    </dialog>
  );
}
