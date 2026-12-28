"use client";

import { memo } from "react";
import SyntaxHighlighter from "react-syntax-highlighter/dist/esm/prism-light";
import vs from "react-syntax-highlighter/dist/esm/styles/prism/vs";
import vscDarkPlus from "react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus";
import { useHighlightTurn } from "@/hooks/usePrismLanguages";
import { useTheme } from "@/hooks/useTheme";
import { languageOfFile } from "@/lib/file-languages";

// The light theme colors <pre> with backgroundColor, the dark one with the background shorthand:
// dropped, as CodeBlock does, so a theme switch never makes React remove one beside the other.
const darkTheme = {
  ...vscDarkPlus,
  'pre[class*="language-"]': {
    ...vscDarkPlus['pre[class*="language-"]'],
  },
};
delete darkTheme['pre[class*="language-"]'].background;

/**
 * Text in a language's colors, for a box that draws its own background, padding and lines: only the
 * tokens are colored, with no <pre> wrapper, so the inline flow stays intact. The theme's <pre>
 * rules (vs draws a border, both set `white-space: pre` and their own font) would land on the
 * wrapper span: they are reset so the box keeps its line height. The code span's `white-space` is
 * the highlighter's own (`wrapLongLines`), so a wrap toggle reaches it as a prop. Memoized: a
 * render for any other reason reuses the tokens instead of running Prism again.
 */
export const HighlightedText = memo(function HighlightedText({
  text,
  language,
  prismReady,
  isDark,
  wrapLines,
}: {
  text: string;
  language: string;
  prismReady: boolean;
  isDark: boolean;
  wrapLines: boolean;
}) {
  if (!prismReady || language === "text" || !text) {
    return <>{text || "\u00a0"}</>;
  }
  return (
    <SyntaxHighlighter
      language={language}
      style={isDark ? darkTheme : vs}
      showLineNumbers={false}
      wrapLongLines={wrapLines}
      PreTag="span"
      CodeTag="span"
      customStyle={{
        margin: 0,
        padding: 0,
        border: 0,
        backgroundColor: "transparent",
        display: "inline",
        overflow: "visible",
        fontFamily: "inherit",
        fontSize: "inherit",
        lineHeight: "inherit",
        whiteSpace: "inherit",
        overflowWrap: "inherit",
        wordBreak: "inherit",
      }}
      codeTagProps={{
        style: {
          fontFamily: "var(--font-mono)",
          fontWeight: "var(--font-mono-weight)",
        },
      }}
    >
      {text}
    </SyntaxHighlighter>
  );
});

/**
 * Lines a tool card colors at most, half the Source view's limit: the colors come in one task, and
 * with the CPU slowed 4x, as on a slow phone, 1,000 lines held the page for about 0.4 s.
 */
export const FILE_TEXT_HIGHLIGHT_MAX_LINES = 500;
// Minified code can be a whole bundle on one line. Bound the work before scanning it.
export const TOOL_CODE_MAX_CHARS = 16_384;

function hasMoreLinesThan(text: string, max: number): boolean {
  let lines = text.endsWith("\n") ? 0 : 1;
  for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) {
    lines += 1;
    if (lines > max) return true;
  }
  return false;
}

export function FileText({ text, path }: { text: string; path: string }) {
  return <ToolCode text={text} language={languageOfFile(path)} />;
}

/** Only completed tool inputs and file reads reach Prism. Keep the full original text at either limit. */
export const ToolCode = memo(function ToolCode({ text, language }: { text: string; language: string }) {
  const plain = !text || language === "text" || language === "pdf" || language === "word"
    || text.length > TOOL_CODE_MAX_CHARS || hasMoreLinesThan(text, FILE_TEXT_HIGHLIGHT_MAX_LINES);
  return (
    <span style={{ tabSize: 4 }}>
      {plain ? text : <ColoredToolCode key={language} language={language} text={text} />}
    </span>
  );
});

function ColoredToolCode({ text, language }: { text: string; language: string }) {
  const { isDark } = useTheme();
  const ready = useHighlightTurn(language, text.length);
  return <HighlightedText text={text} language={language} prismReady={ready} isDark={isDark} wrapLines />;
}
