# 랩 6: CSRF (`web-csrf`)

**개념.** 로그인한 사람의 브라우저는 다른 사이트의 페이지가 시킨 요청에도 이 사이트의 쿠키를 붙입니다. 서버가 요청이 자기 화면에서 온 것인지 확인하지 않으면, 그 사람의 권한으로 상태가 바뀝니다. 이 랩의 `POST /admin/members/role`은 관리자 쿠키만 보고 처리합니다(약점은 그것 하나).

**방어.** CSRF 토큰, `Origin`(또는 `Referer`) 검사, `SameSite` 쿠키. 같은 랩의 `POST /admin/members/role-safe`는 토큰과 Origin을 검사하므로, 관리자 브라우저가 다른 사이트의 페이지에서 보낸 요청은 거절됩니다.

## 관리자 봇

랩이 관리자의 브라우저를 서버에서 흉내 냅니다(`judge.mjs`, 공용 HTML 토크나이저 `_common/html.mjs`). 페이지에 문자열 검색을 하지 않고, 브라우저가 보낼 요청을 만들어서 이 사이트의 요청 표(`ROUTES`)에 적용합니다. 페이지의 URL은 `https://club-fun.example/page.html`, 이 사이트는 `https://club.example`입니다.

**관리자 봇은 단순한 폼만 이해합니다.** 아래 범위 밖은 "판정하지 않음"입니다. 요청을 만들지 않고, 랩 화면이 이유를 한 줄로 알려 줍니다. 범위 밖의 페이지를 실제 브라우저가 보낼 수 있어도 그것은 문서화된 놓침일 뿐 플래그를 주지 않습니다.

- **페이지:** `<form>`이 정확히 하나여야 합니다. `svg`, `math`, `template`, `base`, `iframe`, `frame`, `frameset`, `object`, `embed`, `table` 태그가 하나라도 있으면 판정하지 않습니다(외부 콘텐츠와 표 안의 폼은 파서 규칙이 달라 다루지 않습니다). 어떤 요소에도 `on…` 속성과 `form=` 속성이 없어야 하고, 폼의 `<input>`·`<button>`의 `name`을 뺀 모든 `id`·`name`이 없어야 합니다(`document.forms`, `getElementById`, `html`·`body` 이름 가리기를 막습니다). 폼 밖의 컨트롤도 판정하지 않습니다. 이름 있는 컨트롤은 200개까지이고 넘으면 줄이지 않고 판정하지 않습니다.
- **폼:** `method`가 없거나 `get`·`post`(ASCII 대소문자 무시, 공백 다듬지 않음), `enctype`이 없거나 `application/x-www-form-urlencoded`, `action`은 공백 없는 ASCII 그대로 페이지 URL을 기준으로 풉니다. 컨트롤은 `<input>`(type 없음·`text`·`hidden`·`submit`)과 `<button>`(type 없음·`submit`)뿐입니다. 다른 컨트롤(select, textarea, 체크박스, 라디오, 숫자 …), `disabled`·`required`·`pattern`·`formaction` 같은 `form…` 속성, 이름이 `submit`인 컨트롤이 있으면 그 폼은 판정하지 않습니다. 값은 속성의 디코딩된 값 그대로 보냅니다.
- **제출:** 관리자가 제출 버튼을 한 번씩 누릅니다(최대 8개). 그리고 페이지에 스크립트가 **하나**이고 그 내용 전체가 `document.forms[0].submit()`(공백과 끝의 `;`만 허용, `src`·`nomodule`·`language`·`for`·`event` 없음)이면 그 제출도 따릅니다. 다른 `<script>`는 하나라도 있으면 페이지를 판정하지 않습니다. 폼이 스크립트보다 먼저 나와야 하고 그 시점까지 읽힌 컨트롤로 제출합니다.
- **인코딩:** 제출한 페이지는 `text/html; charset=utf-8`로 열리고 폼 값은 UTF-8로 보낸다고 봅니다.

**알려진 한계(놓침).** 위 범위 밖은 모두 놓칩니다: 폼이 둘 이상인 페이지, `forms['이름']`·`getElementById` 자동 제출, 외부 콘텐츠(`svg`·`math`·`foreignObject`), `<base>`, select·textarea·체크박스 폼, `formaction`·`formmethod` 같은 버튼 속성, 이벤트 핸들러, 암묵적 제출(Enter). CSS(숨김, 겹침), `target`, 리다이렉트도 다루지 않습니다.

페이지는 12,000자, 이름 있는 컨트롤은 200개까지이고, 요청은 8개까지입니다.
