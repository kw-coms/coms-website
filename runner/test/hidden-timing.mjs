// Times solutions against a problem's visible and hidden cases through the real runner limits. Run it inside the
// runner image with the production flags (see runner/README.md, 검증), mounting the solution files read-only:
//   docker run ... -v "$PWD/case-gens:/refs:ro" -w /app coms-study-runner:local node test/hidden-timing.mjs /refs/16010.ref.py
// Each file is named <number>[.label].<c|cpp|java|py|js>. One JSON line per file: hidden verdicts and times (ms).
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { runCode, HIDDEN_CPU_SECONDS } from '../run.mjs';
import { buildNumberedCode, gradeNumberedOutput, loadNumberedProblems, matchesOutput, outputDigest } from '../numbered-judge.mjs';
import { loadHiddenCases } from '../hidden-cases.mjs';

const problems = loadNumberedProblems('/opt/runner/numbered-problems.json');
const hidden = await loadHiddenCases('/opt/runner/numbered-hidden.json', '/opt/runner/case-gens', problems);
const langs = { c: 'c', cpp: 'cpp', java: 'java', py: 'python', js: 'javascript' };
for (const file of process.argv.slice(2)) {
  const [, number, extension] = /^(\d+)(?:\..+)?\.(c|cpp|java|py|js)$/.exec(basename(file)) ?? [];
  const problem = problems[number], bank = hidden.get(Number(number)), lang = langs[extension];
  if (!problem || !bank) throw new Error(`${file}: no hidden cases for problem ${number}`);
  const visible = problem.cases.length;
  const output = await runCode({ lang, code: buildNumberedCode(problem, lang, readFileSync(file, 'utf8')), tests: problem.cases.map(entry => entry.stdin), judge: {
    hiddenCount: bank.cases.length, hidden: () => bank.inputs(),
    accept: (index, stdout) => index < visible ? matchesOutput(stdout, problem.cases[index].expected, problem.compare)
      : outputDigest(stdout, problem.compare) === bank.cases[index - visible].sha256,
  } });
  const judge = gradeNumberedOutput(problem, output, bank.cases.length);
  console.log(JSON.stringify({ file: basename(file), lang, limitMs: HIDDEN_CPU_SECONDS[lang] * 1000, solved: judge.solved,
    visible: judge.verdicts.slice(0, visible).every(verdict => verdict === 'correct') ? 'correct' : judge.verdicts.slice(0, visible).join(','),
    hidden: judge.verdicts.slice(visible).join(','), hiddenMs: (output.results ?? []).slice(visible).map(run => run.timeMs ?? null) }));
}
