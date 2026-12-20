import assert from 'node:assert/strict'
import { auditLogsToCsv, csvCell, loginAttemptsToCsv } from '../src/pages/admin/auditLogCsv.ts'

// Ordinary values are quoted, with embedded quotes doubled.
assert.equal(csvCell('관리자'), '"관리자"')
assert.equal(csvCell('say "hi", ok'), '"say ""hi"", ok"')
assert.equal(csvCell(2020123456), '"2020123456"')
assert.equal(csvCell(null), '""')
assert.equal(csvCell(undefined), '""')

// A cell that would open as a formula in a spreadsheet gets a leading apostrophe.
for (const payload of [
  '=HYPERLINK("https://evil.example","열어보기")',
  '=cmd|\' /C calc\'!A0',
  '+1+1',
  '-2+3',
  '@SUM(A1:A9)',
  '\t=1+1',
  '\r=1+1',
  '  =1+1',
  ' \t+1+1',
  '\n@SUM(A1:A9)',
]) {
  assert.equal(csvCell(payload), `"'${payload.replaceAll('"', '""')}"`, `not neutralised: ${JSON.stringify(payload)}`)
}

// A trigger inside ordinary text is safe. Preserve audit detail, timestamps, and names.
assert.equal(csvCell('title=삭제 대상\ncontent==1+1'), '"title=삭제 대상\ncontent==1+1"')
assert.equal(csvCell('2026-06-15T03:30:00'), '"2026-06-15T03:30:00"')
assert.equal(csvCell('a-b@c'), '"a-b@c"')
assert.equal(csvCell('  safe title'), '"  safe title"')

const csv = auditLogsToCsv([
  {
    id: 2,
    createdAt: '2026-06-15T03:29:00',
    actorName: '=관리자',
    actorStudentId: '2020123456',
    action: 'COMMUNITY_POST_DELETE',
    targetType: 'COMMUNITY_POST',
    targetId: '77',
    ipAddress: null,
    detail: '@SUM(1+1)*cmd|\' /C calc\'!A0',
  },
])

// Excel only reads the file as UTF-8 (i.e. shows 한글 correctly) when it starts with a BOM.
assert.equal(csv.charCodeAt(0), 0xfeff)
assert.equal(
  csv.slice(1),
  [
    'createdAt,actorName,actorStudentId,action,targetType,targetId,ipAddress,detail',
    '"2026-06-15T03:29:00","\'=관리자","2020123456","COMMUNITY_POST_DELETE","COMMUNITY_POST","77","","\'@SUM(1+1)*cmd|\' /C calc\'!A0"',
  ].join('\n'),
)

// No rows still yields a well-formed file: BOM + header.
assert.equal(
  auditLogsToCsv([]),
  `${String.fromCharCode(0xfeff)}createdAt,actorName,actorStudentId,action,targetType,targetId,ipAddress,detail`,
)

console.log('audit log CSV contract passed')

// Login-attempt export: result as text, formula-looking values neutralised.
const attemptCsv = loginAttemptsToCsv([
  { createdAt: '2026-06-15T03:30:00', studentId: '2020123456', name: '관리자', success: true, reason: null, ipAddress: '10.0.0.1' },
  { createdAt: '2026-06-15T03:31:00', studentId: null, name: null, success: false, reason: '=1+1', ipAddress: '10.0.0.2' },
])
assert.ok(attemptCsv.includes('"createdAt","studentId","name","result","reason","ipAddress"'.replaceAll('"', '')))
assert.ok(attemptCsv.includes('"성공"') && attemptCsv.includes('"실패"'))
assert.ok(attemptCsv.includes('"\'=1+1"'))

// The full User-Agent goes into the export as its own column, neutralised like any other cell.
const agentCsv = loginAttemptsToCsv([
  { createdAt: '2026-06-15T03:30:00', studentId: '2020123456', name: '관리자', success: true, reason: null, ipAddress: '10.0.0.1', userAgent: 'Mozilla/5.0 (iPhone; "quoted")' },
  { createdAt: '2026-06-15T03:31:00', studentId: null, name: null, success: false, reason: null, ipAddress: '10.0.0.2', userAgent: '=HYPERLINK("https://evil.example")' },
  { createdAt: '2026-06-15T03:32:00', studentId: null, name: null, success: false, reason: null, ipAddress: null, userAgent: null },
])
assert.equal(
  agentCsv.slice(1),
  [
    'createdAt,studentId,name,result,reason,ipAddress,userAgent',
    '"2026-06-15T03:30:00","2020123456","관리자","성공","","10.0.0.1","Mozilla/5.0 (iPhone; ""quoted"")"',
    '"2026-06-15T03:31:00","","","실패","","10.0.0.2","\'=HYPERLINK(""https://evil.example"")"',
    '"2026-06-15T03:32:00","","","실패","","",""',
  ].join('\n'),
)
