import { HydrationScript } from "@solidjs/web";
import type { JSX } from "@solidjs/web";

export default function Document(props: { children: JSX.Element }) {
  return (
    <html lang="mn">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Америк Витамин</title>
        <link rel="preconnect" href="https://img.amerikvitamin.mn" crossorigin="" />
        <link
          rel="preload"
          as="font"
          type="font/woff2"
          href="/fonts/onest-mn-tugrik.woff2"
          crossorigin=""
        />
        <meta name="theme-color" content="#fdf1d6" />
        <meta name="format-detection" content="telephone=no" />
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
