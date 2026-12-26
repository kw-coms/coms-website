type NoteCategory = 'feature' | 'improvement' | 'fix'
type UpdateNote = { id: string; category: NoteCategory; text: string }
type UpdateDay = { date: string; notes: readonly UpdateNote[] }

export const UPDATE_NOTES_PATH = '/updates'
export const UPDATE_NOTE_SEEN_KEY = 'kwcoms-update-note-seen:v1'

// Dates are in Korea Standard Time. Add new dates and notes at the top.
// Keep IDs stable and use an increasing two-digit suffix for notes on the same day.
export const UPDATE_NOTES: readonly UpdateDay[] = [
  {
    date: '2026-12-26',
    notes: [
      { id: '15', category: 'feature', text: '스터디와 소모임에 대표 사진 한 장과 색을 정할 수 있어요. 목록 카드와 모임 화면에 나와요. 스터디장, 공동 스터디장, 소모임 리더, 운영진이 「관리」의 꾸미기 칸에서 바꿔요. 사진은 정회원에게만 보여요.' },
      { id: '14', category: 'feature', text: '스터디 모임에 「스터디 일지」가 생겼어요. 참여하지 않은 스터디도 회차마다 무엇을 했는지 정회원이면 읽을 수 있고, 끝난 스터디는 학기별로 모아 보여 드려요. 소개에는 난이도, 추천 대상, 참여 준비가 나오고, 목록에서 내 출석을 확인할 수 있어요. 스터디장은 공동 스터디장을 정해 함께 운영하고, 회차 자료를 정회원에게 공개할 수 있어요. 스터디에 참여한 사람의 이름은 정회원에게 보여요.' },
      { id: '13', category: 'feature', text: '알고리즘 50문제에 제한 조건과 예제별 설명을 담았어요. CTF에는 앱과 네트워크 문제를 25개씩 추가했어요. 풀이가 막히면 문제별 질문란에서 동아리원에게 물어보세요.' },
      { id: '12', category: 'improvement', text: '홈의 첫 화면을 부원 작품으로 채웠어요. 컴퓨터에서는 작품들이 뒤에서 계속 흐르고, 가리키면 이름이 나오고 누르면 작품 페이지로 가요. 휴대폰에서는 옆으로 넘겨 볼 수 있어요. 작품에 사진을 올리면 홈에도 나와요. 기본 테마의 「한눈에 보기」 홈에서 보여요.' },
      { id: '11', category: 'feature', text: '「멤버 소개」 페이지가 생겼어요. 메뉴의 「멤버」 맨 위에 있어요. 한 줄만 쓰면 내 카드가 올라가고, 사진, 관심 분야, 색, 배경으로 꾸밀 수 있어요. 소개를 쓴 사람만 나오고 정회원만 볼 수 있어요.' },
      { id: '10', category: 'improvement', text: '휴대폰 메뉴에서 찾는 곳이 바로 보여요. 빠진 메뉴 없이 두 줄로 놓아 한 화면에 훨씬 많이 보이고, 맨 위 검색 칸에서 페이지와 공지, 글을 바로 찾을 수 있어요.' },
      { id: '09', category: 'feature', text: 'CTF에 리버싱과 스테가노그래피 문제를 25개씩 추가했어요. 알고리즘 80100~80149번에서는 플래티넘부터 루비까지 50문제에 도전할 수 있어요.' },
      { id: '08', category: 'improvement', text: '계정 설정의 디스코드 인증을 찾기 쉽게 고쳤어요. 설정 목록에 「디스코드」가 생겼고, 연결됐는지와 서버에서 받을 역할(기수, 재학 구분, 학과)을 미리 보여 줘요. 빠른 이동에서 「디코」를 찾아도 나와요.' },
      { id: '07', category: 'feature', text: '알고리즘과 CTF에 각각 100문제씩 추가했어요. 로그인하면 알고리즘 80000~80099번과 CTF 263~362번을 풀 수 있어요.' },
      { id: '06', category: 'improvement', text: '403호 예약에서 시간을 한 번에 고를 수 있어요. 컴퓨터에서는 빈칸을 끌면 되고, 휴대폰에서는 시작 칸과 끝 칸을 차례로 누르면 돼요. 고른 시간의 마지막 칸을 끌면 끝나는 시간이 바뀌어요. 신청 창은 화면 아래에 바로 나오고, 다음 예약과 겹치는 길이는 고를 수 없어요.' },
      { id: '05', category: 'fix', text: '휴대폰에서 사진을 크게 볼 때 위쪽 메뉴가 닫기 버튼을 가리던 것을 고쳤어요. 사진이나 활동을 크게 본 채로 뒤로 가면 페이지를 나가지 않고 그 창만 닫혀요. 공지와 자료 목록은 다녀와도 보던 위치와 정렬 그대로예요. 활동, 소모임 공지, 해커톤 제출처럼 글을 쓰다가 나가려고 하면 먼저 물어보고, 저장에 실패해도 쓴 글이 남아요. 목록을 불러오지 못했을 때는 비어 있다고 하지 않고 다시 불러오기 버튼을 보여 드려요.' },
      { id: '04', category: 'fix', text: '인터넷이 느릴 때 생기던 문제를 고쳤어요. 글쓰기 화면이 다 뜨기 전에 넣은 투표나 사진이 이제 사라지지 않고, 코딩 설정에서 바로 바꾼 글자 크기와 예시 코드도 편집기에 그대로 들어가요.' },
      { id: '03', category: 'fix', text: '아이폰에서 검색칸이나 입력칸을 누를 때 화면이 커지고 옆으로 밀리던 것을 고쳤어요. 맥 사파리에서 눌려 보이던 선택 상자는 옆 칸과 높이가 같아졌고, 휴대폰에서 작아서 누르기 어렵던 버튼과 링크도 키웠어요.' },
      { id: '02', category: 'improvement', text: '휴대폰에서 「질문하기」 버튼이 맨 위 줄로 옮겨 갔어요. 돋보기 왼쪽의 말풍선이에요. 이제 메뉴나 글을 가리지 않아요. 「맨 위로」 버튼도 아래로 읽는 동안에는 숨고, 위로 올리거나 끝까지 내리면 나와요.' },
      { id: '01', category: 'fix', text: '휴대폰에서 「사이트가 업데이트됐어요」 상자를 화면 가운데에 맞추고, 버튼 글자가 위로 치우쳐 보이던 것을 고쳤어요. 같은 활동에 두 사람이 똑같은 사진을 올려도 이제 각자의 사진으로 남아요. 강제로 새로고침한 화면도 업데이트되면 저절로 새 버전으로 바뀌어요.' },
    ],
  },
  {
    date: '2026-12-25',
    notes: [
      { id: '25', category: 'improvement', text: '활동 올리기에서 WEBP, GIF, HEIC 사진도 고를 수 있어요. JPEG로 바꿔 올리고 GIF는 멈춘 사진이 돼요. 올리다 끊겨 다시 올려도 같은 사진이 두 장 생기지 않아요.' },
      { id: '24', category: 'improvement', text: '화면 구성을 「작품」으로 고르면 터미널과 청사진 테마의 한눈에 보기 홈에도 회로 Lab 사진이 나와요. 테마 홈에서 「질문하기」 버튼이 목록을 덜 가리고, 휴대폰에서 다음 일정의 날짜가 버튼 밑에 숨지 않아요.' },
      { id: '23', category: 'fix', text: '스터디에서 내보낸 사람에게는 신청 버튼 대신 리더에게 문의하라고 알려 드려요. 캘린더 구독에 스터디 회차의 시간과 장소가 들어가고, 「다음 모임」은 시간이 다른 회차와 모임을 하나로 합치지 않아요. 가입 요청을 불러오지 못하면 다시 시도할 수 있고, 스터디 개설 신청 알림은 승인할 수 있는 모든 사람에게 가요.' },
      { id: '22', category: 'improvement', text: '청사진 테마의 「한눈에 보기」 홈을 새로 만들었어요. 동아리 로고 큐브를 도면으로 그렸고, 정면은 동아리, 윗면은 배움, 옆면은 작품과 대회예요. 메뉴를 가리키면 큐브가 그 면으로 돌아요. 화면 맨 아래 「화면 설정」에서 청사진 테마와 한눈에 보기를 고르면 보여요. 휴대폰의 터미널 홈에서 「질문하기」가 「모집 공지」를 가리던 것도 고쳤어요.' },
      { id: '21', category: 'improvement', text: '롤링 페이퍼의 편지와 답장은 이제 쓴 사람과 받은 사람만 볼 수 있어요. 공개된 뒤에도 다른 부원에게는 보이지 않아요.' },
      { id: '20', category: 'improvement', text: '터미널 테마의 「한눈에 보기」 홈을 새로 만들었어요. 동아리 로고 큐브가 글자로 그려져 돌아가고, 메뉴가 한 화면에 모여 있어요. 맨 아래 줄에 페이지 이름을 입력해도 열려요. 화면 맨 아래 「화면 설정」에서 터미널 테마와 한눈에 보기를 고르면 보여요.' },
      { id: '19', category: 'improvement', text: '레트로 테마의 「한눈에 보기」 홈을 새로 만들었어요. 옛날 컴퓨터 바탕화면에 창이 모두 열려 있고, 메뉴마다 도트 아이콘이 있어 한 번에 찾아갈 수 있어요. 화면 맨 아래 「화면 설정」에서 레트로 테마와 한눈에 보기를 고르면 보여요.' },
    ],
  },
  {
    date: '2026-12-24',
    notes: [
      { id: '18', category: 'fix', text: '작은 노트북에서 스터디 지도의 양옆이 잘리던 것과, 레트로 테마의 밝은 화면에서 글씨가 청록색 바탕에 묻혀 읽기 어렵던 것을 고쳤어요.' },
      { id: '17', category: 'improvement', text: '동아리 일정이 간단해졌어요. 휴대폰은 목록, PC는 달력으로 열리고 버튼으로 바꿀 수 있어요. 학교 학사일정도 함께 보이고, 외부 대회는 「대회」를 켜면 접힌 채로 나와요.' },
      { id: '16', category: 'improvement', text: '모든 화면의 제목과 버튼을 같은 자리에 맞추고, 되풀이되던 설명과 장식을 덜어 냈어요. 활동과 프로젝트는 실제 기록과 작품이 먼저 보이고, 휴대폰에서는 목록이 훨씬 위에서 시작해요. 운영 패널은 자주 쓰는 메뉴를 맨 앞에 모았어요.' },
      { id: '15', category: 'improvement', text: '메뉴의 배움에 "스터디 모임"이 생겼어요. 목록에서 바로 신청하고, 방에서는 홈, 회차, 대화, 멤버 네 탭에서 다음 모임과 자료, 과제를 확인해요.' },
      { id: '14', category: 'improvement', text: '사이트가 업데이트되면 열어 둔 화면도 저절로 새 버전으로 바뀌어요. 글을 쓰거나 문제를 푸는 중이면 바꾸지 않고, 다른 화면으로 갈 때 바꿔요.' },
      { id: '13', category: 'feature', text: '파티 게임이 생겼어요. 메뉴의 멤버 > 파티 게임에서 방을 만들고 코드를 알려 주면 최대 8명이 같이 놀 수 있어요. 사이트에 로그인하면 설치 없이 컴퓨터와 휴대폰에서 바로 돼요. 짧은 게임 8가지, 맵을 고르는 보드게임 컴스 마블, 그림 맞히기가 있어요.' },
      { id: '12', category: 'fix', text: '활동 기록 목록의 미리보기에서 문단 사이가 붙어 보이던 문제를 고쳤어요.' },
      { id: '11', category: 'improvement', text: '메뉴를 31개에서 17개로 줄였어요. 사진첩과 활동 기록은 활동에, 작품과 해커톤은 프로젝트에, 모임 신청과 일정 조율, 출석 체크는 모임에 모았어요. 들어가면 위쪽 탭으로 오갈 수 있고, 예전 주소도 그대로 열려요.' },
      { id: '10', category: 'improvement', text: '활동을 올린 뒤 사진첩을 따로 만들지 않아도 돼요. 활동 올리기 한 화면에서 글과 사진을 함께 올리면 활동 타임라인, 활동 기록, 사진첩에 모두 나와요. 사진은 정회원만 볼 수 있어요.' },
      { id: '09', category: 'fix', text: '노트북에서 레트로 테마 홈의 "지원하기" 버튼이 작업 표시줄에 가려지던 것과, 태블릿에서 "질문하기" 버튼이 맨 아래 개인정보처리방침을 덮던 것을 고쳤어요.' },
      { id: '08', category: 'improvement', text: '스터디 지도가 작은 노트북과 태블릿에서도 잘리지 않고 한눈에 들어와요. 태블릿을 세로로 들면 읽기 편한 두 줄 목록으로 보여요.' },
      { id: '07', category: 'improvement', text: '로그인하지 않았을 때 활동과 소개 화면에 보이던 빈 사진 칸을 없앴어요. 사진은 로그인하면 그대로 볼 수 있어요.' },
      { id: '06', category: 'improvement', text: '태블릿에서 레트로, 403호, 폴리오, 청사진, 터미널 테마의 홈을 다시 배치했어요. 글자가 잘리거나 겹치지 않아요.' },
      { id: '05', category: 'improvement', text: '사이트 글꼴을 한 파일로 묶어서, 휴대폰에서 화면이 뜬 뒤 잠깐 멈칫하던 시간이 줄었어요.' },
      { id: '04', category: 'improvement', text: '휴대폰에서 홈이 훨씬 짧아졌어요. 긴 목록은 옆으로 넘겨 보고, 맨 아래 메뉴는 누르면 펼쳐져요. 기본 테마의 스크롤형 홈은 길이가 절반이 됐어요.' },
      { id: '03', category: 'improvement', text: '롤링 페이퍼를 처음 열 때 받는 양을 절반 아래로 줄여서 휴대폰에서도 훨씬 빨리 열려요.' },
      { id: '02', category: 'improvement', text: '롤링 페이퍼에서 지운 편지는 앞부분과 지운 시각이 관리자의 삭제 기록에 남아요. 지우기 전에 화면에서도 알려 드려요.' },
      { id: '01', category: 'fix', text: '전에 홈페이지에 와 본 브라우저에서 롤링 페이퍼 링크를 바로 누르면 "페이지를 찾을 수 없어요"가 나오던 문제를 고쳤어요. 이제 잠시 뒤 저절로 열려요.' },
    ],
  },
  {
    date: '2026-12-23',
    notes: [
      { id: '02', category: 'improvement', text: '롤링 페이퍼의 익명 편지는 부적절한 편지를 관리할 수 있도록 관리자에게 쓴 사람이 보여요. 다른 부원에게는 이름이 보이지 않아요.' },
      { id: '01', category: 'feature', text: '서영민 부원이 만든 롤링 페이퍼를 열었어요. 메뉴의 멤버에서 들어가 부원들에게 편지를 써 보세요. 편지는 12월 25일 오전 9시에, 답장은 1월 1일에 공개돼요.' },
    ],
  },
  {
    date: '2026-12-22',
    notes: [
      { id: '06', category: 'fix', text: '휴대폰에서 문제 화면의 "힌트·질문" 탭이 잘리던 것, 공지 카드가 긴 제목에 화면 밖으로 나가던 것, 장비 대여 버튼이 카드 밖으로 넘치던 것을 고쳤어요.' },
      { id: '05', category: 'improvement', text: '운영진 화면이 넓은 모니터를 넓게 쓰고, 신고·후원자·삭제 보관함 표에서 처리 버튼이 옆으로 밀지 않아도 보여요. 로그는 휴대폰에서 한 건씩 쌓아 보여 주고, 열어 둔 탭도 왼쪽 메뉴에서 바로 보여요.' },
      { id: '04', category: 'improvement', text: '자격증 필기 연습에서 답을 확인하면 정답 보기와 내가 고른 보기를 바로 표시해 줘요.' },
      { id: '03', category: 'fix', text: '휴대폰에서 출석, 신청·수요조사, 모임 신청, 일정 조율, 팀 프로젝트 화면이 옆으로 밀려 버튼이 화면 밖에 있던 문제를 고쳤어요.' },
      { id: '02', category: 'fix', text: '아주 넓은 모니터에서 레트로·청사진 테마 화면이 틀 밖으로 나가거나 버튼이 가려지던 문제를 고쳤어요.' },
      { id: '01', category: 'improvement', text: '자료실과 커뮤니티 목록에서 분류와 작성자가 두 줄로 꺾이지 않게 하고, 좁은 화면에서는 카드로 보여 줘요. 403호 테마의 휴대폰 화면도 다듬었어요.' },
    ],
  },
  {
    date: '2026-12-21',
    notes: [
      { id: '04', category: 'feature', text: 'CTF 웹 실습 문제 7개를 추가했어요. 다른 기기에서 시작한 실습도 이어서 열 수 있어요.' },
      { id: '03', category: 'improvement', text: '알고리즘과 CTF 목록에서 문제를 즐겨찾기하고, 목록의 필터를 유지한 채 이전·다음 문제로 넘어갈 수 있어요. 정렬 기준도 늘었어요.' },
      { id: '02', category: 'improvement', text: '채점 결과가 테스트 케이스마다 차례로 나타나요.' },
      { id: '01', category: 'improvement', text: '디스코드 연동으로 인증된 회원의 기수와 부서 역할을 맞춰 줘요.' },
    ],
  },
  {
    date: '2026-12-19',
    notes: [
      { id: '03', category: 'feature', text: 'CTF에 암호 실습 문제 3개를 추가했어요.' },
      { id: '02', category: 'improvement', text: 'CTF 문제 40개에 직접 분석할 자료 파일을 넣었어요.' },
      { id: '01', category: 'fix', text: '강의 확인 문제에서 보기의 위치나 길이로 정답이 드러나던 문제를 고쳤어요.' },
    ],
  },
  {
    date: '2026-12-17',
    notes: [
      { id: '02', category: 'improvement', text: 'CTF 실습 환경을 문제마다 정해진 주소에서 새 화면으로 열어요.' },
      { id: '01', category: 'improvement', text: 'CTF 문제에서 설명과 내용이 겹치는 첨부 파일을 정리했어요.' },
    ],
  },
  {
    date: '2026-12-16',
    notes: [
      { id: '01', category: 'feature', text: 'CTF 문제실에 실습 환경이 생겼어요. 문제마다 내 전용 실습 서버를 켜서 직접 공격해 볼 수 있어요.' },
    ],
  },
  {
    date: '2026-12-15',
    notes: [
      { id: '04', category: 'feature', text: '정보처리기사, 정보보안기사, SQLD 필기를 4지선다 문제로 연습할 수 있어요. 모든 주제에 문제가 4개 이상 있어요.' },
      { id: '03', category: 'feature', text: '알고리즘, C++, 리버싱, 암호 수학, 앱, 웹 심화, 리눅스 기초 강의의 장 끝에서 관련 연습 문제를 풀 수 있어요.' },
      { id: '02', category: 'improvement', text: '외부 일정에 새 공고가 더 빨리 올라와요.' },
      { id: '01', category: 'fix', text: '키보드로 이동할 때 떠 있는 버튼에서 포커스가 사라지던 문제를 고쳤어요.' },
    ],
  },
  {
    date: '2026-12-12',
    notes: [
      { id: '08', category: 'feature', text: 'Java 심화, 웹 심화, SQL 심화, 알고리즘 심화, C++ 심화, C 심화 강의를 새로 볼 수 있어요.' },
      { id: '07', category: 'feature', text: '알고리즘 분야가 생겼어요. 알고리즘 기초·중급과 수학으로 증명하는 알고리즘, C++ 기초, 암호를 떠받치는 수학, Python 심화 강의를 새로 볼 수 있어요.' },
      { id: '06', category: 'improvement', text: '강의 화면을 읽기 쉽게 다듬었어요. 장마다 읽는 시간과 소절 목록이 보이고, 넓은 화면에서는 지금 읽는 소절이 옆에 표시돼요.' },
      { id: '05', category: 'improvement', text: '자격증 스터디를 다시 만들었어요. 주제별 점수를 보고 약한 주제를 이어 풀거나 모의고사와 오답 노트로 필기를 연습할 수 있어요.' },
      { id: '04', category: 'improvement', text: '외부 일정이 신청 예정·신청 중·신청 마감으로 상태를 나눠 보여 주고, 기본으로 지금 참가할 수 있는 일정만 마감이 가까운 순서로 보여 줘요. 행사 날짜와 빠졌던 공고도 더 정확히 불러와요.' },
      { id: '02', category: 'feature', text: '사이트에 새로 생긴 기능과 달라진 점을 업데이트 소식에서 볼 수 있어요.' },
      { id: '01', category: 'fix', text: '새 버전 배포 뒤에 페이지를 열지 못하면 사이트가 자동으로 새 버전을 불러와요.' },
      { id: '00', category: 'feature', text: 'SQL 중급 강의에서 쿼리 연습 문제 11개를 풀 수 있어요.' },
    ],
  },
  {
    date: '2026-12-11',
    notes: [
      { id: '05', category: 'feature', text: 'Python·웹·C·SQL·Java·Git·앱 중급부터 암호학 기초, 네트워크, 시큐어 코딩, Android 첫걸음까지 강의 11개를 추가했어요.' },
      { id: '04', category: 'improvement', text: '개발·보안 강의에 구조도와 실행 화면을 추가했어요. 휴대폰에서는 큰 그림을 좌우로 밀어 볼 수 있어요.' },
      { id: '03', category: 'feature', text: '강의를 한 장씩 넘겨 읽고, 장 끝에서 확인 문제와 관련 연습 문제를 풀 수 있어요.' },
      { id: '02', category: 'improvement', text: '테마마다 홈과 페이지 배치를 다르게 구성하고, 화면 효과를 가볍게 설정했을 때도 잘 보이도록 다듬었어요.' },
      { id: '01', category: 'fix', text: '보안 관련 문제를 고쳤어요.' },
    ],
  },
  {
    date: '2026-12-10',
    notes: [
      { id: '03', category: 'improvement', text: '회원 이름에 기수를 함께 표시하고, 이름을 눌러 프로필을 열 수 있게 했어요.' },
      { id: '02', category: 'fix', text: '휴대폰에서 질문 버튼이 내용을 가리는 문제를 고치고, 댓글과 입력 양식의 오류 안내를 다듬었어요.' },
      { id: '01', category: 'fix', text: '보안 관련 문제를 고쳤어요.' },
    ],
  },
  {
    date: '2026-12-09',
    notes: [
      { id: '09', category: 'feature', text: '컴퓨터 과학과 리눅스 기초 강의를 추가했어요. 스터디 지도에서 어떤 강의부터 들으면 좋을지 확인할 수 있어요.' },
      { id: '08', category: 'improvement', text: '알고리즘 문제의 시간·메모리 제한을 표시하고, 입체 문제 지도를 더 부드럽게 움직이도록 다듬었어요.' },
      { id: '07', category: 'improvement', text: 'CTF 목록을 정렬하거나 아직 못 푼 문제만 볼 수 있어요. 문제에는 자료와 질문·풀이 탭을 모았어요.' },
      { id: '06', category: 'feature', text: '모임 방에서 날짜를 투표하고 확정 일정을 달력에 추가할 수 있어요. 모임원끼리 보는 사진첩도 생겼어요.' },
      { id: '05', category: 'feature', text: '403호와 장비를 예약하고 승인을 받을 수 있어요. 모임장은 모임 이름으로도 예약할 수 있어요.' },
      { id: '04', category: 'feature', text: '프로필에 표지 사진과 링크를 넣고, 활동으로 얻은 배지와 캠퍼스 배경을 적용할 수 있어요.' },
      { id: '03', category: 'feature', text: '수상 기록과 기수별 기록을 열고, 외부 대회 달력에서 일정과 참가자 모집을 볼 수 있게 했어요.' },
      { id: '02', category: 'feature', text: '회원은 회비 안내를 보고 입금을 알릴 수 있어요. 운영진은 납부 상태를 확인할 수 있어요.' },
      { id: '01', category: 'improvement', text: '홈 달력에서 날짜를 누르면 그 자리에서 당일 일정을 볼 수 있어요.' },
    ],
  },
  {
    date: '2026-12-08',
    notes: [
      { id: '04', category: 'feature', text: '한 주 소식을 사이트에서 확인하고, 이메일이나 웹 푸시 알림을 원하는 항목만 켤 수 있어요.' },
      { id: '03', category: 'feature', text: '동아리 일정을 휴대폰 캘린더에서 구독할 수 있어요. 행사 사진을 모아 보는 사진첩도 열었어요.' },
      { id: '02', category: 'improvement', text: '알고리즘의 문제·제출·채점 현황과 CTF 목록을 찾아보기 쉽게 정리했어요.' },
      { id: '01', category: 'feature', text: '403호 도면을 살린 외관 테마를 추가했어요.' },
    ],
  },
  {
    date: '2026-12-07',
    notes: [
      { id: '03', category: 'feature', text: '보안 심화 강의와 리버싱 스터디를 열고, 자격증 10개의 학습 자료와 실습을 보강했어요.' },
      { id: '02', category: 'feature', text: '알고리즘과 CTF 문제에 난이도를 투표하고, 후기를 남기거나 오류를 알려 줄 수 있어요.' },
      { id: '01', category: 'fix', text: '보안 관련 문제를 고쳤어요.' },
    ],
  },
  {
    date: '2026-12-06',
    notes: [
      { id: '02', category: 'feature', text: '동아리에서 만든 CTF 문제를 직접 풀고 풀이 기록을 남길 수 있는 문제실을 열었어요.' },
      { id: '01', category: 'improvement', text: '스터디 자료에서 실습을 시작하고 학습 진도를 바로 확인할 수 있게 했어요.' },
    ],
  },
  {
    date: '2026-12-05',
    notes: [{ id: '01', category: 'improvement', text: '사이트에서 개인정보처리방침을 확인할 수 있어요.' }],
  },
  {
    date: '2026-12-04',
    notes: [
      { id: '02', category: 'improvement', text: '팀 프로젝트 제출 글에서 마크다운으로 제목, 목록, 코드 등을 쓸 수 있어요.' },
      { id: '01', category: 'improvement', text: '동아리 소개에 활동을 보여 주는 숫자와 사진을 더했어요.' },
    ],
  },
  {
    date: '2026-12-03',
    notes: [{ id: '01', category: 'improvement', text: '외부 일정을 지역과 진행 방식으로 찾아볼 수 있어요. 해커톤·CTF·세미나를 더 모으고 중복 공고를 줄였어요.' }],
  },
  {
    date: '2026-11-25',
    notes: [{ id: '01', category: 'improvement', text: '공개 공지는 로그인 없이 볼 수 있어요. 홈에서는 다음 일정까지 남은 시간을 확인할 수 있어요.' }],
  },
  {
    date: '2026-11-24',
    notes: [
      { id: '04', category: 'feature', text: '오늘·주간 알고리즘 문제, 친구 배틀, 공유 문제집과 동아리 대회를 열었어요.' },
      { id: '03', category: 'feature', text: '스터디 모임에서 회차별 출석과 학습 자료를 확인하고, 스터디 수요조사에 참여할 수 있어요.' },
      { id: '02', category: 'improvement', text: '한눈에 보기 홈에 동아리 소식과 자주 쓰는 메뉴를 정리하고, 터미널·레트로·청사진 테마를 적용할 수 있게 했어요.' },
      { id: '01', category: 'improvement', text: '활동 목록에서 예정·진행 중·종료 상태를 확인할 수 있어요.' },
    ],
  },
  {
    date: '2026-11-23',
    notes: [{ id: '01', category: 'feature', text: '동아리 행사와 수요조사에 사이트에서 신청할 수 있어요.' }],
  },
  {
    date: '2026-11-21',
    notes: [
      { id: '02', category: 'feature', text: '해커톤 작품과 행사 진행 상태를 회차별로 볼 수 있고, 졸업생도 작품 평가에 참여할 수 있어요.' },
      { id: '01', category: 'feature', text: '팀 프로젝트 일정과 팀 구성을 확인할 수 있는 공간을 열고, 역대 회장단 페이지를 추가했어요.' },
    ],
  },
  {
    date: '2026-11-15',
    notes: [{ id: '01', category: 'improvement', text: '사이트 안내에서 실제 메뉴와 버튼을 따라가며 기능을 배울 수 있어요.' }],
  },
]

export const LATEST_UPDATE_NOTE = `${UPDATE_NOTES[0].date}:${UPDATE_NOTES[0].notes[0].id}`

export function shouldShowUpdateNote(seen: string | null, latest: string): boolean {
  return !!seen && /^\d{4}-\d{2}-\d{2}:\d{2}$/.test(seen) && seen < latest
}

export function claimUpdateNote(storage: Pick<Storage, 'getItem' | 'setItem'>, latest = LATEST_UPDATE_NOTE): boolean {
  try {
    const seen = storage.getItem(UPDATE_NOTE_SEEN_KEY)
    const shouldShow = shouldShowUpdateNote(seen, latest)
    if (shouldShow || !seen || !/^\d{4}-\d{2}-\d{2}:\d{2}$/.test(seen)) {
      storage.setItem(UPDATE_NOTE_SEEN_KEY, latest)
    }
    return shouldShow
  } catch {
    return false
  }
}
