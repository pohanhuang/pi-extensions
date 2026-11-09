# pi-file-ref-links

Pi extension that formats the **File references** section of assistant replies so each `path:line` (or `path:line:column`) line is clickable from a terminal Ctrl+click mapping (e.g. Neovim).

## Install

```bash
pi install npm:@po.dev/pi-file-ref-links
```

Or load locally:

```bash
pi -e ./file-ref-links/index.ts
```

## How it works

- Finds the last `**File references**` header in an assistant message
- Renders every bare `path:line` or `path:line:column` line below it as inline code
- Other messages and lines are left untouched
