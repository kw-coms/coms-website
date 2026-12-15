import { numberedProblemNumber } from './exercises/problemNumbers'
import { studyOutline } from './studyOutline'

export type ChapterProblemReference = {
  kind: 'algorithm' | 'ctf' | 'exercise' | 'sql'
  id: string
  note: string
}

type ChapterMapping = Readonly<Record<string, Readonly<Record<string, readonly ChapterProblemReference[]>>>>

const algorithm = (id: number, note: string): ChapterProblemReference => ({ kind: 'algorithm', id: String(id), note })
const ctf = (id: string, note: string): ChapterProblemReference => ({ kind: 'ctf', id, note })
const exercise = (id: string, note: string): ChapterProblemReference => ({ kind: 'exercise', id, note })
const sql = (id: string, note: string): ChapterProblemReference => ({ kind: 'sql', id, note })

// Missing chapters have no curated match. After changing an entry, regenerate the public card metadata
// with node --import tsx scripts/gen-chapter-problems.mjs.
export const chapterProblems: ChapterMapping = {
  web: {
    html: [
      exercise('web-html-headings', '페이지 제목과 소제목에 맞는 태그와 제목 순서를 정해 보세요.'),
      exercise('web-html-link', '링크 태그에 이동 주소와 화면에 보일 문구를 넣어 보세요.'),
      exercise('web-html-list', '목록 전체와 각 항목에 서로 다른 태그를 사용해 보세요.'),
      exercise('web-html-form', '입력칸을 레이블과 연결하고 양식에 제출 버튼을 넣어 보세요.'),
    ],
    css: [
      exercise('web-css-accent', '클래스를 선택해 글자색과 배경색을 따로 지정해 보세요.'),
      exercise('web-css-selector', '완료 상태를 뜻하는 클래스가 붙은 항목에만 취소선을 적용해 보세요.'),
      exercise('web-css-box', '박스 모델의 안쪽 여백과 테두리를 직접 지정해 보세요.'),
      exercise('web-css-flex', 'Flexbox로 링크를 나란히 놓고 항목 사이의 간격을 설정해 보세요.'),
    ],
    js: [
      exercise('web-js-console', '페이지를 불러올 때 개발자 도구 콘솔에 값을 출력해 보세요.'),
      exercise('web-js-dom-list', 'DOM 요소를 만들고 기존 목록의 마지막에 붙여 보세요.'),
      exercise('web-js-counter', '버튼의 클릭 이벤트로 값을 갱신해 화면에 표시해 보세요.'),
    ],
    project: [
      exercise('web-js-todo', '강의에서 만든 할 일 목록처럼 새 항목을 추가하고 버튼으로 지워 보세요.'),
      exercise('web-js-greeting', '입력값의 빈칸을 검사하고 클릭 결과를 화면에 표시해 보세요.'),
    ],
  },
  'web-intermediate': {
    quality: [
      exercise('web-html-headings', '제목의 단계와 순서를 맞춰 화면 읽기 프로그램이 탐색하기 쉬운 구조를 만들어 보세요.'),
      exercise('web-html-form', '레이블을 입력칸에 연결해 입력칸의 목적을 전달해 보세요.'),
    ],
  },
  c: {
    start: [exercise('c-start-badge', '첫 프로그램에서 printf로 문구와 숫자를 출력해 보세요.')],
    anatomy: [exercise('c-anatomy-main', 'main에 쓴 문장이 어떤 순서로 출력되는지 확인해 보세요.')],
    types: [
      algorithm(11001, '정수 변수 두 개를 입력받아 계산한 값을 출력해 보세요.'),
      exercise('core-sum-difference', '정수 두 개로 합과 차를 계산하고 출력 형식에 맞춰 보세요.'),
    ],
    branch: [exercise('core-even-odd', '나머지를 조건으로 사용해 짝수와 홀수를 구분해 보세요.')],
    loop: [exercise('core-times-table', 'for 문으로 같은 계산을 1배부터 9배까지 반복해 보세요.')],
    array: [
      exercise('c-array-first-last', '배열의 첫 인덱스와 마지막 인덱스를 직접 사용해 보세요.'),
      exercise('core-palindrome-word', '문자 배열의 양쪽에서 같은 위치의 문자를 비교해 보세요.'),
    ],
    func: [exercise('core-clamp-temperature', '매개변수로 받은 값을 검사하고 함수에서 값을 반환해 보세요.')],
    pointer: [exercise('c-pointer-swap', '주소를 전달받은 함수에서 역참조로 원본 값을 바꿔 보세요.')],
    struct: [exercise('c-struct-name-score', '구조체 멤버에 이름과 점수를 저장하고 다시 읽어 보세요.')],
    project: [exercise('core-inventory-ledger', '게임에서 입력을 반복해서 판정했듯, 주문을 하나씩 읽고 조건에 맞을 때만 재고를 바꿔 보세요.')],
  },
  'c-intermediate': {
    ptrmore: [exercise('c-pointer-array-sum', '포인터를 이동하며 배열을 순회하고 값을 합쳐 보세요.')],
    heap: [exercise('c-malloc-reverse', '입력 크기만큼 배열을 동적으로 할당하고 사용 후 해제해 보세요.')],
    design: [exercise('c-student-report', '구조체 배열에 기록을 저장하고 조건에 맞는 구조체를 찾아 보세요.')],
  },
  java: {
    start: [exercise('java-start-name', '첫 main에서 이름을 받아 인사 문구를 출력해 보세요.')],
    anatomy: [exercise('java-anatomy-two-lines', 'main에 놓인 두 출력문의 실행 순서를 확인해 보세요.')],
    vars: [exercise('java-vars-score', '정수 변수에 점수와 보너스를 담아 더해 보세요.')],
    input: [exercise('core-sum-difference', 'Scanner로 정수 두 개를 읽고 각각 계산에 사용해 보세요.')],
    flow: [
      exercise('core-even-odd', '나머지에 따라 if 문으로 서로 다른 결과를 출력해 보세요.'),
      exercise('core-times-table', '반복문으로 구구단 한 단을 순서대로 출력해 보세요.'),
    ],
    array: [exercise('java-array-first', '배열에 입력한 값 중 첫 번째 값을 인덱스로 읽어 보세요.')],
    method: [exercise('core-clamp-temperature', '매개변수와 반환값을 가진 메서드로 입력 범위를 제한해 보세요.')],
    class: [exercise('java-class-name-card', '생성자로 필드를 채우고 객체의 메서드에서 사용해 보세요.')],
    inherit: [exercise('java-inherit-greeting', '부모 클래스를 상속하고 인사 메서드를 재정의해 보세요.')],
    exception: [exercise('java-exception-fallback', '범위 밖 배열 접근에서 발생한 예외를 처리해 보세요.')],
    project: [exercise('core-above-average', '성적 관리 프로그램의 집계처럼 점수 목록의 평균을 구하고 각 점수와 비교해 보세요.')],
  },
  'java-intermediate': {
    collect: [exercise('java-word-hashmap', 'HashMap의 키와 값으로 같은 단어의 등장 횟수를 관리해 보세요.')],
    abstract: [exercise('java-delivery-interface', '인터페이스가 약속한 동작을 구현 클래스에 작성해 보세요.')],
    clubapp: [exercise('java-unique-list', '출석 기록을 요약하기 전에 같은 번호를 한 번씩만 남겨 보세요.')],
  },
  python: {
    start: [exercise('py-start-greeting', 'input과 print를 이어 첫 인사 프로그램을 완성해 보세요.')],
    values: [exercise('core-sum-difference', '입력 문자열을 정수로 바꾸고 변수에 담아 계산해 보세요.')],
    cond: [exercise('core-even-odd', '홀수와 짝수의 조건을 세우고 다른 결과를 출력해 보세요.')],
    loop: [exercise('core-times-table', 'range로 반복 범위를 정해 구구단 한 단을 만들어 보세요.')],
    data: [exercise('py-word-count', '딕셔너리로 단어마다 등장 횟수를 기록해 보세요.')],
    str: [exercise('py-clean-tags', '문자열을 나누고 공백을 정리한 뒤 다시 합쳐 보세요.')],
    func: [exercise('core-clamp-temperature', '입력을 매개변수로 받고 계산 결과를 반환하는 함수를 작성해 보세요.')],
    module: [exercise('py-module-ceiling', '표준 라이브러리에서 올림 함수를 불러와 사용해 보세요.')],
    error: [exercise('py-error-number', '문자열이 정수로 변환되지 않을 때의 예외를 처리해 보세요.')],
    class: [exercise('py-class-label', '초기화 메서드가 저장한 값을 인스턴스 메서드에서 읽어 보세요.')],
    project: [exercise('py-project-stock', '퀴즈의 여러 응답을 처리했듯, 입력을 반복해서 읽고 조건에 따라 결과를 갱신해 보세요.')],
  },
  'python-intermediate': {
    comp: [
      exercise('py-even-squares', '리스트 컴프리헨션에서 조건을 걸고 남은 값을 변환해 보세요.'),
      exercise('py-tuple-midpoint', '튜플의 좌표를 변수로 언패킹해 계산해 보세요.'),
    ],
    oop: [exercise('py-counter-class', '객체마다 상태를 따로 보관하고 메서드로 변경해 보세요.')],
    exc: [exercise('py-safe-division', '입력 오류와 나눗셈 오류를 구별해 처리해 보세요.')],
    proj: [exercise('py-project-stock', '출석 기록 도구에서처럼 명령들을 읽어 내부 상태를 차례대로 갱신해 보세요.')],
  },
  'algo-basics': {
    cost: [
      algorithm(1013, '반복 횟수가 n에 얼마나 커지는지 세어 보고 가장 단순한 풀이가 제한 안에 들어오는지 따져 보세요.'),
      algorithm(1100, '질문마다 구간을 처음부터 더하면 단계가 얼마가 되는지 제한으로 먼저 계산해 보세요.'),
      algorithm(1101, '제한을 읽고 가장 단순한 풀이의 단계 수가 통과할 만한지 먼저 가늠해 보세요.'),
    ],
    array: [
      algorithm(1022, '배열을 읽은 순서와 반대로 훑는 반복문을 직접 짜 보세요.'),
      algorithm(1026, '글자를 하나씩 보며 조건에 맞는 것만 세는 틀을 써 보세요.'),
      algorithm(1024, '마지막 칸이 처음 칸으로 이어지는 이동을 나머지 연산으로 처리해 보세요.'),
      algorithm(1038, '규칙을 문장으로 먼저 쪼갠 뒤 그대로 코드로 옮겨 구현해 보세요.'),
    ],
    sort: [
      algorithm(1095, '정렬 기준을 두 단계로 정해 같은 점수일 때의 순서까지 지켜 보세요.'),
      algorithm(1036, '정렬하는 동안 자리가 바뀐 횟수가 어떻게 세어지는지 따라가 보세요.'),
      algorithm(12058, '무엇을 기준으로 정렬해야 이어 붙인 결과가 가장 커지는지 반례를 찾아보며 정해 보세요.'),
      algorithm(1102, '시작 시각으로 정렬한 뒤 앞에서부터 겹치는 구간을 합쳐 나가 보세요.'),
    ],
    bsearch: [
      algorithm(12005, '구간을 절반씩 줄이며 경계가 어긋나지 않게 하한과 상한을 갱신해 보세요.'),
      algorithm(13056, '같은 값이 여러 개일 때 처음 위치와 끝 위치를 각각 찾아 개수를 구해 보세요.'),
      algorithm(13044, '정답 값을 하나 가정하고 그 값이 가능한지 확인하는 함수를 이분 탐색에 얹어 보세요.'),
    ],
    recur: [
      algorithm(1033, '기저 조건과 한 단계 작은 문제로의 호출을 나누어 재귀 함수를 만들어 보세요.'),
      algorithm(1034, '원판이 하나 줄 때 횟수가 어떻게 변하는지 점화식으로 적고 재귀로 옮겨 보세요.'),
      algorithm(13041, '한 줄에 한 칸씩 놓아 보고 안 되면 되돌아오는 재귀로 모든 경우를 훑어 보세요.'),
      algorithm(14017, '거듭제곱을 반으로 나누는 재귀를 행렬에도 그대로 적용해 보세요.'),
    ],
    stackq: [
      algorithm(1104, '여는 괄호를 쌓고 닫는 괄호가 나올 때 꺼내며 짝을 맞춰 보세요.'),
      algorithm(12018, '먼저 들어온 것이 먼저 나가는 큐의 명령을 그대로 처리해 보세요.'),
      algorithm(18071, '스택에 값을 남겨 두고 더 큰 값이 나오면 꺼내며 각 칸의 다음 큰 값을 정해 보세요.'),
      algorithm(17008, '스택에 어떤 탑을 남겨 둘지 정해 한 번 훑는 동안 답을 구해 보세요.'),
    ],
    hash: [
      algorithm(1091, '딕셔너리에 단어별 횟수를 쌓아 세는 틀을 써 보세요.'),
      algorithm(1092, '집합으로 바꾸어 두 명단에 모두 있는 이름을 한 번에 가려 보세요.'),
      algorithm(12065, '횟수를 딕셔너리로 센 뒤 정렬 기준을 정해 상위 몇 개만 골라 보세요.'),
      algorithm(1109, '앞에서부터 합을 쌓으며 이미 본 값을 해시에 기억해 중복 확인을 빠르게 해 보세요.'),
    ],
  },
  'algo-intermediate': {
    graph: [
      algorithm(12004, '큐로 가까운 정점부터 방문하며 방문 표시를 어느 시점에 하는지 확인해 보세요.'),
      algorithm(1110, '관계 목록을 인접 리스트로 바꾸고 탐색을 시작한 횟수로 덩어리를 세어 보세요.'),
      algorithm(13012, '격자의 네 방향을 이웃으로 보고 BFS의 거리로 최단 칸 수를 구해 보세요.'),
      algorithm(14007, '방문 표시에 벽을 이미 부쉈는지를 상태로 더해 BFS를 확장해 보세요.'),
    ],
    shortest: [
      algorithm(13038, '우선순위 큐에서 가장 가까운 정점부터 꺼내며 거리를 확정해 보세요.'),
      algorithm(13052, '간선을 반복해서 완화하다가 음수 사이클을 어떻게 알아챌지 정해 보세요.'),
      algorithm(13051, '경유 정점을 하나씩 늘려 가며 모든 쌍의 거리를 갱신해 보세요.'),
      algorithm(1112, '정점 번호에 통행권을 썼는지를 더한 상태로 다익스트라를 돌려 보세요.'),
    ],
    unionfind: [
      algorithm(13009, '대표 원소를 찾아 합치고 같은 집합인지 묻는 연산을 직접 만들어 보세요.'),
      algorithm(13047, '간선을 가중치 순으로 보며 사이클이 생기지 않는 것만 유니온 파인드로 골라 보세요.'),
      algorithm(13036, '진입 차수가 0인 작업 중 사전순으로 가장 앞선 것을 고르도록 자료구조를 바꿔 보세요.'),
      algorithm(14004, '깊이를 맞춘 뒤 이진 점프로 두 정점의 공통 조상을 찾아 보세요.'),
    ],
    dp: [
      algorithm(12001, '지금 칸에 도착하는 경우를 상태로 정의하고 이전 칸들의 값으로 점화식을 세워 보세요.'),
      algorithm(13055, '마지막 칸을 어떻게 채우는지 경우를 나누어 점화식을 세워 보세요.'),
      algorithm(13010, '금액별 최소 개수를 표에 채워 가며 그리디가 틀리는 경우도 확인해 보세요.'),
      algorithm(13034, '물건을 한 번씩만 쓰도록 표를 채우는 순서를 정해 보세요.'),
    ],
    dpseq: [
      algorithm(12002, '각 칸에서 끝나는 가장 긴 증가 부분 수열의 길이를 점화식으로 구해 보세요.'),
      algorithm(12063, '삼각형의 각 칸에서 끝나는 경로의 최댓값을 위에서 아래로 채워 보세요.'),
      algorithm(13035, '두 문자열의 접두사 길이 쌍을 상태로 두고 표를 채워 보세요.'),
      algorithm(14006, '글자를 넣고 빼고 바꾸는 세 경우를 점화식에 담아 표의 첫 행과 열을 정해 보세요.'),
    ],
    range: [
      algorithm(12007, '누적 합 배열을 한 번 만들고 구간 합을 뺄셈 한 번으로 답해 보세요.'),
      algorithm(16006, '누적 합이 이미 나온 횟수를 해시에 쌓아 합이 K인 구간을 세어 보세요.'),
      algorithm(12055, '양수 배열에서 두 끝점을 밀어 가며 합이 한도를 넘지 않는 가장 긴 구간을 찾아 보세요.'),
      algorithm(12010, '윈도우가 한 칸 움직일 때 합을 어떻게 고치면 되는지 정해 보세요.'),
    ],
    answer: [
      algorithm(13044, '정답 값을 하나 가정하고 그 값으로 나눌 수 있는지 확인하는 함수에 이분 탐색을 얹어 보세요.'),
      algorithm(12060, '2진수에서 1의 개수와 자리를 비트 연산으로 다뤄 보세요.'),
      algorithm(1114, '방문한 도시 집합을 비트마스크로 두고 마지막 도시를 함께 상태에 넣어 보세요.'),
    ],
  },
  'algo-math': {
    induct: [
      algorithm(1034, '원판이 하나 줄 때의 횟수와 식을 세우고 귀납으로 맞는지 확인해 보세요.'),
      algorithm(13056, '하한과 상한을 찾는 반복마다 어떤 불변식이 유지되는지 적어 보세요.'),
    ],
    greedy: [
      algorithm(12058, '정렬 기준이 맞는지 반례를 찾아보고 두 수를 바꿔도 나빠지지 않는지 따져 보세요.'),
      algorithm(12062, '지금까지 닿을 수 있는 가장 먼 위치만 기억해도 충분한 이유를 생각해 보세요.'),
      algorithm(13011, '끝나는 시각이 빠른 순으로 고르는 선택이 왜 최적을 해치지 않는지 교환 논증으로 적어 보세요.'),
      algorithm(15006, '가장 작은 두 묶음부터 합치는 것이 왜 최적인지 교환 논증으로 설명해 보세요.'),
    ],
    asymp: [
      algorithm(16216, '지수를 반으로 줄이는 재귀의 점화식을 세우고 곱셈 횟수를 구해 보세요.'),
      algorithm(14017, '행렬 곱셈 비용까지 넣어 전체 시간이 어떻게 되는지 점화식으로 세워 보세요.'),
    ],
    amort: [
      algorithm(18071, '각 원소가 한 번 쌓이고 많아야 한 번 꺼내진다는 점으로 전체 비용을 세어 보세요.'),
      algorithm(17008, '스택에서 꺼내는 횟수를 전체로 묶어 한 번 훑는 비용을 상각으로 따져 보세요.'),
    ],
    count: [
      algorithm(1109, '접두사 합의 나머지가 같은 두 자리가 반드시 있는 이유를 비둘기집 원리로 설명해 보세요.'),
      algorithm(16222, '접두사 합을 X로 나눈 나머지가 같은 위치끼리 묶어 비둘기집 원리로 길이를 구해 보세요.'),
      algorithm(13040, '자리마다 남은 수 중 더 작은 것의 개수를 세어 순위를 곱셈 원리로 더해 보세요.'),
      algorithm(13057, '팩토리얼과 그 역원을 미리 구해 이항계수를 나머지 위에서 계산해 보세요.'),
    ],
    graph: [
      algorithm(15005, '트리의 간선이 n-1개라는 성질을 이용해 탐색하며 부모를 정해 보세요.'),
      algorithm(1110, '간선 수와 정점 수의 관계로 덩어리 수를 가늠하고 탐색 결과와 맞춰 보세요.'),
      algorithm(13005, '트리에서 가장 먼 정점의 성질을 이용해 지름을 두 번의 탐색으로 구해 보세요.'),
      algorithm(14015, '홀수 차수 정점의 수로 경로가 있을 조건을 먼저 확인해 보세요.'),
    ],
    project: [
      algorithm(1101, '두 포인터가 정답을 놓치지 않는다는 불변식을 적어 보세요.'),
      algorithm(1108, '위치마다 끝나는 최대 합을 세운 뒤 한 번 훑는 풀이가 왜 맞는지 증명으로 적어 보세요.'),
    ],
  },
  'algo-advanced': {
    rangeq: [
      algorithm(16313, '값이 바뀔 때 막대를 위로 고치고 접두 합을 아래로 더하는 펜윅 트리를 만들어 보세요.'),
      algorithm(16312, '점 갱신과 구간 합 질의를 세그먼트 트리의 노드로 나누어 처리해 보세요.'),
      algorithm(16401, '구간 전체에 더하기를 미루는 표시를 두어 구간 합 질의를 처리해 보세요.'),
      algorithm(1113, '구간 더하기와 구간 최솟값 질의에 느린 갱신을 얹어 보세요.'),
    ],
    advdp: [
      algorithm(15019, '구간 [i, j]를 상태로 두고 짧은 구간부터 채워 보세요.'),
      algorithm(14018, '사람 집합을 비트마스크로 두고 한 명씩 작업을 배정하며 비용을 더해 보세요.'),
      algorithm(14023, '각 부분집합의 값을 한 비트씩 늘려 가며 합산해 보세요.'),
    ],
    strings: [
      algorithm(14002, '실패 함수를 만들어 틀렸을 때 글자 쪽을 되돌리지 않고 이어서 비교해 보세요.'),
      algorithm(14009, '이미 구한 가장 오른쪽 일치 구간을 이용해 Z 배열을 채워 보세요.'),
      algorithm(15011, '모든 접미사를 사전순으로 세우는 접미사 배열을 만들어 보세요.'),
      algorithm(14010, '여러 패턴을 트라이로 합치고 실패 간선을 달아 한 번에 찾아 보세요.'),
    ],
    flow: [
      algorithm(13002, '되돌리는 칸을 둔 잔여 용량 그래프에서 증가 경로를 찾아 보세요.'),
      algorithm(13054, '양쪽 정점을 오가며 늘리는 경로를 찾는 이분 매칭을 만들어 보세요.'),
    ],
    scc: [
      algorithm(13050, '끝난 순서와 뒤집은 그래프를 이용해 강한 연결 요소를 묶어 보세요.'),
      algorithm(15016, '변수와 그 부정을 정점으로 두고 같은 묶음에 있는지로 모순을 판정해 보세요.'),
    ],
    geom: [
      algorithm(14013, '외적의 부호로 꺾이는 방향을 판정하며 껍질의 점을 걸러 내 보세요.'),
    ],
    numth: [
      algorithm(16002, '체로 N 이하의 소수를 한꺼번에 구해 보세요.'),
      algorithm(16216, '지수를 이진수로 읽어 곱셈 횟수를 로그로 줄여 보세요.'),
      algorithm(13057, '모듈러 역원과 빠른 거듭제곱으로 나눗셈을 나머지 위에서 처리해 보세요.'),
    ],
  },
  cpp: {
    streams: [
      algorithm(1002, 'cin으로 값을 차례로 읽고 cout으로 줄을 나누어 출력해 보세요.'),
      algorithm(1020, '입력 개수를 읽은 뒤 반복해서 cin으로 값을 받으며 최댓값과 위치를 같이 기억해 보세요.'),
    ],
    containers: [
      algorithm(11056, 'std::string의 글자를 하나씩 보며 map이나 배열로 개수를 세어 보세요.'),
      algorithm(16110, 'vector에 읽은 값을 담고 중복 없이 몇 가지인지 세어 보세요.'),
      algorithm(12015, 'std::map으로 값별 횟수를 세고 동률일 때의 규칙을 반영해 보세요.'),
    ],
    algos: [
      algorithm(12012, 'sort와 unique, lower_bound로 각 값의 순위를 구해 보세요.'),
      algorithm(12065, '빈도와 사전순을 함께 비교하는 람다를 sort에 넘겨 보세요.'),
      algorithm(13056, 'sorted vector에서 equal_range로 같은 값의 개수를 구해 보세요.'),
    ],
    eventproj: [
      algorithm(1038, '명령을 차례로 읽어 규칙에 맞지 않으면 상태를 바꾸지 않고 거절해 보세요.'),
      algorithm(1040, '주문마다 모든 품목을 먼저 검사해 하나라도 어긋나면 전체를 거절해 보세요.'),
    ],
  },
  sql: {
    start: [
      sql('sql-start-activities', '테이블에서 읽을 열을 고르고 활동 번호순으로 정렬해 보세요.'),
      sql('sql-start-count', '테이블의 전체 행 수를 한 값으로 계산해 보세요.'),
    ],
    read: [
      sql('sql-read-seminars', '조건에 맞는 행을 고르고 날짜와 번호로 정렬해 보세요.'),
      sql('sql-read-kinds', '활동 종류로 행을 묶고 그룹마다 개수를 세어 보세요.'),
    ],
    join: [
      sql('sql-join-attendance', '기록이 없는 활동도 남겨 활동별 출석 수를 계산해 보세요.'),
      sql('sql-join-people', '공통 키로 두 표를 연결해 세미나에 대응하는 출석 행을 찾아 보세요.'),
    ],
    practice: [
      sql('sql-practice-latest', '날짜가 같은 경우까지 포함해 가장 최근 활동을 고르는 기준을 정해 보세요.'),
      sql('sql-practice-empty', '출석 기록과 연결되지 않는 활동만 골라 보세요.'),
    ],
    analysis: [
      sql('sql-analysis-unique', '한 사람이 여러 행에 있을 때와 출석 기록이 없을 때의 집계 결과를 확인해 보세요.'),
      sql('sql-analysis-cte', 'CTE로 출석을 먼저 요약하고 그 결과에서 조건에 맞는 활동을 골라 보세요.'),
    ],
    integrity: [
      sql('sql-integrity-duplicates', '유일 제약을 두기 전에 활동과 참가 코드 조합이 중복되는 행을 찾아 보세요.'),
      sql('sql-integrity-status', '상태 열에서 허용 목록에 없거나 값이 비어 있는 행을 찾아 보세요.'),
    ],
  },
  'sql-intermediate': {
    subq: [sql('sql-intermediate-above-avg', '활동별 기록 수를 구한 뒤 서브쿼리에서 계산한 평균과 비교해 보세요.')],
    joins2: [
      sql('sql-intermediate-signup-vs-attend', '신청과 출석을 각각 먼저 집계해 조인으로 행이 불어나는 것을 막아 보세요.'),
      sql('sql-intermediate-noshow-codes', '출석 행이 없는 신청자를 찾아 조인에서 빠진 관계를 확인해 보세요.'),
    ],
    sets: [
      sql('sql-intermediate-both-activities', '두 조회 결과의 교집합으로 두 활동에 모두 참석한 회원을 찾아 보세요.'),
      sql('sql-intermediate-status-counts', '조건부 집계로 출석 상태별 개수를 한 행에 나란히 표시해 보세요.'),
    ],
    winmore: [
      sql('sql-intermediate-weekly-change', '윈도 함수로 바로 앞 회차를 읽어 출석 수의 증감을 계산해 보세요.'),
      sql('sql-intermediate-best-streak-a', '회차와 행 번호의 관계를 이용해 연속으로 출석한 구간을 묶어 보세요.'),
    ],
    recurse: [sql('sql-intermediate-mentor-subtree', '재귀 CTE로 멘토 트리를 따라가며 깊이를 계산해 보세요.')],
    design: [sql('sql-intermediate-venue-manager', '장소와 담당자 정보가 분리된 표를 조인해 집계에 필요한 열을 복원해 보세요.')],
    report: [sql('sql-intermediate-attend-rate', '출석 수와 비율을 계산하고 동률을 고려한 순위를 보고서에 추가해 보세요.')],
  },
  'cs-basics': {
    cs_bits: [ctf('crypto-binary-label', '8비트씩 나눈 이진 값을 바이트로 읽어 보세요.')],
    cs_hex: [ctf('crypto-hex-note', '16진수 두 자리씩을 한 바이트로 읽어 보세요.')],
    cs_bitop: [ctf('crypto-toy-xor', '간단한 비트 퍼즐에 XOR의 역연산 성질을 적용해 보세요.')],
    cs_endian: [ctf('misc-byte-order', '같은 바이트열을 서로 다른 바이트 순서로 읽어 결과를 비교해 보세요.')],
    cs_text: [ctf('crypto-base64-notebook', 'Base64로 표현된 데이터를 디코딩해 텍스트와 바이트의 관계를 확인해 보세요.')],
    cs_next: [ctf('crypto-layer-peel', '여러 겹으로 표현된 데이터를 한 단계씩 읽어 보세요.')],
  },
  security: {
    web: [ctf('web-cookie-attributes', '응답 기록에서 세션 쿠키에 적용된 보호 속성을 확인해 보세요.')],
    access: [ctf('web-role-visibility', '역할별 정책표와 실제 문서 공개 범위를 대조해 보세요.')],
    operate: [ctf('logs-first-unsigned-release', '배포 이벤트와 승인·서명 기록을 대조해 보세요.')],
    account: [ctf('web-session-expiry', '세션의 만료 조건과 접근 기록이 일치하는지 확인해 보세요.')],
    incident: [ctf('forensics-handoff-chain', '증거 인수인계 기록을 읽고 사건 조사 과정의 누락을 확인해 보세요.')],
    web_hacking: [ctf('web-role-visibility', '서버가 적용한 문서 공개 범위가 정책상 허용되는지 점검해 보세요.')],
    app_hacking: [ctf('app-backup-visibility', '앱 백업 정책을 읽고 민감한 항목에 적용되는지 점검해 보세요.')],
    log_analysis: [ctf('logs-utc-kst-review', 'UTC 로그와 KST 운영 기록을 같은 시간축에 맞춰 보세요.')],
    network_records: [ctf('network-flow-no-response', '흐름 기록에서 응답이 보이지 않는 요청을 찾아 보세요.')],
    forensics: [ctf('forensics-stable-copy', '원본과 복사본의 기록을 비교해 증거의 무결성을 판단해 보세요.')],
    crypto_basics: [ctf('crypto-toy-checksum', '간단한 검사값을 통해 변조 확인이라는 목적을 짚어 보세요.')],
    misc: [ctf('misc-percent-path', '퍼센트 인코딩된 경로를 되돌려 원래 문자열을 읽어 보세요.')],
  },
  network: {
    layers: [ctf('network-dns-identity-flow', '이름 해석과 연결에 남은 단서를 계층별로 읽어 보세요.')],
    transport: [ctf('network-flow-retry-join', '흐름 기록에서 재시도와 기존 연결을 구분해 보세요.')],
    dns: [ctf('network-dns-record-chain', 'DNS의 CNAME 레코드를 이어 실제 서비스 이름을 찾아 보세요.')],
    httptls: [ctf('network-tls-san-coverage', '접속 주소가 인증서의 이름 범위에 포함되는지 판단해 보세요.')],
    firewall: [ctf('network-health-port-label', '관찰된 포트와 서비스 명세의 포트를 대조해 보세요.')],
    project: [ctf('forensics-pcap-notes', '패킷 캡처에서 HTTP 요청을 찾아 실습 노트와 대조해 보세요.')],
  },
  'secure-coding': {
    authn: [ctf('web-cookie-attributes', '세션 쿠키가 강의에서 소개한 보호 조건을 만족하는지 점검해 보세요.')],
    authz: [ctf('web-role-visibility', '객체의 접근 결과가 역할별 정책과 맞는지 검토해 보세요.')],
    files: [ctf('forensics-signature-extension', '파일 머리말을 읽어 확장자와 실제 파일 형식이 맞는지 확인해 보세요.')],
    secrets: [ctf('app-local-secret-check', '로컬에 저장된 값 중 민감한 값을 분류해 보세요.')],
    review: [ctf('web-multi-cache-audit', '개인 응답의 공개 범위와 캐시 정책을 함께 검토해 보세요.')],
  },
  crypto: {
    goals: [ctf('crypto-toy-checksum', '검사값을 계산해 데이터가 바뀌었는지 확인하는 목적을 살펴보세요.')],
    classic: [ctf('crypto-caesar-five', '카이사르 치환의 순환 이동을 짧은 문구에 적용해 보세요.')],
    hash: [ctf('crypto-digest-candidates', '공개된 예제의 SHA-256을 계산해 주어진 해시와 비교해 보세요.')],
  },
  'web-hacking': {
    wh_http: [ctf('web-response-type', 'HTTP 응답의 Content-Type이 API 명세와 일치하는지 확인해 보세요.')],
    wh_auth: [ctf('web-cookie-attributes', '세션을 담는 쿠키의 보안 속성을 읽어 보세요.')],
    wh_access: [ctf('web-role-visibility', '문서의 역할별 공개 범위를 정책에 따라 판정해 보세요.')],
    wh_defense: [ctf('web-multi-cache-audit', '비공개 응답의 보안 설정을 여러 기록에서 검토해 보세요.')],
  },
  'app-hacking': {
    apk: [ctf('app-manifest-component', 'AndroidManifest에서 구성 요소의 공개 범위를 확인해 보세요.')],
    storage: [ctf('app-backup-visibility', '앱 백업에 민감한 정보가 포함되지 않는지 점검해 보세요.')],
    network: [ctf('app-cleartext-release-domain', '릴리스 설정의 평문 통신 허용 범위를 읽어 보세요.')],
    ios: [ctf('app-ios-ats-weakest-domain', 'Info.plist의 전송 보안 예외 설정을 검토해 보세요.')],
  },
  'system-hacking': {
    sh_detect: [ctf('logs-timezone-audit-order', '서로 다른 시간대의 감사 이벤트를 발생 순서대로 정렬해 보세요.')],
    sh_harden: [ctf('logs-first-unsigned-release', '배포 기록을 검토하고 승인 절차에서 빠진 항목을 찾아 보세요.')],
  },
  'log-analysis': {
    formats: [ctf('logs-session-order', '구조화된 세션 기록을 읽고 순서를 복원해 보세요.')],
    cli: [ctf('logs-dedupe-client-events', '텍스트 기록을 정렬하고 중복을 제거해 실제 이벤트 수를 세어 보세요.')],
    timeline: [ctf('logs-utc-kst-review', 'UTC와 KST 기록을 같은 시간대로 바꿔 시각을 비교해 보세요.')],
    authattack: [ctf('logs-ssh-bruteforce-success', '인증 실패와 뒤이은 성공의 시각과 계정을 대조해 보세요.')],
    webattack: [ctf('logs-request-id-error-cause', '요청 ID로 접근 로그와 앱 로그를 연결해 오류 원인을 찾아 보세요.')],
    pyagg: [ctf('logs-windowed-failure-rate', '정해진 시간 구간에서 중복을 제외한 실패율을 계산해 보세요.')],
    detect: [ctf('logs-reviewed-unobserved', '승인, 배포, 관측 기록을 교차 확인해 빠진 사건을 찾아 보세요.')],
  },
  forensics: {
    principles: [ctf('forensics-stable-copy', '원본과 복사본의 무결성 기록을 비교해 보세요.')],
    signatures: [ctf('forensics-magic-mismatch', '확장자와 매직 바이트가 서로 다를 때 파일 형식을 판별해 보세요.')],
    metadata: [ctf('forensics-exif-gps', 'EXIF의 좌표 정보를 읽고 메타데이터를 해석해 보세요.')],
    timeline: [ctf('forensics-mactime-deleted', '생성과 삭제의 시각을 기준으로 파일 사건을 정렬해 보세요.')],
    artifacts: [ctf('forensics-chrome-webkit', '브라우저 기록의 시각 형식을 변환해 방문 흔적을 찾아 보세요.')],
    network: [ctf('forensics-pcap-notes', '패킷 캡처에서 HTTP 통신 기록을 찾아 보세요.')],
    stego: [ctf('stego-lsb-pixel-table', '픽셀 값의 하위 비트를 모아 숨겨진 정보를 읽어 보세요.')],
    wireshark: [ctf('forensics-pcap-notes', '패킷 캡처를 열고 원하는 HTTP 요청만 찾아 보세요.')],
  },
  misc: {
    encoding: [ctf('crypto-base-zoo', 'Base 계열의 표기 특징을 비교하고 각각을 디코딩해 보세요.')],
    cipher: [ctf('crypto-rot13-banner', '짧은 문구에서 알파벳의 순환 치환을 되돌려 보세요.')],
    fileformat: [ctf('misc-byte-order', '바이트 순서가 16비트 값의 읽기에 어떤 차이를 만드는지 확인해 보세요.')],
    automate: [ctf('crypto-layer-peel', '여러 겹의 인코딩을 한 단계씩 처리하는 작업을 자동화해 보세요.')],
    regex_tables: [ctf('misc-regex-hunt', '정규식으로 조건을 충족하는 행만 골라 보세요.')],
    vm_esolang: [ctf('misc-tiny-vm', '간단한 명령 집합의 동작을 따라 가상 기계의 상태를 추적해 보세요.')],
    symbols: [ctf('misc-morse-words', '점과 선의 조합과 단어 경계를 읽어 문구로 옮겨 보세요.')],
  },
  'crypto-math': {
    gcd: [
      algorithm(11023, '유클리드 알고리즘을 직접 구현해 두 수의 최대공약수를 구해 보세요.'),
      algorithm(12023, '두 수의 최대공약수를 배열 전체로 이어 가며 같은 계산을 반복해 보세요.'),
    ],
    fermat: [
      algorithm(16012, '큰 지수를 곱셈 횟수가 적은 빠른 거듭제곱으로 계산하며 나머지를 유지해 보세요.'),
      algorithm(16216, '법이 큰 소수일 때도 빠른 거듭제곱이 시간 안에 끝나는지 확인해 보세요.'),
    ],
    crtprime: [algorithm(11051, '나눗셈으로 소수 여부를 판별할 때 어디까지 나누면 충분한지 정해 보세요.')],
    rsamath: [
      ctf('crypto-number-shifts', '지수가 작고 패딩이 없을 때 나머지 연산이 일어나지 않는 조건을 이용해 보세요.'),
      ctf('crypto-column-read', '같은 모듈러스와 서로소인 두 지수로 만든 암호문 쌍이 주는 정보를 이용해 보세요.'),
      ctf('crypto-rsa-fermat', '두 소수의 거리가 가까울 때 모듈러스를 인수분해하는 방법을 적용해 보세요.'),
    ],
  },
  reversing: {
    rv_x86: [ctf('reversing-asm-xor-single', '검사 함수를 디스어셈블해 레지스터와 비교 명령이 허용하는 입력을 계산해 보세요.')],
    rv_ghidra: [ctf('reversing-nm-call-order', '심볼과 전역 데이터의 함수 포인터 표를 따라 실제로 호출되는 함수를 확인해 보세요.')],
    rv_patterns: [
      ctf('reversing-py-dis-keycheck', '컴파일된 파이썬 코드 객체를 열어 키 검사가 기대하는 값을 읽어 보세요.'),
      ctf('reversing-il-reverse-xor', '.NET 실행 파일을 디컴파일해 XOR이 섞인 검사를 되돌려 보세요.'),
      ctf('reversing-asm-rol-table', '최적화된 반복문 속 회전과 표 참조를 가역 변환으로 풀어 보세요.'),
      ctf('reversing-antidebug-table', '디버거 감지에 따라 비교 대상이 달라지는 분기를 찾아 보세요.'),
    ],
  },
  app: {
    check: [ctf('app-accessibility-check', '레이아웃 XML에서 이름, 보이는 상태, 누르는 영역 기준을 모두 만족하는 버튼을 골라 보세요.')],
    offline: [ctf('app-sync-retry', '재전송으로 같은 일이 여러 번 기록될 때 처리가 확정된 기록만 구별해 보세요.')],
  },
  'app-intermediate': {
    cache: [
      ctf('app-offline-ack', '오프라인 작업 목록에서 서버 확인이 끝난 일과 실패한 일을 구분해 보세요.'),
      ctf('app-sync-retry', '여러 번 재전송된 작업 중 서버가 확인한 기록을 중복 없이 찾아 보세요.'),
    ],
    quality: [ctf('app-accessibility-check', '접근성 점검표의 이름과 누르는 영역 기준을 레이아웃에 적용해 보세요.')],
  },
  'web-advanced': {
    cache: [
      ctf('web-cache-policy', '응답 헤더의 Cache-Control 지시어로 개인 화면이 공유 캐시에 남지 않는지 확인해 보세요.'),
      ctf('web-private-cache', '회원별 화면에 필요한 캐시 지시어가 모두 있는 응답을 골라 보세요.'),
      ctf('web-multi-cache-audit', '개인별 문서가 담긴 응답 중 캐시 설정이 부족한 것을 찾아 보세요.'),
    ],
    secure: [
      ctf('web-cookie-attributes', '쿠키 속성 세 가지를 모두 만족하는 세션 쿠키를 골라 보세요.'),
      ctf('web-cors-reflect-audit', 'CORS 응답 헤더를 읽고 출처를 그대로 되돌려 주는 위험한 설정을 구별해 보세요.'),
    ],
  },
  'linux-basics': {
    lx_tools: [
      ctf('logs-cron-encoded-persistence', 'grep으로 로그에서 예약 작업 줄만 골라 낸 뒤 반복되는 항목을 찾아 보세요.'),
      ctf('logs-ssh-bruteforce-success', 'grep, cut, sort, uniq로 같은 주소의 실패 횟수를 세고 성공한 계정을 찾아 보세요.'),
    ],
  },
}

