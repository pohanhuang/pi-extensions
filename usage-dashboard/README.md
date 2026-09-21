# usage-dashboard

Pi extension for token and cost tracking.

## Install

```bash
pi install npm:@po.dev/pi-usage-dashboard
```

Or load locally:

```bash
pi -e ./usage-dashboard/index.ts
```

## Features

- Footer shows live session cost — survives `/reload` without resetting
- `/usage` opens a full dashboard: daily spend, per-model breakdown, cache efficiency, prompt-source insights (top 5 sources; installed skill files open in 10-line windows, scrollable with `↑↓` or mouse wheel)
- History shows a scrollable window of 5 sessions
- Providers that report tokens but no cost (e.g. `claude-bridge`) are priced from Pi's local
  `models-store.json` rates instead of showing $0

## Usage

```
/usage      open dashboard
/reload     session cost persists (no reset)
```
