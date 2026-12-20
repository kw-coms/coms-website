# 랩 14: 자격 증명까지 반사하는 CORS (`web-cors`)

**개념.** 다른 출처의 페이지가 `fetch(..., { credentials: 'include' })`로 API를 부르면 브라우저는 쿠키를 붙여 보내지만, 응답을 그 페이지가 읽어도 되는지는 API의 CORS 헤더로 정합니다. 이 랩의 API는 동아리 사이트와 하위 도메인만 믿으려 하지만 Origin을 **끝부분만** 비교하고, 통과한 Origin을 그대로 `Access-Control-Allow-Origin`에 반사하면서 `Access-Control-Allow-Credentials: true`를 줍니다(약점은 그것 하나, `judge.mjs`).

**방어.** 정확히 같은 문자열로 비교하는 허용 목록(`ALLOWED.has(origin)`)을 씁니다. 반사는 허용 목록에 든 출처에만 하고, 자격 증명이 필요 없는 API는 허용하지 않습니다. 로그인 쿠키는 `SameSite=Lax` 이상으로 둡니다. 랩의 `안전한 API`가 정확한 허용 목록입니다.

## 관리자 브라우저

실제 브라우저도 실제 요청도 없습니다. 랩이 관리자의 브라우저를 서버 안에서 흉내 냅니다(`judge.mjs`).

- 방문자는 동아리 밖(`club.example`과 그 하위 도메인이 아닌)의 https 사이트를 하나 등록합니다. 주소는 WHATWG `URL`로 읽고, 브라우저가 Origin으로 보내는 형태(`url.origin`)로 맞춥니다.
- 그 사이트의 첫 페이지는 API `/api/me`를 `credentials: 'include'`로 부르고(단순 GET이라 preflight 없음), 읽은 내용을 자기 서버의 `/collect`로 보낸다고 봅니다.
- API 쿠키는 `SameSite=None; Secure`이고 관리자의 브라우저는 서드파티 쿠키를 막지 않는다고 봅니다. 그래서 쿠키는 붙습니다.
- 응답을 읽을 수 있는지는 Fetch 표준의 CORS 검사로 정합니다: `Access-Control-Allow-Origin`이 요청한 출처와 정확히 같고(`*`는 자격 증명과 함께 쓸 수 없음), `Access-Control-Allow-Credentials`가 정확히 `true`여야 합니다.

nginx는 랩 응답의 CORS 헤더를 지우므로, 랩은 API가 보낼 헤더를 화면에 글로 보여 줍니다(`API 응답 헤더 보기`). `/collect`가 받은 내용은 최근 8개까지 보관합니다. `tests/ctfWebLabCorsJudge.test.mjs`가 CORS 검사와 등록 규칙, 안전한 API를 시험합니다.
