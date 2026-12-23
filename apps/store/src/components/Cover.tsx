import { For, createSignal, createEffect, onSettled, Show } from "solid-js";

import note from "../assets/print/note.svg";

export function Cover(props: { issues: readonly number[] }) {
  const slides = [
    {
      title: "D3+K2",
      text: "Сав нь адилхан ч хэмжээ нь өөр. Хоёр шошгыг зэрэгцүүлээд, хайж байснаа олоорой.",
      a: "d3",
      b: "double",
      link: "d3-pair",
      cta: "Шошго харьцуулах",
    },
    {
      title: "Магни",
      text: "Глицинат уу, комплекс уу? Савлагаа, орц, үнийг нь хамт хараарай.",
      a: "glycinate",
      b: "complex",
      link: "magnesium",
      cta: "Магни сонгох",
    },
    {
      title: "Омега-3",
      text: "Нимбэгтэй загасны тос уу, ванильтай криллийн тос уу? Хоёулаа 240 ширхэгтэй.",
      a: "fish",
      b: "krill",
      link: "omega-pair",
      cta: "Хоёуланг нь үзэх",
    },
  ];

  const [index, setIndex] = createSignal(0);
  const [paused, setPaused] = createSignal(false);
  const [visible, setVisible] = createSignal(false);
  const current = () => slides[props.issues[index()] ?? 0] ?? slides[0]!;

  const move = (step: number) =>
    setIndex((i) => (i + step + props.issues.length) % props.issues.length);

  let panel!: HTMLElement;
  let start = 0;
  onSettled(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPaused(motion.matches);
    sync();
    motion.addEventListener("change", sync);

    const observer = new IntersectionObserver((entries) =>
      setVisible(entries.some((entry) => entry.isIntersecting)),
    );

    observer.observe(panel);

    return () => {
      observer.disconnect();
      motion.removeEventListener("change", sync);
    };
  });
  createEffect(
    () => visible() && !paused() && props.issues.length > 1,
    (running) => {
      const timer = running
        ? window.setInterval(() => {
            const _advance =
              document.hidden || document.querySelector('dialog[open], [role="dialog"][data-open]')
                ? undefined
                : move(1);
          }, 5000)
        : undefined;

      return () => window.clearInterval(timer);
    },
  );

  return (
    <section
      ref={panel}
      class="cover ripped"
      aria-label="Онцлох бүтээгдэхүүн"
      onTouchStart={(e) => {
        start = e.touches[0]?.clientX ?? 0;
      }}
      onTouchEnd={(e) => {
        const delta = start - (e.changedTouches[0]?.clientX ?? start);
        const _swipe = Math.abs(delta) > 55 ? (setPaused(true), move(Math.sign(delta))) : undefined;
      }}
      onFocusIn={(e) => {
        const _pause = e.target instanceof HTMLAnchorElement ? setPaused(true) : undefined;
      }}
    >
      <For each={[current()]}>
        {(slide) => (
          <div class={`spread ${slide.a}`}>
            <div class="pair">
              <picture>
                <source type="image/avif" srcset={`/print/${slide.a}.avif`} />
                <img
                  src={`/print/${slide.a}.webp`}
                  width="290"
                  height="490"
                  fetchpriority={index() === 0 ? "high" : undefined}
                  alt=""
                />
              </picture>
              <picture>
                <source type="image/avif" srcset={`/print/${slide.b}.avif`} />
                <img src={`/print/${slide.b}.webp`} width="290" height="490" alt="" />
              </picture>
            </div>
            <div class="caption">
              <img src={note} width="243" height="79" alt="Энэ үү?" />
              <h2>{slide.title}</h2>
              <p>{slide.text}</p>
              <a class="stamp" href={`/c/${slide.link}`}>
                {slide.cta}　→
              </a>
            </div>
          </div>
        )}
      </For>
      <span class="mascot sun-art" aria-hidden="true" />
      <Show when={props.issues.length > 1}>
        <button
          class="prev"
          type="button"
          aria-label="Өмнөх зураг"
          onClick={() => {
            setPaused(true);
            move(-1);
          }}
        >
          ←
        </button>
        <button
          class="next"
          type="button"
          aria-label="Дараагийн зураг"
          onClick={() => {
            setPaused(true);
            move(1);
          }}
        >
          →
        </button>
        <button
          type="button"
          class="pause"
          aria-label={paused() ? "Үргэлжлүүлэх" : "Түр зогсоох"}
          onClick={() => setPaused((v) => !v)}
        >
          {index() + 1} / {props.issues.length}　{paused() ? "▶" : "Ⅱ"}
        </button>
      </Show>
    </section>
  );
}
