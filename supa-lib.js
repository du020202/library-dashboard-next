/* ============ Supabase 어댑터 (library-dashboard-next) ============
   읽기: 피클이 채우는 lib_ 테이블 -> 화면이 쓰던 DATA 모양으로 바꾼다.
   쓰기: 화면에서 바꾼 것(제외, 직접 추가, 읽음, 취소 요청)만 바뀐 행 단위로 저장한다.
   권한은 서버의 RLS 가 판단한다 (가족은 읽기, 부모만 쓰기). */
(function () {
  'use strict';
  var cfg = window.SUPA_CONFIG || {}, PAGE = 1000;
  var client = null, member = null;
  var OV_TABLES = {
    lib_excluded: ['name'], lib_custom_series: ['name'], lib_book_marks: ['book_key'],
    lib_cancel_requests: ['lib', 'who', 't', 'kind']
  };

  function sb() {
    if (!client) {
      if (!window.supabase || !cfg.url) throw new Error('Supabase 설정을 불러오지 못했습니다');
      /* 저장 키가 가족 대시보드(next)와 같아서, 한쪽에서 로그인하면 다른 쪽도 열린다 */
      client = window.supabase.createClient(cfg.url, cfg.key, {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: 'fdn.auth' }
      });
    }
    return client;
  }
  function check(r) { if (r.error) { var e = new Error(r.error.message); e.status = r.status; e.code = r.error.code; throw e; } return r.data; }
  /* 서버가 한 번에 주는 행 수에 한도가 있으므로 끝까지 나눠 받는다 */
  function all(table, order, tweak) {
    var out = [];
    function next() {
      var q = sb().from(table).select('*');
      order.forEach(function (c) { q = q.order(c); });
      if (tweak) q = tweak(q);
      return q.range(out.length, out.length + PAGE - 1).then(check).then(function (rows) {
        out = out.concat(rows);
        return rows.length === PAGE ? next() : out;
      });
    }
    return next();
  }
  /* 원래 데이터는 값이 없으면 키 자체가 없었다. null 을 지워 같은 모양으로 맞춘다 */
  function clean(r, rename) {
    var o = {};
    Object.keys(r).forEach(function (k) { if (r[k] !== null) o[(rename || {})[k] || k] = r[k]; });
    return o;
  }
  function desc(k) { return function (a, b) { var x = a[k] || '', y = b[k] || ''; return x < y ? 1 : x > y ? -1 : 0; }; }

  function loadData() {
    return Promise.all([
      all('lib_feed', ['section']), all('lib_loans', ['id']), all('lib_reserves', ['id']), all('lib_holds', ['id']),
      all('lib_logs', ['id']), all('lib_series', ['name']), all('lib_books', ['list', 'book_key'])
    ]).then(function (r) {
      var D = {};
      r[0].forEach(function (x) { D[x.section] = x.payload; });
      if (D.booksHintHtml) D.booksHintHtml = String(D.booksHintHtml).replace(/\(⚙️ 토큰[^)]*\)/, '(바로 저장)');
      D.loans = r[1].map(function (x) { return clean(x); });
      D.reserves = r[2].map(function (x) { return clean(x); });
      D.holds = r[3].map(function (x) { return clean(x, { from_lib: 'from', to_lib: 'to' }); });
      D.logs = r[4].map(function (x) { return clean(x); });
      D.series = r[5].map(function (x) {
        var o = clean(x, { gap_note: 'gapNote' }), extra = o.extra || {};
        delete o.extra;
        Object.keys(extra).forEach(function (k) { if (!(k in o)) o[k] = extra[k]; });
        return o;
      }).sort(desc('last'));
      function books(list) {
        return r[6].filter(function (x) { return x.list === list; }).map(function (x) { return x.payload; }).sort(desc('date'));
      }
      D.recs = books('recs'); D.newbooks = books('newbooks');
      return D;
    });
  }

  /* ---------- 화면에서 바꾸는 값: ov <-> 행 ---------- */
  function keyOf(table, row) { return OV_TABLES[table].map(function (c) { return row[c]; }).join('\u0001'); }
  function toRows(ov) {
    var m = {};
    Object.keys(OV_TABLES).forEach(function (t) { m[t] = {}; });
    function put(t, row) { m[t][keyOf(t, row)] = row; }
    (ov.excluded || []).forEach(function (n) { if (n) put('lib_excluded', { name: String(n) }); });
    (ov.added || []).forEach(function (c) {
      if (c && c.name) put('lib_custom_series', { name: String(c.name), start: +c.start || 0, target: +c.target || 0, memo: String(c.memo || '') });
    });
    (ov.readBooks || []).forEach(function (k) { if (k) put('lib_book_marks', { book_key: String(k), is_read: true }); });
    (ov.unreadBooks || []).forEach(function (k) { if (k) put('lib_book_marks', { book_key: String(k), is_read: false }); });
    (ov.cancelRequests || []).forEach(function (c) {
      if (c && c.t) put('lib_cancel_requests', { lib: c.lib || '', who: c.who || '', t: c.t, kind: c.kind || '' });
    });
    return m;
  }
  function loadOv() {
    return Promise.all([
      all('lib_excluded', ['created_at', 'name']), all('lib_custom_series', ['name']), all('lib_book_marks', ['book_key']),
      all('lib_cancel_requests', OV_TABLES.lib_cancel_requests, function (q) { return q.is('processed_at', null); })
    ]).then(function (r) {
      return {
        excluded: r[0].map(function (x) { return x.name; }),
        added: r[1].map(function (x) { return { name: x.name, start: x.start, target: x.target, memo: x.memo }; }),
        readBooks: r[2].filter(function (x) { return x.is_read; }).map(function (x) { return x.book_key; }),
        unreadBooks: r[2].filter(function (x) { return !x.is_read; }).map(function (x) { return x.book_key; }),
        cancelRequests: r[3].map(function (x) { return { lib: x.lib, who: x.who, t: x.t, kind: x.kind, requestedAt: x.requested_at }; })
      };
    });
  }
  function delRow(table, row) {
    var q = sb().from(table).delete();
    OV_TABLES[table].forEach(function (c) { q = q.eq(c, row[c]); });
    return q.then(check);
  }
  /* prev(마지막으로 서버와 맞춘 값)와 다른 행만 보낸다. 다른 기기가 바꾼 행은 건드리지 않는다 */
  function push(prev, next) {
    var a = toRows(prev), b = toRows(next), p = Promise.resolve();
    Object.keys(OV_TABLES).forEach(function (t) {
      var ups = [];
      Object.keys(b[t]).forEach(function (k) {
        if (JSON.stringify(a[t][k]) !== JSON.stringify(b[t][k])) ups.push(b[t][k]);
      });
      Object.keys(a[t]).forEach(function (k) {
        if (!(k in b[t])) p = p.then(function () { return delRow(t, a[t][k]); });
      });
      if (!ups.length) return;
      if (t === 'lib_cancel_requests') {
        /* 이 테이블은 고칠 권한이 없다. 전에 처리된 같은 요청이 남아 있을 수 있어 지우고 넣는다 */
        ups.forEach(function (row) {
          p = p.then(function () { return delRow(t, row); }).then(function () { return sb().from(t).insert(row).then(check); });
        });
      } else {
        p = p.then(function () { return sb().from(t).upsert(ups, { onConflict: OV_TABLES[t].join(',') }).then(check); });
      }
    });
    return p;
  }

  function identify(session) {
    return sb().from('family_members').select('member_key,display_name,role').eq('user_id', session.user.id).maybeSingle()
      .then(check).then(function (m) {
        if (!m) throw new Error('이 계정은 가족 구성원으로 등록되어 있지 않습니다');
        member = m;
        return m;
      });
  }
  window.LibSupa = {
    session: function () { return sb().auth.getSession().then(function (r) { return r.data && r.data.session; }); },
    signIn: function (email, password) {
      return sb().auth.signInWithPassword({ email: email, password: password }).then(function (r) {
        if (!r.error) return r.data.session;
        var e = new Error(r.error.status === 400 ? '이메일 또는 비밀번호가 맞지 않습니다' : '로그인하지 못했습니다: ' + r.error.message);
        throw e;
      });
    },
    signOut: function () { member = null; return sb().auth.signOut({ scope: 'local' }); },
    identify: identify,
    member: function () { return member; },
    load: function () { return Promise.all([loadData(), loadOv()]).then(function (r) { return { data: r[0], ov: r[1] }; }); },
    loadOv: loadOv, push: push
  };
})();
