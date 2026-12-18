import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);
const ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
const guessPos = (ja = "") => /(が|けれども|けれど|ので|のに)$/.test(ja) ? "接続詞" : /(する|た|[うくぐすつぬぶむる])$/.test(ja) ? "動詞" : /[いなの]$/.test(ja) ? "形容詞" : /に$/.test(ja) ? "副詞" : "名詞";
const splitJa = (t) => String(t || "").split(/[、，,]\s*/).map((x) => x.trim()).filter(Boolean);
const trim3 = (t) => splitJa(t).slice(0, 3).join("、"); // 訳は3つまで
const inferPos = (w) => w.pos || (/(過去形|過去分詞|現在分詞|三人称)/.test(w.short || "") ? "動詞" : guessPos(splitJa(w.short)[0]));
const isOld = (w) => !w.pos || splitJa(w.short).length > 3 || (w.meaning || "").length > 100 || /の(過去形|過去分詞|現在分詞|三人称単数|複数形|比較級|最上級)/.test(w.short || "");
const msg = (t, ms) => { $("#msg").textContent = t || ""; clearTimeout(msg.t); if (ms) msg.t = setTimeout(() => ($("#msg").textContent = ""), ms); };
const say = (t) => { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = "en-US"; speechSynthesis.speak(u); } catch {} };
if (!SUPABASE_URL) msg("web/config.js に Supabase の URL と鍵を設定してください。");
const sb = createClient(SUPABASE_URL || "http://localhost", SUPABASE_ANON_KEY || "x");

let words = [], quiz = null;
const DEF = { dir: "en", range: "all", count: "10", order: "weak", instant: true, hide: true };
let cfg = { ...DEF };
try { cfg = { ...DEF, ...JSON.parse(localStorage.getItem("cfg") || "{}") }; } catch {}
const saveCfg = () => { try { localStorage.setItem("cfg", JSON.stringify(cfg)); } catch {} };

// ---- 画面切り替え ----
function show(v) {
  ["study", "quiz", "result", "book", "add"].forEach((x) => ($("#v-" + x).hidden = x !== v));
  $("#tabs").hidden = v === "quiz";
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === v || (v === "result" && b.dataset.tab === "study")));
  window.scrollTo(0, 0);
}
$$("#tabs button").forEach((b) => (b.onclick = () => { msg(""); b.dataset.tab === "study" ? renderStudy() : b.dataset.tab === "book" ? renderBook() : null; show(b.dataset.tab); }));

// ---- ログイン ----
const cred = () => ({ email: $("#email").value.trim(), password: $("#pass").value });
$("#login").onclick = async () => { const { error } = await sb.auth.signInWithPassword(cred()); if (error) msg(error.message); };
$("#signup").onclick = async () => { const { error } = await sb.auth.signUp({ ...cred(), options: { emailRedirectTo: location.origin + location.pathname } }); msg(error ? error.message : "登録しました。確認メールが届いたらリンクを開いてからログインしてください。"); };
$("#logout").onclick = () => sb.auth.signOut();
sb.auth.onAuthStateChange((_e, s) => {
  $("#auth").hidden = !!s; $("#app").hidden = !s; $("#logout").hidden = !s; $("#tabs").hidden = !s;
  $("#who").textContent = s ? s.user.email : "";
  if (s) refresh();
});
async function refresh() {
  const { data, error } = await sb.from("words").select("*").order("created_at", { ascending: false });
  if (error) return msg(error.message);
  words = data; renderStudy(); renderBook(); show("study");
}

