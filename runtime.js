/* Standalone runtime for the School Management System.
   Stands in for the hosted dashboard runtime: loads the sample CSV files, keeps
   saved records in this browser (localStorage), works out calculations and
   draws every part of the page. */
(function () {
  'use strict';
  var STORE_KEY = 'sms-store-v1';
  var DATASETS = {
    sample_classes: { file: 'data/class_teachers.csv' },
    sample_learning_areas: { file: 'data/learning_areas.csv' },
    sample_results: { file: 'data/class_results.csv' },
    classes: { store: 'data/school/classes' },
    entered_lessons: { store: 'data/school/lessons' },
    entered_marks: { store: 'data/school/marks' },
    applications: { store: 'data/school/applications' },
    fee_schedule: { store: 'data/school/fees' },
    attendance: { store: 'data/school/attendance' },
    homework: { store: 'data/school/homework' },
    payments: { store: 'data/school/payments' },
    promotions: { store: 'data/school/promotions' },
    school_profile: { store: 'data/school/settings/profile' }
  };

  // ---------- saved records ----------
  function readStore() { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); } catch (e) { return {}; } }
  var store = readStore();
  function writeStore() { localStorage.setItem(STORE_KEY, JSON.stringify(store)); changed(); }
  function parent(path) { return path.split('/').slice(0, -1).join('/'); }
  function storeRows(path) {
    var parts = path.split('/').length;
    if (parts % 2 === 0) { return store[path] ? [Object.assign({ id: path.split('/').pop() }, store[path])] : []; }
    return Object.keys(store).filter(function (k) { return parent(k) === path; }).sort()
      .map(function (k) { return Object.assign({ id: k.split('/').pop() }, store[k]); });
  }
  function newId() { var c = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', s = ''; for (var i = 0; i < 20; i++) s += c[Math.floor(Math.random() * c.length)]; return s; }
  var db = {
    doc: function (path) {
      return {
        set: function (data) { store[path] = JSON.parse(JSON.stringify(data)); writeStore(); return Promise.resolve(); },
        update: function (data) { store[path] = Object.assign({}, store[path] || {}, JSON.parse(JSON.stringify(data))); writeStore(); return Promise.resolve(); },
        delete: function () { delete store[path]; writeStore(); return Promise.resolve(); },
        get: function () { return Promise.resolve(store[path] ? Object.assign({}, store[path]) : null); }
      };
    },
    collection: function (path) {
      return { add: function (data) { var id = newId(); store[path + '/' + id] = JSON.parse(JSON.stringify(data)); writeStore(); return Promise.resolve({ id: id }); } };
    }
  };
  window.claude = {
    use: function (name) {
      if (name === 'db') return Promise.resolve(db);
      if (name === 'user') return Promise.resolve({ id: function () { return Promise.resolve('this-browser'); } });
      return Promise.reject(new Error(name + ' is not available in this copy'));
    }
  };

  // ---------- data ----------
  var files = {}, version = 0, calcs = {}, memo = {};
  function fileData(id) { return files[id]; }
  function data(id) {
    var ds = DATASETS[id];
    if (ds && ds.store) return { status: 'ok', data: storeRows(ds.store), refreshing: false, truncated: false };
    if (ds && ds.file) return files[id] ? { status: 'ok', data: files[id], columns: files[id].columns, refreshing: false, truncated: false } : { status: 'loading', data: [] };
    var c = calcs[id];
    if (!c) return { status: 'missing', data: [] };
    if (memo[id] && memo[id].v === version) return memo[id].r;
    var ins = c.inputs.map(data);
    var r;
    if (ins.some(function (d) { return d.status === 'loading'; })) r = { status: 'loading', data: null };
    else {
      try { r = { status: 'ok', data: c.fn.apply(null, ins.map(function (d) { return d.data; })) }; }
      catch (e) { console.error('calc ' + id, e); r = { status: 'error', data: null, message: String(e) }; }
    }
    memo[id] = { v: version, r: r };
    return r;
  }

  // ---------- drawings ----------
  var drawings = {}, order = [], onDataFns = [], made = new WeakMap(), running = false, scheduled = false, ready = false;
  function runOne(name, el) {
    var spec = drawings[name];
    if (!spec || el.closest('[hidden]')) return;
    try {
      if (typeof spec === 'function') spec(el);
      else {
        var m = made.get(el);
        if (!m) { el.replaceChildren(); m = { v: spec.mount ? spec.mount(el) : undefined }; made.set(el, m); }
        if (spec.update) spec.update(el, m.v);
      }
    } catch (e) { console.error('drawing ' + name, e); }
  }
  function runName(name) { document.querySelectorAll('[data-draw="' + name + '"]').forEach(function (el) { runOne(name, el); }); }
  function runAll() {
    if (!ready) return;
    running = true;
    onDataFns.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
    order.forEach(runName);
    running = false;
    if (observer) observer.takeRecords();
  }
  function schedule() { if (scheduled) return; scheduled = true; requestAnimationFrame(function () { scheduled = false; runAll(); }); }
  function changed() { version++; schedule(); }

  window.dash = {
    data: data,
    calc: function (id, spec) { calcs[id] = { inputs: spec.inputs || [], fn: spec.fn }; },
    loader: function () {},
    draw: function (name, spec) {
      if (spec === undefined) { if (ready) runName(name); return; }
      if (!(name in drawings)) order.push(name);
      drawings[name] = spec;
      if (ready) runName(name);
    },
    onData: function (fn) { onDataFns.push(fn); try { fn(); } catch (e) { console.error(e); } },
    refresh: function () { changed(); },
    params: function () { return {}; },
    setParams: function () {}, resetParams: function () {}, setLink: function () {},
    colors: ['#8fbaff', '#7fe0a6', '#f5d27a', '#ff9090', '#c9a7ff', '#6fd3e0']
  };

  // ---------- start ----------
  var observer = null;
  function start() {
    ready = true;
    observer = new MutationObserver(function () { if (!running) schedule(); });
    observer.observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
    document.addEventListener('toggle', function () { schedule(); }, true);
    var t = null;
    window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(schedule, 150); });
    runAll();
    Object.keys(DATASETS).forEach(function (id) {
      var f = DATASETS[id].file; if (!f) return;
      fetch(f).then(function (r) { if (!r.ok) throw new Error(f + ' ' + r.status); return r.text(); })
        .then(function (txt) { files[id] = d3.csvParse(txt); changed(); })
        .catch(function (e) { console.error(e); files[id] = []; changed(); });
    });
    window.addEventListener('storage', function (e) { if (e.key === STORE_KEY) { store = readStore(); changed(); } });
  }
  window.addEventListener('load', start);

  // ---------- backup and restore ----------
  window.SMS_BACKUP = {
    download: function () {
      var blob = new Blob([JSON.stringify({ app: 'school-management-system', saved: new Date().toISOString(), records: store }, null, 1)], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'school-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    },
    restore: function (file, done) {
      file.text().then(function (t) {
        var j = JSON.parse(t); if (!j || typeof j.records !== 'object') throw new Error('Not a backup file');
        store = j.records; writeStore(); done(null);
      }).catch(function (e) { done(e); });
    },
    clear: function () { store = {}; writeStore(); }
  };
})();
