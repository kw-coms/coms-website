# 랩 6: CSRF (`web-csrf`)

**개념.** 로그인한 사람의 브라우저는 다른 사이트의 페이지가 시킨 요청에도 이 사이트의 쿠키를 붙입니다. 서버가 요청이 자기 화면에서 온 것인지 확인하지 않으면, 그 사람의 권한으로 상태가 바뀝니다. 이 랩의 `POST /admin/members/role`은 관리자 쿠키만 보고 처리합니다(약점은 그것 하나).

**방어.** CSRF 토큰, `Origin`(또는 `Referer`) 검사, `SameSite` 쿠키. 같은 랩의 `POST /admin/members/role-safe`는 토큰과 Origin을 검사하므로, 관리자 브라우저가 다른 사이트의 페이지에서 보낸 요청은 거절됩니다.

## 관리자 봇

랩이 관리자의 브라우저를 서버에서 흉내 냅니다(`judge.mjs`, 공용 HTML 토크나이저 `_common/html.mjs`). 페이지에 문자열 검색을 하지 않고, 브라우저가 실제로 보낼 요청을 만들어서 이 사이트의 요청 표(`ROUTES`)에 적용합니다.

- 페이지 주소는 `https://club-fun.example/page.html`, 이 사이트는 `https://club.example`입니다. 폼의 `action`은 `<base href>`와 페이지 주소를 기준으로 풀립니다. 이 사이트가 아닌 곳으로 가는 폼은 영향이 없습니다.
- 메서드(`method`, 버튼의 `formmethod`), 인코딩(`enctype`, `formenctype`), 주소(`formaction`)는 브라우저처럼 읽습니다. 이 사이트는 `application/x-www-form-urlencoded`만 읽으므로 다른 인코딩은 415입니다.
- 보내는 값은 이름이 있고 `disabled`가 아닌 컨트롤(`input`, `textarea`, `select`, 누른 버튼)이고, 체크박스·라디오는 `checked`일 때만입니다. `form="id"` 속성과 폼 안의 `<form>` 무시도 따릅니다. 주석, `<template>`, `<textarea>` 안의 글자는 마크업이 아닙니다.
- 제출은 두 가지입니다. 하나는 관리자가 제출 버튼(`<button>`, `type=submit`·`image`)을 한 번씩 누르는 것으로, 최대 8개이고 `required`가 비어 있으면 브라우저가 막듯이 막습니다. 다른 하나는 스크립트 전체가 `document.forms[N].submit()`, `document.forms["이름"].submit()`, `document.getElementById("id").submit()` 한 줄뿐인 경우로, 그 스크립트가 있는 시점까지 읽힌 컨트롤로 제출합니다.

**알려진 한계.** 일부러 단순하게 둔 부분입니다. 스크립트는 위의 한 줄 호출만 이해하고 다른 코드는 실행하지 않습니다. CSS(숨김, 겹침)는 보지 않고, `pattern`·`min`·`type=email` 같은 다른 검증, `fieldset disabled`, 암묵적 제출(Enter), `target`, 리다이렉트는 다루지 않습니다. `select`의 `required`도 보지 않습니다. 이 한계가 판정을 더 후하게 만들 수는 있어도(브라우저가 막을 요청을 보내는 경우), 플래그로 가는 길은 이 사이트 요청 하나뿐입니다.

페이지는 12,000자, 폼은 10개, 컨트롤은 폼마다 200개, 요청은 8개까지입니다.