// ---- 学習設定 ----
const inRange = (w) => ({ all: true, weak: w.wrong > w.correct, new: w.correct + w.wrong === 0, missed: w.wrong > 0 })[cfg.range];
function pool() {
  let l = words.filter(inRange);
  l = cfg.order === "weak" ? [...l].sort((a, b) => (a.correct - a.wrong) - (b.correct - b.wrong) || Math.random() - 0.5) : shuffle(l);
  return shuffle(l.slice(0, cfg.count === "all" ? l.length : +cfg.count));
}
function renderStudy() {
  $("#n-all").textContent = words.length;
  $("#n-new").textContent = words.filter((w) => w.correct + w.wrong === 0).length;
  $("#n-weak").textContent = words.filter((w) => w.wrong > w.correct).length;
  ["dir", "range", "count", "order"].forEach((k) => ($("#s-" + k).value = cfg[k]));
  $("#s-instant").checked = cfg.instant; $("#s-hide").checked = cfg.hide;
  const old = words.filter(isOld);
  $("#old-card").hidden = !old.length;
  $("#old-info").textContent = `品詞が未設定、意味が多すぎる、または「〜の過去形」のような説明だけの単語が${old.length}件あります。Weblioで取り直すと、品詞つき・意味3つまでに整います(手入力した単語は対象外です)。`;
  const n = words.filter(inRange).length;
  $("#s-info").textContent = words.length < 4 ? "4語以上登録すると学習できます(追加タブから登録)。" : n ? `この範囲の単語: ${n}語` : "この範囲に該当する単語がありません。範囲を変えてください。";
  $("#start").disabled = words.length < 4 || !n;
}
["dir", "range", "count", "order"].forEach((k) => ($("#s-" + k).onchange = (e) => { cfg[k] = e.target.value; saveCfg(); renderStudy(); }));
$("#s-instant").onchange = (e) => { cfg.instant = e.target.checked; saveCfg(); };
$("#s-hide").onchange = (e) => { cfg.hide = e.target.checked; saveCfg(); };
$("#start").onclick = () => startQuiz(pool().map((w) => ({ w, dir: cfg.dir === "mix" ? (Math.random() < 0.5 ? "en" : "ja") : cfg.dir })));

