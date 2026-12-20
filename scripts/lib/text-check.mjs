const NAMED = { 0x07: "bell", 0x08: "backspace", 0x0b: "vertical tab", 0x0c: "form feed" };
const hex = (code) => `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
const isControl = (code) => code <= 0x08 || code === 0x0b || code === 0x0c || (code >= 0x0e && code <= 0x1f);

// PowerShell expands backtick escapes inside double-quoted text, so markdown code spans arrive with control characters or a tab after a letter.
export function checkText(text) {
  const errors = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const chars = [...line];
    chars.forEach((ch, j) => {
      const code = ch.codePointAt(0);
      const where = `line ${i + 1}, column ${j + 1}`;
      if (isControl(code)) {
        errors.push(`${where}: control character ${hex(code)}${NAMED[code] ? ` (${NAMED[code]})` : ""}`);
      } else if (code === 0x09 && j > 0 && /\p{L}/u.test(chars[j - 1])) {
        errors.push(`${where}: tab after a letter`);
      }
    });
  });
  return errors;
}
