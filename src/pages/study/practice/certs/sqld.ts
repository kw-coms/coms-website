import type { ChoiceQuestion } from '../bank'
import { p, q } from './helpers'
import type { CertificationSection, CertificationTrack } from '../certificationTypes'
import { sqldSectionsA } from './sqld-sec-a'
import { sqldSectionsB } from './sqld-sec-b'
import { sqldSectionsC } from './sqld-sec-c'
import { sqldSectionsD } from './sqld-sec-d'
import { sqldQuestionsB } from './sqld-questions-b'


export const sqldStarterQuestions: ChoiceQuestion[] = [
  { id: 'sqld-key', chapter: '식별자', prompt: '회원 테이블에서 각 회원을 안정적으로 구별하려면 어떤 열이 적절할까요?', choices: ['고유 회원 ID', '이름만', '가입 월만'], answer: 0, explanation: '주식별자는 유일하고 변하지 않아야 합니다. 고유 회원 ID가 그 조건을 채웁니다. 이름은 동명이인이 있고 바뀔 수 있으며, 가입 월은 같은 달에 가입한 회원이 여럿이라 구별하지 못합니다.' },
  { id: 'sqld-fk', chapter: '관계', prompt: '출석 기록이 존재하는 회원만 가리키게 하려면?', choices: ['자유 텍스트 이름', '회원 ID 외래키', '작성 시각만'], answer: 1, explanation: '외래키(FK)는 자식 행이 부모 테이블에 실제로 있는 값만 참조하게 하는 참조 무결성 장치입니다. 자유 텍스트 이름은 오타와 동명이인을 막지 못하고, 작성 시각은 회원과 아무 관계가 없습니다.' },
  { id: 'sqld-join', chapter: '조인', prompt: '출석이 없는 회원도 전체 목록에 표시하려면?', choices: ['출석에서 회원으로 INNER JOIN만', '출석 테이블만 조회', '회원에서 출석으로 LEFT JOIN'], answer: 2, explanation: 'LEFT JOIN은 왼쪽(회원)의 모든 행을 보존하고 짝이 없으면 오른쪽 열을 NULL로 채웁니다. INNER JOIN은 짝이 있는 행만 남기므로 출석 없는 회원이 사라지고, 출석 테이블만 조회하면 회원 정보 자체가 없습니다.' },
  { id: 'sqld-count', chapter: 'GROUP BY·HAVING 절', prompt: '모임별 출석 인원을 계산할 때 사용할 집계 함수는?', choices: ['ORDER BY', 'COUNT', 'LIMIT'], answer: 1, explanation: 'COUNT는 그룹별 행 수를 세는 집계 함수입니다. ORDER BY는 정렬 절이지 집계 함수가 아니고, LIMIT는 반환 행 수를 자르는 절이라 개수를 계산하지 않습니다.' },
  { id: 'sqld-null', chapter: 'Null 속성의 이해', prompt: 'LEFT JOIN 결과에 출석 기록이 없는 회원은 출석 열이 무엇으로 나타날까요?', choices: ['항상 0', '항상 빈 문자열', 'NULL'], answer: 2, explanation: '짝을 찾지 못한 행의 오른쪽 테이블 열은 NULL로 채워집니다. 0이나 빈 문자열은 실제로 저장된 값이며 JOIN이 자동으로 만들어 주지 않습니다. 필요하면 COALESCE나 NVL로 바꿔 표시합니다.' },
  { id: 'sqld-unique', chapter: '제약조건', prompt: '같은 회원이 같은 모임에 출석 기록을 두 번 남기지 않게 하려면?', choices: ['날짜를 제목에 추가', '모임 ID와 회원 ID의 UNIQUE 제약', '화면에서 버튼만 숨기기'], answer: 1, explanation: '(모임 ID, 회원 ID) 조합에 UNIQUE(또는 PK) 제약을 걸면 DB가 중복 입력을 거부합니다. 제목에 날짜를 넣어도 같은 조합이 두 번 들어갈 수 있고, 버튼 숨기기는 화면 처리일 뿐 직접 호출을 막지 못합니다.' },
]

const sections: CertificationSection[] = [...sqldSectionsA, ...sqldSectionsB, ...sqldSectionsC, ...sqldSectionsD]

