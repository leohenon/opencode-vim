import {
  bracketTextObjectOperation,
  findCharTargetInLine,
  nextWordStart,
  prevWordStart,
  quoteTextObjectOperation,
  wordEnd,
  wordTextObjectOperation,
} from "../../component/vim/vim-motions"
import { cellSegments } from "./copy-text"

// Offsets in logical text, with an exclusive end. The caller maps the
// endpoints back onto rendered rows, including wrapped lines and tables.
export function copySpan(text: string, cursor: number, motion: string, count: number) {
  const position = { plainText: text, cursorOffset: cursor }
  const [key, arg] = motion
  if (!key) return
  if ((key === "i" || key === "a") && arg) {
    const around = key === "a"
    if (arg === "w" || arg === "W") return wordTextObjectOperation(position, around, arg === "W").span
    if (`'"\``.includes(arg)) return quoteTextObjectOperation(position, around, arg).span
    const bracket = arg === "b" ? "(" : arg === "B" ? "{" : arg
    return bracketTextObjectOperation(position, around, bracket, "y").span
  }

  let target = cursor
  if (arg && "fFtT".includes(key)) {
    const forward = key === "f" || key === "t"
    for (let i = 0; i < count; i++) {
      const found = findCharTargetInLine(text, target, arg, forward)
      if (found === null) return
      target = found
    }
    if (forward) return { start: cursor, end: target + Number(key === "f") }
    return { start: target + Number(key === "T"), end: cursor + 1 }
  }
  if (motion === "$") return { start: cursor, end: text.length }
  if (motion === "0") return { start: 0, end: cursor }
  if (motion === "^") target = Math.max(0, text.search(/\S/))
  else if (motion === "h" || motion === "l") {
    const segments = cellSegments(text)
    const at = segments.findIndex((item) => item.start === cursor)
    target = segments[Math.max(0, at + (motion === "l" ? count : -count))]?.start ?? text.length
  } else {
    if (!/^[wWbBeE]$/.test(motion)) return
    const move = /[wW]/.test(key) ? nextWordStart : /[bB]/.test(key) ? prevWordStart : wordEnd
    for (let i = 0; i < count; i++) {
      const next = move(text, target, key === key.toUpperCase())
      if (target === next) break
      target = next
    }
    if (move === wordEnd) target++
  }
  return { start: Math.min(cursor, target), end: Math.max(cursor, target) }
}
