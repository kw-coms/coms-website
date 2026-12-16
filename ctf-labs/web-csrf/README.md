# 랩 6: CSRF (`web-csrf`)

**개념.** 로그인한 사람의 브라우저는 다른 사이트의 페이지가 시킨 요청에도 이 사이트의 쿠키를 붙입니다. 서버가 요청이 자기 화면에서 온 것인지 확인하지 않으면, 그 사람의 권한으로 상태가 바뀝니다. 이 랩의 `POST /admin/members/role`은 관리자 쿠키만 보고 처리합니다(약점은 그것 하나).

**방어.** CSRF 토큰, `Origin`(또는 `Referer`) 검사, `SameSite` 쿠키. 같은 랩의 `POST /admin/members/role-safe`는 토큰과 Origin을 검사하므로, 관리자 브라우저가 다른 사이트의 페이지에서 보낸 요청은 거절됩니다.

## 관리자 봇

랩이 관리자의 브라우저를 서버에서 흉내 냅니다(`judge.mjs`, 공용 HTML 토크나이저 `_common/html.mjs`). 페이지에 문자열 검색을 하지 않고, 브라우저가 보낼 요청을 만들어서 이 사이트의 요청 표(`ROUTES`)에 적용합니다. 페이지의 URL은 `https://club-fun.example/page.html`, 이 사이트는 `https://club.example`입니다.

**관리자 봇은 단순한 폼만 이해합니다.** 아래 범위 밖은 "판정하지 않음"입니다. 요청을 만들지 않고, 랩 화면이 이유를 한 줄로 알려 줍니다. 범위 밖의 페이지를 실제 브라우저가 보낼 수 있어도 그것은 문서화된 놓침일 뿐 플래그를 주지 않습니다.

- **페이지:** `svg`, `math`, `template`, `base`, `iframe`, `frame`, `frameset`, `object`, `embed`, `table` 태그가 하나라도 있으면 판정하지 않습니다(외부 콘텐츠와 표 안의 폼은 파서 규칙이 달라 다루지 않습니다). 폼은 10개까지입니다.
- **폼:** `method`가 없거나 `get`·`post`(ASCII 대소문자 무시, 공백 다듬지 않음), `enctype`이 없거나 `application/x-www-form-urlencoded`, `action`은 공백 없는 ASCII 그대로 페이지 URL을 기준으로 풉니다. 컨트롤은 `<input>`(type 없음·`text`·`hidden`·`submit`)과 `<button>`(type 없음·`submit`)뿐입니다. 다른 컨트롤(select, textarea, 체크박스, 라디오, 숫자 …), `disabled`·`required`·`pattern`·`form=`·`on…`·`formaction` 같은 `form…` 속성, 이름이나 id가 `submit`인 요소, 폼 안의 폼이 있으면 그 폼은 판정하지 않습니다. 값은 속성의 디코딩된 값 그대로 보냅니다.
- **제출:** 관리자가 판정 대상 폼의 제출 버튼을 한 번씩 누릅니다(최대 8개). 그리고 페이지에 스크립트 제출이 **하나뿐**이면 따릅니다. 스크립트는 `src`·`nomodule`·`language`·`for`·`event`가 없는 인라인 클래식 스크립트이고, 내용 전체가 `document.forms[N].submit()`, `document.forms['이름'].submit()`, `document.getElementById('id').submit()` 중 하나(공백과 끝의 `;`만 허용)여야 합니다. id나 이름이 겹치면 판정하지 않고, 폼이 스크립트보다 먼저 나와야 하며 그 시점까지 읽힌 컨트롤로 제출합니다.

**알려진 한계(놓침).** 위 범위 밖은 모두 놓칩니다: 외부 콘텐츠(`svg`·`math`·`foreignObject`), `<base>`, select·textarea·체크박스 폼, `formaction`·`formmethod` 같은 버튼 속성, 다른 스크립트와 이벤트 핸들러, 암묵적 제출(Enter). CSS(숨김, 겹침), `target`, 리다이렉트도 다루지 않습니다. 범위 안에서는 브라우저가 보내는 요청만 만들지만, 스크립트가 아닌 다른 방법으로 폼의 값을 바꾸는 페이지는 흉내 내지 않습니다.

페이지는 12,000자, 폼은 10개, 컨트롤은 폼마다 200개까지 보내고, 요청은 8개까지입니다.