// ---- クイズ ----
function startQuiz(items) { quiz = { items, i: 0, score: 0, wrong: [], done: false }; show("quiz"); renderQ(); }
const optsHtml = (it) => it.opts.map((o, i) => `<button class="opt" data-id="${o.id}"><kbd>${i + 1}</kbd>${esc(it.dir === "en" ? trim3(o.short) : o.word)}</button>`).join("");
function renderQ() {
  const it = quiz.items[quiz.i]; if (!it) return renderResult();
  const { w, dir } = it, en = dir === "en";
  // 選択肢は同じ品詞を優先(足りないときだけ他の品詞で補う)
  const cand = words.filter((x) => x.id !== w.id && trim3(x.short) !== trim3(w.short));
  const same = shuffle(cand.filter((x) => inferPos(x) === inferPos(w)));
  it.opts = shuffle([w, ...same.concat(shuffle(cand.filter((x) => !same.includes(x)))).slice(0, 3)]);
  quiz.done = false; quiz.shown = !cfg.hide;
  $("#v-quiz").innerHTML = `<div class="top"><button class="link" data-act="abort">中断</button><span>${quiz.i + 1} / ${quiz.items.length}</span></div>
    <div class="bar"><i style="width:${(quiz.i / quiz.items.length) * 100}%"></i></div>
    <p class="q">${esc(en ? w.word : trim3(w.short))}${en ? ` <button class="spk" data-say="${esc(w.word)}" aria-label="発音">${ICON}</button>` : ""}</p>
    <p class="hint">${en ? "意味を選んでください" : "英単語を選んでください"}</p>
    <div id="opts">${quiz.shown ? optsHtml(it) : '<button class="pri" data-act="reveal">選択肢を表示する</button>'}</div><div id="fb"></div>`;
}
function choose(id) {
  if (quiz.done) return; quiz.done = true;
  const it = quiz.items[quiz.i], w = it.w, ok = id === w.id;
  ok ? (quiz.score++, w.correct++) : (quiz.wrong.push(it), w.wrong++);
  sb.from("words").update({ correct: w.correct, wrong: w.wrong }).eq("id", w.id).then(() => {});
  if (!cfg.instant) { quiz.i++; return renderQ(); }
  $$("#v-quiz .opt").forEach((b) => { b.disabled = true; if (b.dataset.id === w.id) b.classList.add("ok"); else if (b.dataset.id === id) b.classList.add("ng"); });
  const ex = (w.examples || [])[0];
  $("#fb").innerHTML = `<p class="${ok ? "okt" : "ngt"}">${ok ? "正解!" : "不正解"}</p><p><b>${esc(w.word)}</b> <button class="spk" data-say="${esc(w.word)}" aria-label="発音">${ICON}</button><br>${esc(w.meaning && w.meaning.length <= 80 ? w.meaning : trim3(w.short))}</p>
    ${ex ? `<p class="ex">${esc(ex.en)}<br>${esc(ex.ja)}</p>` : ""}<button class="pri" data-act="next">次へ(Enter)</button>`;
}
function next() { if (!quiz.done) return; quiz.i++; renderQ(); }
function renderResult() {
  const n = quiz.items.length;
  $("#v-result").innerHTML = `<div class="card"><p class="hint">結果</p><p class="score">${quiz.score} / ${n}</p><p>正答率 ${Math.round((quiz.score / n) * 100)}%</p>
    ${quiz.wrong.length ? `<h2 style="margin-top:20px">間違えた単語</h2><ul class="wl">${quiz.wrong.map((x) => `<li><b>${esc(x.w.word)}</b> <button class="spk" data-say="${esc(x.w.word)}" aria-label="発音">${ICON}</button><br>${esc(trim3(x.w.short))}</li>`).join("")}</ul>` : "<p>全問正解です!</p>"}</div>
    ${quiz.wrong.length ? `<button class="pri" data-act="retry">間違えた問題だけをやり直す(${quiz.wrong.length}問)</button>` : ""}
    <button class="pri" style="background:var(--card);color:var(--acc);border:1px solid var(--acc)" data-act="again">同じ設定でもう一度</button>
    <button class="link" style="width:100%" data-act="back">設定に戻る</button>`;
  show("result");
}
const onAct = (e) => {
  const t = e.target.closest("button"); if (!t) return;
  if (t.dataset.say) return say(t.dataset.say);
  if (t.classList.contains("opt")) return choose(t.dataset.id);
  const a = t.dataset.act; if (!a) return;
  if (a === "next") next();
  if (a === "reveal") { quiz.shown = true; $("#opts").innerHTML = optsHtml(quiz.items[quiz.i]); }
  if (a === "abort" && confirm("学習を中断しますか?(解いた分の結果は保存済みです)")) { renderStudy(); show("study"); }
  if (a === "retry") startQuiz(quiz.wrong.map((x) => ({ w: x.w, dir: x.dir })));
  if (a === "again") $("#start").click();
  if (a === "back") { renderStudy(); show("study"); }
};
$("#v-quiz").onclick = onAct; $("#v-result").onclick = onAct;
document.addEventListener("keydown", (e) => {
  if ($("#v-quiz").hidden || !quiz) return;
  if (!quiz.shown && !quiz.done && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); $('[data-act="reveal"]')?.click(); }
  else if (quiz.shown && /^[1-4]$/.test(e.key) && !quiz.done) { const o = quiz.items[quiz.i].opts[+e.key - 1]; if (o) choose(o.id); }
  else if (e.key === "Enter" && quiz.done && cfg.instant) { e.preventDefault(); next(); }
});

// ---- 単語帳 ----
function renderBook() {
  const q = $("#b-q").value.trim().toLowerCase(), s = $("#b-sort").value;
  const cmp = { new: () => 0, abc: (a, b) => a.word.localeCompare(b.word), weak: (a, b) => (a.correct - a.wrong) - (b.correct - b.wrong) }[s];
  const l = words.filter((w) => !q || w.word.toLowerCase().includes(q) || (w.short || "").includes(q)).sort(cmp);
  const ja = (w) => (w.meaning && w.meaning.length <= 80 ? w.meaning : trim3(w.short));
  $("#list").innerHTML = l.length ? l.map((w) => `<li><div class="w-top"><b class="w-en">${esc(w.word)}</b>${w.pos ? `<span class="tag">${esc(w.pos)}</span>` : ""}<button class="spk" data-say="${esc(w.word)}" aria-label="発音">${ICON}</button><span class="stat">○${w.correct} ×${w.wrong}</span></div>
    <div class="w-ja">${esc(ja(w))}</div>
    ${(w.examples || []).length ? `<details><summary class="ex">例文</summary>${w.examples.map((x) => `<p class="ex">${esc(x.en)}<br>${esc(x.ja)}</p>`).join("")}</details>` : ""}
    <div class="w-act"><button class="link" data-del="${w.id}">削除</button></div></li>`).join("") : '<li class="ex">単語がありません。追加タブから登録してください。</li>';
}
$("#b-q").oninput = renderBook; $("#b-sort").onchange = renderBook;
$("#list").onclick = async (e) => {
  if (e.target.dataset.say) return say(e.target.dataset.say);
  const id = e.target.dataset.del; if (!id || !confirm("削除しますか?")) return;
  await sb.from("words").delete().eq("id", id); words = words.filter((w) => w.id !== id); renderBook(); renderStudy();
};

