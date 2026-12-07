// A small JavaScript tokenizer for the live judge's editor. It only decides colors; the text it returns always
// joins back to the exact input, so the highlighted <pre> lines up character for character with the textarea.

export type Token = { kind: 'comment' | 'string' | 'number' | 'keyword' | 'call' | 'plain'; text: string }

const KEYWORDS = new Set('const let var function return if else for while do break continue new typeof of in switch case default throw try catch finally class async await true false null undefined this'.split(' '))
const PATTERN = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|`(?:\\.|[^`\\])*`?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)|([\s\S])/g

export function tokenize(code: string): Token[] {
  const out: Token[] = []
  const push = (kind: Token['kind'], text: string) => {
    const last = out[out.length - 1]
    if (last && last.kind === kind && kind === 'plain') last.text += text
    else out.push({ kind, text })
  }
  PATTERN.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = PATTERN.exec(code))) {
    if (m[1]) push('comment', m[1])
    else if (m[2]) push('string', m[2])
    else if (m[3]) push('number', m[3])
    else if (m[4]) push(KEYWORDS.has(m[4]) ? 'keyword' : code[PATTERN.lastIndex] === '(' ? 'call' : 'plain', m[4])
    else push('plain', m[5])
  }
  return out
}
