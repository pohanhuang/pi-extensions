import type { ExtensionAPI } from "@earendil-works/pi-coding-agent"

// Matches a bare file reference line: relative/path/file.go:42 or file.go:42:7
const FILE_REF_LINE = /^([\w./~-]+:\d+(?::\d+)?)$/gm

export default function (pi: ExtensionAPI) {
	pi.registerMarkdownTransformer((markdown, ctx) => {
		if (ctx.messageType !== "assistant") return markdown

		const refHeader = "**File references**"
		const idx = markdown.lastIndexOf(refHeader)
		if (idx === -1) return markdown

		const before = markdown.slice(0, idx + refHeader.length)
		const after = markdown.slice(idx + refHeader.length)

		const transformed = after.replace(FILE_REF_LINE, (_, ref) => `\`${ref}\``)
		return before + transformed
	})
}
