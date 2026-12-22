# Works on My Machine

A tiny zero-dependency pricing app. It is the demo for [freshproof](../../README.md).

## Getting started

```bash
npm install
cp .env.example .env
npm test
```

## Usage

```js
import { quotePrice } from "../src/pricing.ts";

quotePrice(2000, "pro"); // 1800
```

## Why this example exists

The `.env.example` in this folder is **intentionally incomplete**.

`src/config.ts` requires a setting that `.env.example` never lists and this README
never mentions. On its own machine the app passes because a local, gitignored
`.env` provides the value. On a fresh clone there is no `.env`, so the tests fail.

Run freshproof against this folder to see it find the gap:

```bash
node ../../examples/run-demo.mjs
```