export function chapterProblemsFor(courseId: string, chapterId: string): readonly ChapterProblemReference[] {
  return Object.hasOwn(chapterProblems, courseId) && Object.hasOwn(chapterProblems[courseId], chapterId)
    ? chapterProblems[courseId][chapterId]
    : []
}

export function hasChapterProblems(courseId: string): boolean {
  return Object.hasOwn(chapterProblems, courseId) && Object.values(chapterProblems[courseId]).some((problems) => problems.length > 0)
}

type RelatedChapter = { courseId: string; chapterId: string; chapterNumber: number }
const relatedChapters = new Map<string, RelatedChapter[]>()

for (const [courseId, chapters] of Object.entries(studyOutline)) {
  chapters.forEach(({ id: chapterId, title }, index) => {
    const labelNumber = /^(\d+)\./.exec(title)?.[1]
    const chapterNumber = labelNumber === undefined ? index + 1 : Number(labelNumber)
    for (const problem of chapterProblemsFor(courseId, chapterId)) {
      const kind = problem.kind === 'exercise' ? 'algorithm' : problem.kind
      const id = problem.kind === 'exercise' ? numberedProblemNumber(problem.id) : problem.id
      if (id === undefined || (kind !== 'algorithm' && kind !== 'ctf')) continue

      // A chapter may recommend a problem by either its exercise ID or its permanent judge number.
      const key = `${kind}:${id}`
      const links = relatedChapters.get(key) ?? []
      if (!links.some((link) => link.courseId === courseId && link.chapterId === chapterId)) {
        links.push({ courseId, chapterId, chapterNumber })
      }
      relatedChapters.set(key, links)
    }
  })
}

export function relatedChaptersFor(kind: 'algorithm' | 'ctf', id: string | number): RelatedChapter[] {
  return relatedChapters.get(`${kind}:${id}`) ?? []
}