export const sqld: CertificationTrack = {
  id: 'sqld', title: 'SQLD', provider: '한국데이터산업진흥원',
  officialUrl: 'https://www.dataq.or.kr/',
  examNote: '출처: 한국데이터산업진흥원 SQL개발자 안내(dataq.or.kr/www/sub/a_04.do, 2026-12 조회). 필기만 있으며 2과목 50문항 전부 객관식(단답형 없음), 90분입니다. 데이터 모델링의 이해 10문항(20점), SQL 기본 및 활용 40문항(80점)이고 문항당 2점입니다. 합격은 총점 60점 이상이며 과목별 40% 미만이면 과락입니다(1과목 8점 미만, 2과목 32점 미만). 공식 출제 항목에 SQL 최적화 원리는 없고, 공식 안내는 특정 DBMS를 지정하지 않으므로 이 코스는 Oracle과 SQL Server 표기를 함께 다룹니다(ROWNUM/TOP, NVL/ISNULL 등). 2027년 개정 공지는 확인하지 못했으며 최신 공고는 공식 사이트에서 확인하세요. 이 코스의 객관식 문제는 기존 문제가 학습 편의상 3지선다, 새로 더한 문제는 실제 시험처럼 4지선다이고, 직접 실행 연습은 추가 학습용이며 이 코스의 필기 문제는 COM’s 원본입니다.',
  sections,
  questions: [...sqldStarterQuestions,
    // T1 데이터 모델링의 이해
    q('sqld-model-stage', '데이터모델의 이해', '모델링 3단계 중 특정 DBMS의 데이터 타입과 인덱스를 정하고 성능을 고려하는 단계는?', ['개념적 모델링', '논리적 모델링', '물리적 모델링'], 2, '물리적 모델링은 실제 DBMS에 맞춰 테이블, 데이터 타입, 인덱스, 파티션을 정하는 단계입니다. 개념적 모델링은 핵심 엔터티와 관계만, 논리적 모델링은 키와 속성과 정규화를 다루며 둘 다 DBMS와 무관합니다.'),
    q('sqld-model-feature', '데이터모델의 이해', '모델링의 특징에 해당하지 않는 것은?', ['추상화', '단순화', '복잡화'], 2, '모델링은 현실을 간결하게 표현하는 추상화, 쉽게 이해시키는 단순화, 애매함 없이 기술하는 명확화를 특징으로 합니다. 복잡화는 모델링의 특징이 아니라 오히려 모델링이 줄이려는 대상입니다.'),
    q('sqld-schema-indep', '데이터모델의 이해', '개념 스키마가 변경되어도 외부 스키마에는 영향이 없도록 보장하는 것은?', ['위치 독립성', '물리적 독립성', '논리적 독립성'], 2, '논리적 독립성은 개념 스키마 변경이 외부 스키마(사용자 뷰)에 영향을 주지 않는 성질입니다. 물리적 독립성은 내부 스키마 변경이 개념 스키마에 영향을 주지 않는 것이고, 위치 독립성은 3층 스키마의 독립성 구분에 없는 용어입니다.'),
    q('sqld-erd-order', '데이터모델의 이해', 'ERD 작성 절차에서 가장 먼저 하는 일은?', ['엔터티를 그린다', '관계 설정', '관계명 기술'], 0, 'ERD는 엔터티를 도출해 그리는 것으로 시작해 배치, 관계 설정, 관계명, 참여도, 필수 여부 순으로 진행합니다. 관계 설정과 관계명 기술은 엔터티가 있어야 가능하므로 뒤에 옵니다.'),
    q('sqld-model-view', '데이터모델의 이해', '업무가 "어떤 데이터와 관련이 있는가(What)"에 초점을 맞추는 모델링 관점은?', ['상관 관점', '프로세스 관점', '데이터 관점'], 2, '데이터 관점은 업무와 관련된 데이터와 그 관계를 봅니다. 프로세스 관점은 업무가 실제 하는 일(How), 상관 관점은 처리하는 일에 따라 데이터가 받는 영향(Interaction)을 다루므로 What과 맞지 않습니다.'),
    // T2
    q('sqld-entity-req', '엔터티', '엔터티가 갖추어야 할 요건으로 옳지 않은 것은?', ['업무에서 필요하고 식별자로 구분된다', '인스턴스가 한 개만 존재해도 충분하다', '속성을 가지며 다른 엔터티와 관계가 있다'], 1, '엔터티는 인스턴스(행)가 두 개 이상이어야 의미 있는 집합이 됩니다. 한 개뿐이면 엔터티가 아니라 속성값이나 상수에 가깝습니다. 나머지 두 보기는 올바른 요건입니다.'),
    q('sqld-entity-type', '엔터티', '발생 시점에 따른 엔터티 분류에서 고객·상품 같은 기본 엔터티에서 발생하며 주문, 계약, 계좌처럼 업무의 중심 역할을 하는 것은?', ['기본 엔터티', '중심 엔터티', '행위 엔터티'], 1, '중심 엔터티는 기본 엔터티로부터 발생하며 업무에서 핵심적인 역할을 하는 엔터티로 주문, 계약, 계좌가 대표 예입니다. 기본 엔터티는 독립 발생(고객, 상품)이고, 행위 엔터티는 두 개 이상의 부모에서 발생해 이력·내역이 쌓이는 주문목록, 계약진행이력 같은 엔터티라 이 설명에 맞지 않습니다.'),
    q('sqld-attr-derived', '속성', '주문 금액의 합계처럼 다른 속성으로부터 계산해 얻을 수 있는 속성은?', ['파생 속성', '기본 속성', '설계 속성'], 0, '파생 속성은 다른 속성에서 계산되는 값입니다. 기본 속성은 업무에서 원래 있던 값, 설계 속성은 일련번호나 코드처럼 설계 과정에서 만든 값입니다. 파생 속성은 일관성 문제로 꼭 필요한 경우에만 저장합니다.'),
    q('sqld-multi-valued', '속성', '한 회원에게 여러 개의 전화번호가 있을 때 올바른 모델링은?', ['전화번호1, 전화번호2, 전화번호3 열을 둔다', '쉼표로 구분해 한 열에 저장한다', '전화번호를 별도 엔터티로 분리해 1:M으로 연결한다'], 2, '다중값 속성은 별도 엔터티로 분리해 1:M 관계로 연결하는 것이 정규화에 맞습니다. 열을 반복하면 개수에 제한이 생기고, 쉼표 저장은 원자값이 아니라서 검색과 갱신이 어렵습니다.'),
    q('sqld-rel-card', '관계', '학생과 과목이 서로 여러 개를 가질 수 있는 관계를 부르는 말은?', ['1:1', '1:M', 'M:N'], 2, '양쪽이 서로 여러 개와 연결되는 관계는 M:N이며 교차 엔터티로 풀어야 합니다. 1:1은 서로 하나씩, 1:M은 한쪽만 여러 개이므로 해당하지 않습니다.'),
    q('sqld-ident-rel', '식별자', '부모의 주식별자가 자식의 주식별자로 상속되는 관계를 무엇이라 합니까?', ['선택 관계', '비식별 관계', '식별 관계'], 2, '식별 관계는 부모 PK가 자식의 PK에 포함되며 실선으로 그립니다. 비식별 관계는 부모 PK가 자식의 일반 속성(FK)으로만 내려가고 점선입니다. 선택 관계는 존재 선택성을 뜻하는 별개의 개념입니다.'),
    q('sqld-ident-feature', '식별자', '주식별자의 특징으로 옳지 않은 것은?', ['값이 NULL이어도 된다', '인스턴스를 유일하게 구분한다', '가능하면 최소한의 속성으로 구성한다'], 0, '주식별자는 존재성 때문에 NULL이면 안 됩니다. 유일성(인스턴스 구분)과 최소성(필요한 최소 속성)은 올바른 조건입니다. NULL을 허용하면 인스턴스를 식별하지 못합니다.'),
    // T3
    q('sqld-anomaly', '정규화', '정규화의 직접적인 목적으로 가장 알맞은 것은?', ['인덱스 수 증가', '조인을 늘려 조회 속도 향상', '이상 현상 제거와 데이터 중복 최소화'], 2, '정규화는 삽입·갱신·삭제 이상과 중복을 줄이기 위한 것입니다. 정규화하면 오히려 조인이 늘어 조회가 느려질 수 있고, 인덱스 수는 정규화의 목적과 관계없습니다.'),
    q('sqld-norm-1nf', '정규화', '한 칸에 값이 여러 개 들어 있거나 같은 속성이 반복되는 것을 제거하는 정규화 단계는?', ['제3정규형', '제2정규형', '제1정규형'], 2, '제1정규형은 모든 속성이 원자값을 갖도록 반복 그룹과 다중값을 제거합니다. 제2정규형은 부분 함수 종속, 제3정규형은 이행 함수 종속을 제거하므로 설명에 맞지 않습니다.'),
    q('sqld-bcnf', '정규화', '모든 결정자가 후보키가 되도록 만드는 정규형은?', ['제3정규형', 'BCNF', '제1정규형'], 1, 'BCNF는 모든 결정자가 후보키여야 한다는 조건으로 3NF보다 엄격합니다. 제3정규형은 이행 종속 제거, 제1정규형은 원자값 보장이라 후보키 결정자 조건과 다릅니다.'),
    q('sqld-denorm-proc', '정규화', '반정규화를 수행하기 전에 먼저 검토할 방법으로 알맞지 않은 것은?', ['인덱스 조정과 뷰 활용', '파티셔닝과 응용 로직 보완', '곧바로 중복 컬럼 추가'], 2, '반정규화는 일관성 비용이 있어 다른 방법으로 해결되지 않을 때 마지막에 적용합니다. 인덱스, 뷰, 파티셔닝, 응용 로직 보완이 먼저이며 곧바로 중복 컬럼을 추가하는 것은 순서에 어긋납니다.'),
    q('sqld-denorm-tech', '정규화', '컬럼 수준의 반정규화 기법에 해당하는 것은?', ['테이블 수평 분할', '중복 컬럼 추가', '1:1 관계 테이블 병합'], 1, '중복 컬럼 추가는 컬럼 반정규화입니다. 수평 분할과 1:1 관계 병합은 테이블 수준의 반정규화 기법으로 분류되므로 컬럼 수준과 구분해야 합니다.'),
    q('sqld-subtype', '정규화', '슈퍼타입과 서브타입 변환에서 서브타입이 적고 처리가 한 번에 이뤄질 때 일반적으로 선택하는 방식은?', ['슈퍼타입 하나로 통합', '서브타입별로 모두 개별 테이블', '아무 변환도 하지 않는다'], 0, '데이터 양이 적고 서브타입을 한 번에 처리하는 경우는 하나의 테이블로 통합해 조인을 줄입니다. 서브타입별로 완전히 분리하면 조인과 UNION이 필요해지고 변환을 하지 않으면 물리 테이블이 정해지지 않습니다.'),
    // T4
    q('sqld-trans-acid', '모델이 표현하는 트랜잭션의 이해', '커밋된 트랜잭션의 결과가 장애가 나도 영구히 보존되는 성질은?', ['원자성', '일관성', '지속성'], 2, '지속성(Durability)은 커밋된 결과가 시스템 장애 후에도 유지되는 성질입니다. 원자성은 전부 또는 전무, 일관성은 수행 전후 무결성 유지이므로 영구 보존과는 다릅니다.'),
    q('sqld-isolation', '모델이 표현하는 트랜잭션의 이해', '커밋되지 않은 다른 트랜잭션의 변경 값을 읽는 현상은?', ['Non-Repeatable Read', 'Phantom Read', 'Dirty Read'], 2, 'Dirty Read는 아직 커밋되지 않은 데이터를 읽는 현상입니다. Non-Repeatable Read는 같은 행을 두 번 읽을 때 값이 달라지는 것, Phantom Read는 같은 조건에서 행 집합이 달라지는 것입니다.'),
    q('sqld-null-arith', 'Null 속성의 이해', 'sal이 100이고 comm이 NULL일 때 SELECT sal + comm의 결과는?', ['NULL', '100', '0'], 0, 'NULL이 섞인 산술 연산의 결과는 항상 NULL입니다. NULL을 0으로 보지 않으므로 100도 0도 아니며, 100을 얻으려면 sal + COALESCE(comm, 0)처럼 NULL을 대체해야 합니다.'),
    q('sqld-null-3val', 'Null 속성의 이해', 'WHERE 조건의 평가 결과가 UNKNOWN일 때 그 행은?', ['결과에서 제외된다', '결과에 포함된다', '오류가 발생한다'], 0, 'WHERE는 TRUE인 행만 통과시키므로 UNKNOWN 행은 FALSE와 같이 제외됩니다. 오류가 나지도 않고 포함되지도 않습니다. 그래서 NULL이 섞인 비교는 의도한 행이 빠질 수 있습니다.'),
    q('sqld-null-nvl2', 'Null 속성의 이해', 'NVL2(comm, 1, 0)에서 comm이 NULL이 아닌 값일 때의 결과는?', ['0', '1', 'comm 값'], 1, 'NVL2(a, b, c)는 a가 NULL이 아니면 b, NULL이면 c를 반환합니다. comm이 NULL이 아니면 b인 1입니다. 0은 NULL일 때의 값이고, comm 값 자체는 반환되지 않습니다.'),
    q('sqld-artificial-id', '본질식별자 vs 인조식별자', '일련번호처럼 업무에는 없지만 편의상 만들어 쓰는 식별자는?', ['본질식별자', '인조식별자', '보조식별자'], 1, '인조식별자는 업무적으로 본질은 없지만 편의상 만든 대리키입니다. 본질식별자는 업무에서 자연 발생한 값이고 보조식별자는 주식별자는 아니지만 인스턴스를 구분할 수 있는 식별자입니다.'),
    // T5
    q('sqld-between', 'WHERE 절', 'WHERE sal BETWEEN 200 AND 300과 같은 조건은?', ['sal > 200 AND sal < 300', 'sal >= 200 AND sal <= 300', 'sal >= 200 OR sal <= 300'], 1, 'BETWEEN은 양쪽 경계를 포함하므로 sal >= 200 AND sal <= 300과 같습니다. 경계를 뺀 첫째 보기는 틀리고, OR로 연결한 셋째 보기는 모든 값이 만족해 의미가 달라집니다.'),
    q('sqld-and-or', 'WHERE 절', 'WHERE deptno = 10 OR deptno = 20 AND sal > 300에서 먼저 계산되는 연산은?', ['deptno = 10 OR deptno = 20', 'deptno = 20 AND sal > 300', '왼쪽부터 순서대로'], 1, 'AND가 OR보다 우선순위가 높아 deptno = 20 AND sal > 300이 먼저 계산됩니다. 왼쪽부터 순서대로 계산하지 않으며 OR 부분을 먼저 계산하려면 괄호가 필요합니다.'),
    q('sqld-substr', '함수', "SUBSTR('DATABASE', 3, 4)의 결과는?", ['ATAB', 'TABA', 'TA'], 1, "SUBSTR는 3번째 글자부터 4글자를 가져옵니다. DATABASE의 3번째는 T이므로 T, A, B, A로 TABA입니다. ATAB는 시작을 2로 본 결과이고 TA는 길이를 2로 본 결과입니다."),
    q('sqld-case', '함수', 'CASE WHEN 조건에 하나도 맞지 않고 ELSE도 없을 때 반환값은?', ['NULL', '0', '오류'], 0, 'CASE에서 일치하는 WHEN이 없고 ELSE가 생략되면 NULL이 반환됩니다. 0이나 오류가 아니므로 모든 경우를 처리하려면 ELSE를 명시합니다.'),
    q('sqld-nullif', '함수', 'NULLIF(10, 10)의 결과는?', ['10', '0', 'NULL'], 2, 'NULLIF(a, b)는 두 값이 같으면 NULL, 다르면 a를 반환합니다. 10과 10은 같으므로 NULL입니다. 10이나 0이 되는 함수가 아닙니다.'),
    // T6
    q('sqld-order-exec', '관계형 데이터베이스 개요', '다음 중 SELECT 문이 처리되는 순서로 올바른 것은?', ['FROM → GROUP BY → WHERE → HAVING → ORDER BY → SELECT', 'SELECT → FROM → WHERE → GROUP BY → HAVING → ORDER BY', 'FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY'], 2, 'SQL의 논리적 처리 순서는 FROM, WHERE, GROUP BY, HAVING, SELECT, ORDER BY입니다. SELECT를 맨 먼저 놓거나 GROUP BY를 WHERE 앞에 두면 순서가 틀리며 별칭 사용 가능 범위도 설명되지 않습니다.'),
    q('sqld-group-select', 'GROUP BY·HAVING 절', 'SELECT deptno, ename, SUM(sal) FROM EMP GROUP BY deptno; 가 오류인 이유는?', ['SUM은 GROUP BY와 쓸 수 없어서', 'ename이 GROUP BY에도 집계 함수에도 없어서', 'deptno가 정수여서'], 1, 'GROUP BY를 쓰면 SELECT에는 그룹 열과 집계 함수만 올 수 있습니다. ename은 한 부서에 여러 값이 있어 하나로 정해지지 않아 오류입니다. SUM은 GROUP BY와 함께 쓰는 대표 함수입니다.'),
    q('sqld-where-agg', 'GROUP BY·HAVING 절', '그룹 조건(집계 결과) 비교를 쓸 수 있는 절은?', ['HAVING', 'WHERE', 'FROM'], 0, '집계 함수를 사용하는 조건은 HAVING에서 씁니다. WHERE는 그룹 전에 처리되어 집계 결과를 알 수 없고, FROM은 대상 테이블을 지정하는 절이라 조건을 쓰는 곳이 아닙니다.'),
    q('sqld-orderby-alias', 'ORDER BY 절', 'SELECT 절에서 정한 별칭을 사용할 수 있는 절은?', ['WHERE', 'GROUP BY', 'ORDER BY'], 2, 'ORDER BY는 SELECT 이후에 처리되어 별칭을 쓸 수 있습니다. WHERE와 GROUP BY는 SELECT보다 먼저 처리되어 별칭이 아직 정해지지 않았으므로 쓸 수 없습니다(표준).'),
    q('sqld-count-distinct', 'GROUP BY·HAVING 절', 'deptno 열이 10, 10, 20, NULL, 20인 5행에서 COUNT(DISTINCT deptno)의 값은?', ['2', '3', '5'], 0, 'COUNT(DISTINCT col)은 NULL을 제외한 서로 다른 값의 수이므로 10과 20 두 개로 2입니다. NULL을 값으로 세어 3이라고 하거나 전체 행 수 5로 착각하기 쉽습니다.'),
    q('sqld-null-order', 'ORDER BY 절', 'Oracle에서 NULL이 있는 열을 ASC로 정렬하면 NULL의 위치는?', ['가장 앞', '가장 뒤', '정렬에서 제외'], 1, 'Oracle은 NULL을 가장 큰 값으로 취급해 ASC에서 맨 뒤, DESC에서 맨 앞에 둡니다. 정렬에서 제외되지 않으며 SQL Server는 반대로 NULL을 가장 작은 값으로 보므로 구분해야 합니다.'),
    // T7
    q('sqld-cross', '조인', '사원 6행과 부서 3행을 조인 조건 없이 FROM EMP, DEPT로 조회하면 결과 행 수는?', ['6', '9', '18'], 2, '조건이 없으면 카티션 곱이 되어 6 × 3 = 18행입니다. 6은 사원 수일 뿐 곱이 아니고, 9는 두 행 수를 곱하지 않고 더한 값이어서 틀립니다.'),
    q('sqld-natural-prefix', '표준 조인', 'NATURAL JOIN의 공통 열 deptno를 SELECT에 쓸 때 올바른 방법은?', ['e.deptno 처럼 테이블 별칭을 붙인다', '별칭 없이 deptno만 쓴다', '반드시 AS를 붙인다'], 1, 'NATURAL JOIN과 USING의 공통 열에는 테이블 별칭이나 접두사를 붙일 수 없어 deptno처럼 이름만 씁니다. 별칭을 붙이면 오류이며 AS는 열 별칭일 뿐 관련이 없습니다.'),
    q('sqld-full-outer', '표준 조인', '양쪽 테이블의 모든 행을 보존하는 조인은?', ['FULL OUTER JOIN', 'LEFT OUTER JOIN', 'INNER JOIN'], 0, 'FULL OUTER JOIN은 양쪽 모두 짝이 없어도 행을 보존합니다. LEFT는 왼쪽만, INNER는 일치하는 행만 남기므로 조건에 맞지 않습니다.'),
    q('sqld-self-join', '조인', '사원 테이블에서 사원의 이름과 관리자 이름을 함께 조회하려면 필요한 조인은?', ['Self JOIN', 'CROSS JOIN', 'NATURAL JOIN만'], 0, '같은 테이블을 별칭을 달리해 두 번 사용하는 Self JOIN으로 사원의 mgr와 관리자의 empno를 연결합니다. CROSS JOIN은 모든 조합을 만들고 NATURAL JOIN은 같은 이름 열로 자동 조인하는 방식이라 의도와 다릅니다.'),
    // T8
    q('sqld-single-row', '서브쿼리', '단일행 연산자(=)에 여러 행을 반환하는 서브쿼리를 쓰면?', ['첫 행만 비교한다', '오류가 발생한다', '모든 행과 비교한다'], 1, '단일행 연산자에 다중행 서브쿼리를 쓰면 오류가 납니다. 첫 행만 비교하지도 모든 행과 비교하지도 않으며 IN, ANY, ALL 같은 다중행 연산자를 써야 합니다.'),
    q('sqld-exists', '서브쿼리', 'EXISTS 서브쿼리가 TRUE가 되는 조건은?', ['서브쿼리의 행이 전부 일치할 때', '서브쿼리의 첫 열이 NULL이 아닐 때', '서브쿼리가 한 행이라도 반환할 때'], 2, 'EXISTS는 서브쿼리가 한 행이라도 돌려주면 TRUE입니다. 첫 열 값이나 모든 행의 일치 여부는 보지 않으며 그래서 SELECT 목록에 1을 써도 무방합니다.'),
    q('sqld-correlated', '서브쿼리', '메인 쿼리의 열을 서브쿼리가 참조하는 서브쿼리를 부르는 말은?', ['상관 서브쿼리', '스칼라 서브쿼리', '인라인 뷰'], 0, '메인 쿼리 열을 참조하는 서브쿼리가 상관 서브쿼리이며 메인 행마다 평가됩니다. 스칼라 서브쿼리는 SELECT 절의 한 값 서브쿼리, 인라인 뷰는 FROM 절의 서브쿼리라 분류 기준이 다릅니다.'),
    q('sqld-greater-all', '서브쿼리', 'sal > ALL (SELECT sal FROM EMP WHERE deptno = 10)과 같은 의미는?', ['가장 작은 sal보다 크다', '가장 큰 sal보다 크다', '평균보다 크다'], 1, '> ALL은 서브쿼리의 모든 값보다 커야 하므로 최댓값보다 큰 것과 같습니다. 최솟값보다 크면 되는 것은 > ANY이고, 평균과는 관계가 없어 나머지 보기는 틀립니다.'),
    q('sqld-intersect', '집합 연산자', 'A={1,2,3}, B={3,4}일 때 A INTERSECT B의 결과는?', ['3', '1, 2', '1, 2, 3, 4'], 0, 'INTERSECT는 양쪽 집합에 모두 있는 값이므로 3입니다. 1, 2는 A MINUS B 결과이고 1, 2, 3, 4는 A UNION B 결과입니다.'),
    q('sqld-set-cols', '집합 연산자', '집합 연산자로 두 SELECT를 연결할 때의 규칙으로 옳은 것은?', ['열 개수는 달라도 된다', '대응하는 열의 타입이 호환되어야 한다', 'ORDER BY는 각 SELECT마다 쓴다'], 1, '열 개수는 같아야 하고 대응 열의 타입이 호환되어야 합니다. ORDER BY는 전체 결과의 마지막에 한 번만 쓸 수 있으므로 각 SELECT마다 쓰는 것은 틀립니다.'),
    // T9
    q('sqld-rollup-n', '그룹 함수', 'GROUP BY ROLLUP(a, b)가 만드는 집계 수준은 모두 몇 개입니까?', ['2개', '3개', '4개'], 1, 'ROLLUP(a, b)는 (a,b), (a), 전체의 세 수준을 만듭니다. CUBE(a,b)였다면 (a,b), (a), (b), 전체의 네 수준입니다. n개 열의 ROLLUP은 n+1 수준입니다.'),
    q('sqld-cube', '그룹 함수', '두 열 a, b의 모든 조합 소계를 만드는 그룹 함수는?', ['CUBE', 'ROLLUP', 'GROUPING SETS'], 0, 'CUBE는 가능한 모든 열 조합(2의 n제곱)에 대한 소계를 만듭니다. ROLLUP은 오른쪽부터 줄이는 계층형, GROUPING SETS는 지정한 그룹만 집계하므로 모든 조합을 자동으로 만들지 않습니다.'),
    q('sqld-grouping-fn', '그룹 함수', 'GROUPING(deptno)가 1을 반환하는 행은?', ['deptno가 실제 NULL인 일반 행', 'deptno가 소계로 묶여 제외된 행', '아무 행도 없다'], 1, 'GROUPING(열)은 해당 열이 소계 계산으로 묶여 제외된 행이면 1을 반환하여 실제 NULL 값과 구분합니다. 실제 NULL인 일반 행은 0을 반환합니다.'),
    q('sqld-rank', '윈도우 함수', '점수 100, 90, 90, 80을 내림차순으로 RANK()를 매길 때 80의 순위는?', ['3', '4', '2'], 1, 'RANK는 동순위 뒤에 번호를 건너뛰므로 100이 1위, 90 두 명이 공동 2위, 다음 80은 4위입니다. DENSE_RANK라면 3위, ROW_NUMBER라면 4위입니다.'),
    q('sqld-row-number', '윈도우 함수', '동순위가 있어도 항상 서로 다른 번호를 부여하는 윈도우 함수는?', ['RANK', 'DENSE_RANK', 'ROW_NUMBER'], 2, 'ROW_NUMBER는 동순위여도 행마다 고유한 순번을 줍니다. RANK와 DENSE_RANK는 동순위에 같은 번호를 주므로 항상 다른 번호가 아닙니다.'),
    q('sqld-lag', '윈도우 함수', 'LAG(sal, 1) OVER (ORDER BY empno)가 반환하는 값은?', ['바로 앞 행의 sal', '다음 행의 sal', '첫 행의 sal'], 0, 'LAG는 지정한 행 수만큼 앞 행의 값을, LEAD는 뒤 행의 값을 반환합니다. LAG(sal, 1)은 바로 앞 행의 sal이며 첫 행은 앞 행이 없어 NULL입니다.'),
    q('sqld-window-where', '윈도우 함수', '윈도우 함수의 결과를 조건으로 거르려면 어떻게 해야 합니까?', ['WHERE에 윈도우 함수를 직접 쓴다', '인라인 뷰로 감싸고 바깥에서 WHERE로 거른다', 'GROUP BY에 쓴다'], 1, '윈도우 함수는 SELECT와 ORDER BY에서만 쓸 수 있고 WHERE는 그보다 먼저 처리됩니다. 인라인 뷰에서 먼저 계산하고 바깥 WHERE로 거르는 방식이 필요하며 GROUP BY에는 쓸 수 없습니다.'),
    q('sqld-cumulative', '윈도우 함수', 'SUM(sal) OVER (ORDER BY empno)가 계산하는 값은?', ['전체 합계 한 값', '정렬 순서대로의 누적 합', '부서별 합계'], 1, '집계 윈도우 함수에 ORDER BY를 지정하면 정렬 순서에 따라 처음부터 현재 행까지의 누적 합이 됩니다. PARTITION BY가 없으므로 부서별이 아니고, ORDER BY가 있어 전체 합 한 값도 아닙니다.'),
    // T10
    q('sqld-rownum', 'Top N 쿼리', 'Oracle에서 정렬된 급여 상위 3건을 얻는 올바른 방법은?', ['WHERE ROWNUM <= 3 ORDER BY sal DESC를 같은 SELECT에 쓴다', '인라인 뷰에서 ORDER BY 후 바깥에서 ROWNUM <= 3', 'GROUP BY ROWNUM'], 1, 'ROWNUM은 정렬 전에 부여되므로 인라인 뷰에서 먼저 정렬한 뒤 바깥에서 ROWNUM <= 3을 적용해야 합니다. 같은 SELECT에서는 임의의 3건이 잘려 정렬과 무관하며 GROUP BY ROWNUM은 의미가 없습니다.'),
    q('sqld-with-ties', 'Top N 쿼리', 'FETCH FIRST 3 ROWS WITH TIES의 특징은?', ['정확히 3행만 반환한다', '3번째 행과 같은 값의 행을 함께 반환한다', '3개 그룹을 반환한다'], 1, 'WITH TIES는 N번째 행과 정렬 값이 같은 행도 모두 포함하므로 3행을 넘을 수 있습니다. ONLY와 달리 정확히 3행만 주지 않으며 그룹 개수와도 관련이 없습니다.'),
    q('sqld-level', '계층형 질의와 셀프 조인', 'Oracle 계층형 질의에서 루트 행의 LEVEL 값은?', ['1', '0', '2'], 0, 'LEVEL은 루트가 1이고 자식으로 내려갈수록 1씩 커집니다. 0에서 시작하는 DBMS 규칙은 없고 루트가 2가 되는 규칙도 없으므로 0과 2는 모두 틀립니다.'),
    q('sqld-connect-prior', '계층형 질의와 셀프 조인', '관리자(mgr)와 사원(empno)에서 부모에서 자식으로 내려가는 순방향 전개 구문은?', ['CONNECT BY PRIOR empno = mgr', 'CONNECT BY PRIOR mgr = empno', 'CONNECT BY empno <> mgr'], 0, 'PRIOR가 붙은 쪽이 부모 값입니다. PRIOR empno = mgr는 부모의 사번과 자식의 관리자 번호를 연결해 부모에서 자식으로 내려갑니다. 반대로 쓰면 자식에서 부모로 올라가는 역방향입니다.'),
    q('sqld-unpivot', 'PIVOT 절과 UNPIVOT 절', 'UNPIVOT의 기본 동작은?', ['열을 행으로 바꾸며 NULL 값은 제외한다', '행을 열로 바꾼다', '열을 삭제한다'], 0, 'UNPIVOT은 열을 행으로 바꾸며 기본적으로 NULL 값은 제외하고 INCLUDE NULLS를 쓰면 포함합니다. 행을 열로 바꾸는 것은 PIVOT이므로 방향이 반대입니다.'),
    q('sqld-regexp', '정규 표현식', "REGEXP_LIKE(code, '^A[0-9]{2}$')에 일치하지 않는 값은?", ['A12', 'A123', 'A07'], 1, "시작 앵커 ^와 끝 앵커 $로 A 다음 숫자 정확히 두 개만 허용하므로 A12, A07은 일치하고 숫자가 세 개인 A123은 일치하지 않아 답이 됩니다."),
    // T11
    q('sqld-truncate', 'DDL', 'Oracle에서 TRUNCATE TABLE의 특징은?', ['WHERE로 일부 행만 삭제한다', '구조는 유지하고 모든 행을 삭제하며 자동 커밋된다', '테이블 구조까지 삭제한다'], 1, 'TRUNCATE는 WHERE 없이 전체 행을 삭제하되 테이블 구조를 유지하며 Oracle에서는 자동 커밋됩니다. 일부 삭제는 DELETE, 구조 삭제는 DROP의 기능입니다.'),
    q('sqld-savepoint', 'TCL', 'SAVEPOINT A 이후 변경을 하고 ROLLBACK TO A를 실행하면?', ['아무 일도 일어나지 않는다', '트랜잭션 전체가 취소되고 종료된다', 'A 이후의 변경만 취소된다'], 2, 'ROLLBACK TO 저장점은 해당 저장점 이후의 변경만 취소하고 트랜잭션은 계속 진행됩니다. 전체 취소는 저장점 없는 ROLLBACK이며 아무 일도 안 일어나는 것은 아닙니다.'),
    q('sqld-ddl-commit', 'DDL', 'Oracle에서 DDL 문(예: ALTER TABLE)을 실행하면 앞서 수행한 미커밋 DML은?', ['그대로 미커밋 상태다', '자동으로 롤백된다', '자동으로 커밋된다'], 2, 'Oracle은 DDL 실행 시 암시적으로 COMMIT이 일어나 이전 DML이 확정됩니다. 롤백되거나 미커밋으로 남지 않으므로 DDL 전에 의도한 변경은 확정된다는 점을 기억해야 합니다.'),
    q('sqld-pk-unique', '제약조건', 'PRIMARY KEY와 UNIQUE 제약조건의 차이로 옳은 것은?', ['PK는 NULL이 불가하고 UNIQUE는 NULL을 허용한다', 'PK는 NULL을 허용하고 UNIQUE는 허용하지 않는다', '둘은 완전히 같다'], 0, 'PK는 유일하며 NOT NULL이고 테이블당 하나이지만 UNIQUE는 중복만 막고 NULL을 허용하며 여러 개를 만들 수 있습니다. 둘째 보기는 반대이고 셋째 보기는 틀립니다.'),
    q('sqld-cascade', '제약조건', 'ON DELETE CASCADE로 정의된 FK에서 부모 행을 삭제하면 자식 행은?', ['삭제가 거부된다', 'FK 열이 NULL이 된다', '함께 삭제된다'], 2, 'CASCADE는 부모 삭제 시 자식 행도 함께 삭제합니다. FK 열을 NULL로 바꾸는 것은 SET NULL이고 삭제를 거부하는 것은 기본 동작(NO ACTION/RESTRICT)입니다.'),
    q('sqld-view', '뷰·인덱스·시퀀스', '뷰(VIEW)에 대한 설명으로 옳은 것은?', ['저장된 SELECT로 보안성과 편리성을 제공한다', '데이터를 별도로 복사해 저장한다', '인덱스를 대체한다'], 0, '뷰는 SELECT 문을 이름 붙여 저장한 가상 테이블로 독립성, 편리성, 보안성을 줍니다. 데이터를 따로 저장하지 않으며 인덱스와는 목적이 다릅니다.'),
    q('sqld-grant', 'DCL', '사용자에게 객체 권한을 부여하는 명령은?', ['COMMIT', 'REVOKE', 'GRANT'], 2, 'GRANT는 권한을 부여하는 DCL 명령입니다. REVOKE는 이미 준 권한을 회수하는 반대 명령이고, COMMIT은 트랜잭션을 확정하는 TCL이므로 권한과 무관합니다.'),
    q('sqld-merge', 'DML', '조건에 맞으면 UPDATE, 없으면 INSERT를 한 문장으로 처리하는 DML은?', ['UNION', 'TRUNCATE', 'MERGE'], 2, 'MERGE는 조건에 따라 UPDATE 또는 INSERT를 수행하는 DML입니다. TRUNCATE는 전체 삭제 DDL이고 UNION은 집합 연산자라 DML이 아닙니다.'),
    // existing legacy ids, improved text
    q('sqld-null-filter', 'WHERE 절', '종료일이 없는 행을 찾는 조건은?', ['ended_at = NULL', 'ended_at IS NULL', 'ended_at LIKE NULL'], 1, 'NULL 여부는 IS NULL로만 판정합니다. = NULL과 LIKE NULL은 비교 결과가 UNKNOWN이 되어 어떤 행도 TRUE가 되지 못하므로 의도한 행을 찾지 못합니다.'),
    q('sqld-order', 'ORDER BY 절', '같은 날짜의 모임을 재현 가능하게 정렬하려면?', ['날짜 뒤에 id 기준도 둔다', '아무 기준도 두지 않는다', 'COUNT만 쓴다'], 0, '날짜가 같은 행들의 순서는 정렬 키가 없으면 실행마다 달라질 수 있어 id처럼 유일한 두 번째 기준이 필요합니다. 기준을 두지 않거나 COUNT만 쓰는 것은 정렬 순서를 보장하지 못합니다.'),
    q('sqld-left-count', '표준 조인', 'LEFT JOIN 뒤 참석 기록이 0건인 모임을 0으로 표시할 집계는?', ['COUNT(*)', 'COUNT(attendance.id)', 'COUNT(meeting.id)'], 1, '오른쪽 테이블의 id는 짝이 없으면 NULL이라 COUNT(attendance.id)는 0이 됩니다. COUNT(*)와 COUNT(meeting.id)는 짝 없는 모임도 한 행으로 세어 1이 되므로 틀립니다.'),
    q('sqld-group', 'GROUP BY·HAVING 절', '모임별 참석 수에서 묶어야 할 기준은?', ['모임 식별자', '참석자 이름만', '조회 시각만'], 0, '모임별 집계는 모임을 구분하는 식별자로 GROUP BY해야 합니다. 참석자 이름이나 조회 시각으로 묶으면 모임과 무관한 그룹이 만들어져 모임별 값이 되지 않습니다.'),
    q('sqld-having', 'GROUP BY·HAVING 절', '집계한 참석 수가 3 이상인 모임만 고르는 위치는?', ['GROUP BY 뒤 HAVING', 'ORDER BY 안에서만', 'FROM 앞 WHERE'], 0, '집계 결과에 대한 조건은 GROUP BY 뒤 HAVING에 씁니다. ORDER BY는 정렬만 하고 거르지 않으며, WHERE는 그룹 전에 처리되어 집계 결과를 알 수 없습니다.'),
    q('sqld-where-before-group', 'GROUP BY·HAVING 절', '취소 기록을 집계에서 제외하는 조건은?', ['그룹화 전에 WHERE status <> 취소', 'GROUP BY 뒤에 HAVING status <> 취소 (status가 그룹 기준이 아닌 경우)', 'ORDER BY status DESC'], 0, '행 단위 제외는 그룹화 전에 WHERE로 합니다. HAVING은 그룹이 만들어진 뒤 그룹 단위로 거르므로 그룹 기준이 아닌 status를 행 단위로 거를 수 없고, ORDER BY는 정렬만 할 뿐 어떤 행도 제외하지 않으므로 취소 기록이 집계에 그대로 들어갑니다.'),
    q('sqld-tx', '모델이 표현하는 트랜잭션의 이해', '출석 행 생성과 남은 좌석 갱신을 함께 성공시키려면?', ['서로 다른 요청으로 방치', '한 트랜잭션에서 처리', '화면 숫자만 변경'], 1, '두 변경을 한 트랜잭션으로 묶어 모두 성공하거나 모두 취소되게 합니다. 별개 요청으로 두면 중간 실패 때 한쪽만 반영되고 화면 숫자만 바꾸면 DB와 어긋납니다.'),
    q('sqld-fk-delete', '제약조건', '참조되는 부모 행 삭제 정책을 결정할 때 검토할 것은?', ['자식 기록의 유지·삭제 요구', '부모 테이블 컬럼 순서', '자식 테이블의 정렬 기준'], 0, '부모 삭제 시 자식을 지울지(CASCADE), 막을지(RESTRICT), NULL로 바꿀지(SET NULL)는 참조 무결성과 업무의 보관 요구로 정합니다. 컬럼 순서나 정렬 기준은 조회 표현일 뿐 무결성 정책과 무관합니다.'),
    q('sqld-distinct', 'SELECT 문', '중복된 종류 이름만 한 번씩 보려면?', ['SELECT DISTINCT kind', 'SELECT ALL kind', 'SELECT COUNT(*) kind'], 0, 'DISTINCT는 선택한 값의 중복을 제거합니다. ALL은 기본값이라 중복을 그대로 두고, COUNT(*)는 행 수 하나를 돌려주는 집계라 종류 목록을 보여 주지 못합니다.'),
    q('sqld-coalesce', '함수', 'NULL 집계 결과를 표시용 0으로 대체하려면?', ['COALESCE(value, 0)', 'ORDER BY NULL', 'UNIQUE(value)'], 0, 'COALESCE는 처음으로 NULL이 아닌 값을 사용하므로 NULL을 0으로 바꿀 수 있습니다. ORDER BY NULL은 정렬 지정이고 UNIQUE는 제약조건이라 값을 대체하지 않습니다.'),
    q('sqld-norm-2nf', '정규화', '주문(주문번호, 상품번호, 상품명, 수량)의 기본키가 (주문번호, 상품번호)일 때 상품명을 별도 테이블로 분리하는 정규화 단계는?', ['제1정규형', '제2정규형', '제3정규형'], 1, '상품명이 복합키의 일부(상품번호)에만 종속되는 부분 함수 종속을 제거하는 것은 제2정규형입니다. 제1정규형은 원자값, 제3정규형은 이행 함수 종속 제거입니다.'),
    q('sqld-norm-3nf', '정규화', '학생(학번, 학과코드, 학과명)에서 학번 → 학과코드, 학과코드 → 학과명인 종속을 제거하는 정규형은?', ['제2정규형', '제3정규형', '제1정규형'], 1, '일반 속성을 거쳐 결정되는 이행 함수 종속은 제3정규형에서 제거합니다. 제2정규형은 복합키의 부분 종속, 제1정규형은 원자값 보장이라 이 설명과 다릅니다.'),
    q('sqld-identifier', '식별자', '주식별자가 갖춰야 할 조건이 아닌 것은?', ['유일성', '최소성', '자주 값이 바뀔 것'], 2, '주식별자는 유일하고 최소이며 불변이고 NULL이 아니어야 합니다. 자주 바뀌면 참조하는 FK와 관계가 깨지므로 불변성에 어긋나 조건이 아닙니다.'),
    q('sqld-mn', '관계', '회원과 모임이 다대다(M:N) 관계일 때 물리 설계의 일반적인 해법은?', ['한 칸에 모임 번호를 쉼표로 나열한다', '모임 이름을 회원의 기본키로 쓴다', '교차 엔터티를 두어 일대다 두 개로 분해한다'], 2, '다대다는 그대로 테이블로 만들 수 없으므로 교차 엔터티로 1:M 관계 두 개로 풀어 냅니다. 쉼표 나열은 원자값을 깨고, 모임 이름을 키로 쓰면 유일성이 깨집니다.'),
    q('sqld-null-avg', 'GROUP BY·HAVING 절', 'score 열이 10, 20, NULL인 세 행에서 AVG(score)의 결과는?', ['10', '30', '15'], 2, 'AVG는 NULL 행을 제외하므로 (10+20)/2 = 15입니다. 10은 NULL을 0으로 보고 3으로 나눈 값((10+20+0)/3)이라 AVG의 실제 동작과 다르고, 30은 합계일 뿐 평균이 아닙니다.'),
    q('sqld-count-star', 'GROUP BY·HAVING 절', 'score 열이 10, 20, NULL인 세 행에서 COUNT(*)와 COUNT(score)는 차례로 얼마인가요?', ['3, 2', '3, 3', '2, 2'], 0, 'COUNT(*)는 모든 행을, COUNT(열)은 NULL이 아닌 값만 셉니다. 따라서 3과 2이며 NULL을 센 3,3이나 둘 다 NULL을 제외한 2,2는 틀립니다.'),
    q('sqld-like', 'WHERE 절', "LIKE 'A_C%' 조건에 일치하는 값은?", ['AC', 'ABCD', 'ABBCD'], 1, 'A, 임의 한 글자, C, 그다음 임의 문자열 순서입니다. ABCD는 A-B-C-D로 일치하고 AC는 한 글자가 없어 불일치, ABBCD는 세 번째 글자가 B라서 불일치입니다.'),
    q('sqld-dense-rank', '윈도우 함수', '점수 90, 90, 80을 내림차순으로 DENSE_RANK를 매길 때 80의 순위는?', ['3', '1', '2'], 2, 'DENSE_RANK는 동순위 뒤에서도 번호를 건너뛰지 않으므로 80은 2위입니다. RANK라면 3위가 되어 보기 3이 틀리고, 1은 90점 두 명의 순위라서 틀립니다.'),
    q('sqld-notin-null', '서브쿼리', 'NOT IN의 서브쿼리 결과에 NULL이 하나라도 들어 있으면 어떻게 되나요?', ['NULL 행만 제외되고 나머지는 정상 반환된다', '오류 없이 모든 행이 반환된다', '비교가 UNKNOWN이 되어 결과 행이 나오지 않는다'], 2, 'x NOT IN (…, NULL)은 x <> NULL이 UNKNOWN이 되어 어떤 행도 참이 되지 못합니다. 모든 행이 반환되거나 일부만 정상 반환되지 않으며 NOT EXISTS를 쓰면 안전합니다.'),
    q('sqld-union', '집합 연산자', 'UNION과 UNION ALL의 차이는?', ['UNION ALL이 중복을 제거한다', 'UNION은 중복을 제거하고 UNION ALL은 중복을 유지한다', '둘의 결과는 항상 같다'], 1, 'UNION은 합친 결과에서 중복 행을 없애고 UNION ALL은 모두 유지합니다. 첫째 보기는 반대로 설명했고, 중복이 있으면 결과가 달라지므로 항상 같지 않습니다.'),
    q('sqld-delete-where', 'DML', '조건에 맞는 일부 행만 삭제하려면 어떤 문을 써야 하나요?', ['DELETE … WHERE', 'TRUNCATE TABLE', 'DROP TABLE'], 0, 'DELETE는 WHERE로 일부 행만 삭제할 수 있습니다. TRUNCATE는 전체 행 삭제이고 DROP은 테이블 구조까지 삭제하므로 모두 일부 삭제를 할 수 없습니다.'),
    q('sqld-acid-atomic', '모델이 표현하는 트랜잭션의 이해', '트랜잭션 도중 오류가 나면 지금까지의 변경을 모두 취소하는 성질은?', ['지속성', '원자성', '고립성'], 1, '원자성은 전부 반영되거나 전부 취소되게 합니다. 지속성은 커밋된 결과의 영구 보존, 고립성은 동시 실행 트랜잭션 간 간섭 차단이라 취소 성질과 다릅니다.'),
    q('sqld-func-index', '뷰·인덱스·시퀀스', '인덱스 사용을 어렵게 만드는 조건절은?', ['WHERE meeting_id + 0 = 3', 'WHERE meeting_id = 3', 'WHERE meeting_id IN (3)'], 0, '인덱스 열을 연산이나 함수로 가공하면 일반 인덱스를 직접 탐색하기 어렵습니다. meeting_id = 3과 IN (3)은 열을 그대로 두어 인덱스를 쓸 수 있습니다.'),
    q('sqld-outer-where', '표준 조인', "meeting LEFT JOIN attendance 뒤에 WHERE attendance.status = '참석'을 두면 결과는?", ['참석 기록이 없는 모임이 NULL 행으로 그대로 남는다', '문법 오류가 난다', '참석 기록이 없는 모임이 빠져 INNER JOIN처럼 동작한다'], 2, 'NULL 행은 조건 비교가 UNKNOWN이라 제거되어 INNER JOIN처럼 동작합니다. NULL 행이 그대로 남는 것도 아니고 문법 오류도 아니며, 조건을 ON 절로 옮겨야 참석 기록이 없는 모임이 남습니다.'),
    ...sqldQuestionsB,
  ],
  practicals: [
    p('sqld-count-practice', '집계 결과 계산', 'meeting_id=1에 참석 2건, 취소 1건이 있습니다.', '참석 상태 건수만 숫자로 입력하세요.', '2', '취소는 조건으로 제외하고 참석 두 건만 셉니다. WHERE status = \'참석\'을 적용한 뒤 COUNT(*)를 하면 2입니다.'),
    p('sqld-join-zero', '0명 모임 확인', '모임 A에는 참석 2명, 모임 B에는 참석 기록이 없습니다.', 'LEFT JOIN 후 COUNT(attendance.id)로 계산한 B의 참석 수를 입력하세요.', '0', '오른쪽 행이 없어도 B는 남으며 오른쪽 id는 NULL이어서 COUNT(attendance.id)는 0입니다. COUNT(*)였다면 1이 됩니다.'),
    p('sqld-query', '읽기 전용 SQL 쓰기', 'meeting(id, name) 표에서 id가 3인 모임의 이름을 읽습니다.', '조회문을 입력하세요. 공백과 끝의 세미콜론은 무시합니다.', 'SELECT name FROM meeting WHERE id = 3', '원하는 열(name)과 행 조건(id = 3)을 함께 지정합니다. 공백과 대소문자, 세미콜론은 채점에서 무시합니다.', ['SELECT name FROM meeting WHERE id=3']),
    p('sqld-having-practice', 'GROUP BY와 HAVING 결과', 'attendance(meeting_id, status)\n1, 참석\n1, 참석\n1, 취소\n2, 참석\n2, 취소\n3, 참석\n3, 참석\n3, 참석\n\nSELECT meeting_id FROM attendance WHERE status = \'참석\'\nGROUP BY meeting_id HAVING COUNT(*) >= 2 ORDER BY meeting_id', '결과로 출력되는 meeting_id를 쉼표로 구분해 쓰세요.', '1, 3', 'WHERE로 참석만 남긴 뒤 모임별 개수를 세면 1번 2건, 2번 1건, 3번 3건입니다. HAVING COUNT(*) >= 2를 만족하는 모임은 1번과 3번입니다.', ['1,3']),
    p('sqld-null-avg-practice', 'NULL이 섞인 평균', 'score 열의 값: 10, 20, NULL, 30\nSELECT AVG(score) FROM t', 'AVG(score)의 결과를 숫자로 입력하세요.', '20', 'NULL 행을 제외한 (10+20+30)/3 = 20입니다. NULL을 0으로 보면 60/4 = 15가 되어 틀립니다.'),
    p('sqld-left-rows', 'LEFT JOIN 결과 행 수', 'member(id): 1, 2, 3\nattendance(member_id): 1, 1, 2\n\nSELECT m.id FROM member m LEFT JOIN attendance a ON a.member_id = m.id', '결과 행의 개수를 숫자로 입력하세요.', '4', '회원 1은 출석 2건과 두 번, 회원 2는 한 번, 회원 3은 출석이 없어도 NULL과 결합해 한 번 나옵니다. 2+1+1 = 4행입니다.'),
    p('sqld-rank-practice', 'RANK와 DENSE_RANK', 'name, score\n가, 90\n나, 90\n다, 80\n라, 70\n\nRANK() OVER (ORDER BY score DESC)\nDENSE_RANK() OVER (ORDER BY score DESC)', '‘라’의 RANK와 DENSE_RANK를 “RANK,DENSE_RANK” 형식으로 입력하세요.', '4,3', 'RANK는 동순위 두 명(1위) 뒤에 번호를 건너뛰어 다가 3위, 라가 4위이고, DENSE_RANK는 건너뛰지 않아 다가 2위, 라가 3위입니다. 따라서 4,3입니다.', ['4, 3']),
    p('sqld-union-count', 'UNION 결과 행 수', 'A: 1, 2, 3\nB: 3, 4\nSELECT v FROM A UNION SELECT v FROM B', 'UNION 결과 행의 개수를 숫자로 입력하세요.', '4', 'UNION은 중복을 제거하므로 중복된 3이 하나로 합쳐져 1, 2, 3, 4의 4행이 남습니다. UNION ALL이었다면 3+2 = 5행입니다.'),
    p('sqld-rollup-rows', 'ROLLUP 결과 행 수', 'SALES(region, product, amt)\n서울, A, 10\n서울, B, 20\n부산, A, 30\n부산, B, 40\n\nSELECT region, product, SUM(amt) FROM SALES GROUP BY ROLLUP(region, product)', '결과 행의 개수를 숫자로 입력하세요.', '7', '(region, product) 상세 4행, region별 소계 2행, 전체 총계 1행으로 4+2+1 = 7행입니다. CUBE였다면 product별 소계 2행이 더해져 9행입니다.'),
    p('sqld-cube-rows', 'CUBE 결과 행 수', 'SALES(region, product, amt)\n서울, A, 10\n서울, B, 20\n부산, A, 30\n부산, B, 40\n\nSELECT region, product, SUM(amt) FROM SALES GROUP BY CUBE(region, product)', '결과 행의 개수를 숫자로 입력하세요.', '9', '상세 4행, region별 소계 2행, product별 소계 2행, 전체 총계 1행으로 4+2+2+1 = 9행입니다.'),
    p('sqld-notin-practice', 'NOT IN과 NULL', 'DEPT(deptno): 10, 20, 40\nEMP(deptno): 10, 10, 20, 20, 30, NULL\n\nSELECT COUNT(*) FROM DEPT WHERE deptno NOT IN (SELECT deptno FROM EMP)', '결과 값을 숫자로 입력하세요.', '0', '서브쿼리 결과에 NULL이 있으므로 모든 부서에 대해 deptno NOT IN (…, NULL)이 UNKNOWN 또는 FALSE가 되어 어느 행도 TRUE가 되지 못합니다. 따라서 COUNT는 0입니다. NOT EXISTS를 쓰면 40번이 나와 1이 됩니다.'),
    p('sqld-window-cum', '누적 합 윈도우 함수', 'empno, sal\n1, 300\n2, 200\n3, 400\n4, 400\n5, 150\n6, 250\n\nSELECT empno, SUM(sal) OVER (ORDER BY empno) c FROM EMP', 'empno 4의 c 값을 숫자로 입력하세요.', '1300', '정렬 순서대로 누적하면 300, 500, 900, 1300입니다. 4번째 행(empno 4)의 값은 300+200+400+400 = 1300입니다.'),
    p('sqld-lag-practice', 'LAG 이전 행 값', 'empno, sal\n1, 300\n2, 200\n3, 400\n\nSELECT empno, LAG(sal) OVER (ORDER BY empno) p FROM EMP', 'empno 3의 p 값을 숫자로 입력하세요.', '200', 'LAG(sal)은 바로 앞 행의 sal을 반환하므로 empno 3의 앞 행인 empno 2의 sal 200입니다. 첫 행(empno 1)은 앞 행이 없어 NULL입니다.'),
    p('sqld-cross-practice', '카티션 곱 행 수', 'EMP 6행, DEPT 3행\n\nSELECT COUNT(*) FROM EMP, DEPT', '결과 값을 숫자로 입력하세요.', '18', '조인 조건이 없으면 모든 조합이 만들어지는 카티션 곱이므로 6 × 3 = 18행이며 COUNT(*)는 18입니다.'),
    p('sqld-level-practice', '계층형 질의 최대 LEVEL', 'EMP(empno, mgr)\n1, NULL\n2, 1\n3, 1\n4, 3\n5, 3\n6, 1\n\nSELECT MAX(LEVEL) FROM EMP START WITH mgr IS NULL CONNECT BY PRIOR empno = mgr', 'MAX(LEVEL) 값을 숫자로 입력하세요.', '3', 'empno 1이 LEVEL 1, 그 자식인 2, 3, 6이 LEVEL 2, empno 3의 자식인 4, 5가 LEVEL 3이므로 최대 LEVEL은 3입니다.'),
    p('sqld-substr-practice', 'SUBSTR 결과', "SELECT SUBSTR('SQLDEVELOPER', 4, 3) FROM DUAL", '결과 문자열을 대문자로 입력하세요.', 'DEV', "SUBSTR은 4번째 글자(D)부터 3글자를 가져오므로 D, E, V로 DEV입니다. 시작 위치는 1부터 셉니다."),
    p('sqld-round-practice', 'ROUND 음수 자릿수', 'SELECT ROUND(1234.567, -2) FROM DUAL', '결과 값을 숫자로 입력하세요.', '1200', 'ROUND의 자릿수가 -2이면 100의 자리에서 반올림하므로 1234.567은 1200입니다. 자릿수가 음수일 때는 정수부를 처리합니다.'),
  ],
}