// ---- 単語の追加 ----
// 英語だけの行 → Weblioで調べる。 訳つきの行(improve 改善する)や、英語の次の行に書いた日本語の行 → そのまま登録。
const JA = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;
const POSW = "動詞句|句|代名詞|名詞|助動詞|動詞|形容詞|副詞|前置詞|接続詞|間投詞";
const normPos = (p) => (p === "動詞句" ? "動詞" : p);
function senseOf(ja) { // 「動詞：〜を監視する」「改善する、良くなる」 → [{pos, ja}]
  const pm = ja.match(new RegExp(`^(${POSW})[\\s:：]+`));
  const pos = pm ? normPos(pm[1]) : "";
  return (pm ? ja.slice(pm[0].length) : ja).split(/[、,，;；]\s*/).map((x) => x.trim()).filter(Boolean).map((x) => ({ pos: pos || guessPos(x), ja: x }));
}
function parseInput(text) {
  const map = new Map(), bad = []; let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim(); if (!t) continue;
    const m = t.search(JA);
    if (m < 0) { const w = t.toLowerCase(); cur = map.get(w) || { word: w, senses: [] }; map.set(w, cur); continue; }
    const w = t.slice(0, m).replace(/[\s,，、:：=＝]+$/, "").toLowerCase();
    if (w) { cur = map.get(w) || { word: w, senses: [] }; map.set(w, cur); }
    if (!cur) { bad.push(t); continue; }
    cur.senses.push(...senseOf(t.slice(m).replace(/^[\s,，、:：=＝]+/, "")));
  }
  return { list: [...map.values()], bad };
}
function manualOf(e) {
  const s = e.senses; if (!s.length) return null;
  const g = new Map(); s.forEach((x) => g.set(x.pos, [...(g.get(x.pos) || []), x.ja]));
  return { pos: s[0].pos, short: s.slice(0, 3).map((x) => x.ja).join("、"), meaning: [...g].map(([p, a]) => `${p}: ${a.join("、")}`).join(" / "), examples: [] };
}
async function addWords(text, overwrite) {
  const { list, bad } = parseInput(text);
  let ok = 0, skip = 0; const ng = [...bad];
  $("#add").disabled = true;
  for (const [i, e] of list.entries()) {
    const have = words.find((w) => w.word.toLowerCase() === e.word);
    if (have && !overwrite) { skip++; continue; }
    let data = manualOf(e);
    if (!data) {
      msg(`登録中… ${i + 1} / ${list.length}`);
      const r = await sb.functions.invoke("weblio", { body: { word: e.word } });
      if (r.error || r.data?.error) { ng.push(e.word); continue; }
      data = r.data; await new Promise((done) => setTimeout(done, 800));
    }
    const { error } = have ? await sb.from("words").update(data).eq("id", have.id) : await sb.from("words").insert({ word: e.word, ...data });
    error ? ng.push(e.word) : ok++;
  }
  $("#add").disabled = false;
  msg(ok ? `登録完了(${ok}件)` + (ng.length ? ` ・ 登録できなかった${ng.length}件は入力欄に残しました` : "") : ng.length ? `登録できなかった単語が${ng.length}件あります(入力欄に残しました)` : "新しく登録する単語はありませんでした(登録済み)", 5000);
  $("#words").value = ng.join("\n");
  const { data } = await sb.from("words").select("*").order("created_at", { ascending: false });
  if (data) words = data; renderStudy(); renderBook();
}
$("#add").onclick = () => addWords($("#words").value, $("#overwrite").checked);
$("#refresh-old").onclick = () => addWords(words.filter(isOld).map((w) => w.word).join("\n"), true);
