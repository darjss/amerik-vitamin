import { HydrationScript } from "@solidjs/web";
import type { JSX } from "@solidjs/web";

export default function Document(props: { children: JSX.Element }) {
  return (
    <html lang="mn">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Удирдлага — Amerik Vitamin</title>
        <meta name="theme-color" content="#fdf1d6" />
        <meta name="apple-mobile-web-app-title" content="Удирдлага" />
        <link rel="icon" href="/favicon.ico" sizes="32x32" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <HydrationScript />
      </head>
      <body>{props.children}</body>
    </html>
  );
}
