# library-dashboard-next

도서관 대시보드의 Supabase 전환 화면. 가족 계정으로 로그인하면 열린다. 이 저장소에는 공개 키만 있고 데이터는 없다.

| 파일 | 역할 |
|---|---|
| `index.html` | 기존 화면. 잠금과 저장 부분만 Supabase 로 바꿈 |
| `supa-lib.js` | 로그인, `lib_` 테이블 읽기, 바뀐 행만 저장 |
| `config.js` | Supabase 주소와 공개 키 |
| `vendor/supabase.js` | supabase-js 브라우저 번들 |
