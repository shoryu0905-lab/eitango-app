import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);
const msg = (t) => ($("#msg").textContent = t || "");
const say = (t) => { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = "en-US"; speechSynthesis.speak(u); } catch {} };
if (!SUPABASE_URL) msg("web/config.js に Supabase の URL と鍵を設定してください。");
const sb = createClient(SUPABASE_URL || "http://localhost", SUPABASE_ANON_KEY || "x");

let words = [], quiz = null;
const DEF = { dir: "en", range: "all", count: "10", order: "weak", instant: true };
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
  $("#s-instant").checked = cfg.instant;
  const n = words.filter(inRange).length;
  $("#s-info").textContent = words.length < 4 ? "4語以上登録すると学習できます(追加タブから登録)。" : n ? `この範囲の単語: ${n}語` : "この範囲に該当する単語がありません。範囲を変えてください。";
  $("#start").disabled = words.length < 4 || !n;
}
["dir", "range", "count", "order"].forEach((k) => ($("#s-" + k).onchange = (e) => { cfg[k] = e.target.value; saveCfg(); renderStudy(); }));
$("#s-instant").onchange = (e) => { cfg.instant = e.target.checked; saveCfg(); };
$("#start").onclick = () => startQuiz(pool().map((w) => ({ w, dir: cfg.dir === "mix" ? (Math.random() < 0.5 ? "en" : "ja") : cfg.dir })));

// ---- クイズ ----
function startQuiz(items) { quiz = { items, i: 0, score: 0, wrong: [], done: false }; show("quiz"); renderQ(); }
function renderQ() {
  const it = quiz.items[quiz.i]; if (!it) return renderResult();
  const { w, dir } = it, en = dir === "en";
  it.opts = shuffle([w, ...shuffle(words.filter((x) => x.id !== w.id && x.short !== w.short)).slice(0, 3)]);
  quiz.done = false;
  $("#v-quiz").innerHTML = `<div class="top"><button class="link" data-act="abort">中断</button><span>${quiz.i + 1} / ${quiz.items.length}</span></div>
    <div class="bar"><i style="width:${(quiz.i / quiz.items.length) * 100}%"></i></div>
    <p class="q">${esc(en ? w.word : w.short)}${en ? ` <button class="spk" data-say="${esc(w.word)}" aria-label="発音">🔊</button>` : ""}</p>
    <p class="hint">${en ? "意味を選んでください" : "英単語を選んでください"}</p>
    ${it.opts.map((o, i) => `<button class="opt" data-id="${o.id}"><kbd>${i + 1}</kbd>${esc(en ? o.short : o.word)}</button>`).join("")}<div id="fb"></div>`;
}
function choose(id) {
  if (quiz.done) return; quiz.done = true;
  const it = quiz.items[quiz.i], w = it.w, ok = id === w.id;
  ok ? (quiz.score++, w.correct++) : (quiz.wrong.push(it), w.wrong++);
  sb.from("words").update({ correct: w.correct, wrong: w.wrong }).eq("id", w.id).then(() => {});
  if (!cfg.instant) { quiz.i++; return renderQ(); }
  $$("#v-quiz .opt").forEach((b) => { b.disabled = true; if (b.dataset.id === w.id) b.classList.add("ok"); else if (b.dataset.id === id) b.classList.add("ng"); });
  const ex = (w.examples || [])[0];
  $("#fb").innerHTML = `<p class="${ok ? "okt" : "ngt"}">${ok ? "正解!" : "不正解"}</p><p><b>${esc(w.word)}</b> <button class="spk" data-say="${esc(w.word)}" aria-label="発音">🔊</button><br>${esc(w.short)}</p>
    ${ex ? `<p class="ex">${esc(ex.en)}<br>${esc(ex.ja)}</p>` : ""}<button class="pri" data-act="next">次へ(Enter)</button>`;
}
function next() { if (!quiz.done) return; quiz.i++; renderQ(); }
function renderResult() {
  const n = quiz.items.length;
  $("#v-result").innerHTML = `<div class="card"><p class="hint">結果</p><p class="score">${quiz.score} / ${n}</p><p>正答率 ${Math.round((quiz.score / n) * 100)}%</p>
    ${quiz.wrong.length ? `<h2 style="margin-top:20px">間違えた単語</h2><ul class="wl">${quiz.wrong.map((x) => `<li><b>${esc(x.w.word)}</b> <button class="spk" data-say="${esc(x.w.word)}" aria-label="発音">🔊</button><br>${esc(x.w.short)}</li>`).join("")}</ul>` : "<p>全問正解です!</p>"}</div>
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
  if (a === "abort" && confirm("学習を中断しますか?(解いた分の結果は保存済みです)")) { renderStudy(); show("study"); }
  if (a === "retry") startQuiz(quiz.wrong.map((x) => ({ w: x.w, dir: x.dir })));
  if (a === "again") $("#start").click();
  if (a === "back") { renderStudy(); show("study"); }
};
$("#v-quiz").onclick = onAct; $("#v-result").onclick = onAct;
document.addEventListener("keydown", (e) => {
  if ($("#v-quiz").hidden || !quiz) return;
  if (/^[1-4]$/.test(e.key) && !quiz.done) { const o = quiz.items[quiz.i].opts[+e.key - 1]; if (o) choose(o.id); }
  else if (e.key === "Enter" && quiz.done && cfg.instant) { e.preventDefault(); next(); }
});

// ---- 単語帳 ----
function renderBook() {
  const q = $("#b-q").value.trim().toLowerCase(), s = $("#b-sort").value;
  const cmp = { new: () => 0, abc: (a, b) => a.word.localeCompare(b.word), weak: (a, b) => (a.correct - a.wrong) - (b.correct - b.wrong) }[s];
  const l = words.filter((w) => !q || w.word.toLowerCase().includes(q) || (w.short || "").includes(q)).sort(cmp);
  $("#list").innerHTML = l.length ? l.map((w) => `<li><b>${esc(w.word)}</b> <button class="spk" data-say="${esc(w.word)}" aria-label="発音">🔊</button><span class="badge">${esc(w.pos)} ・ ○${w.correct} ×${w.wrong}</span>
    <div>${esc(w.short)}</div><details><summary class="ex">詳細・例文</summary><p>${esc(w.meaning)}</p>${(w.examples || []).map((x) => `<p class="ex">${esc(x.en)}<br>${esc(x.ja)}</p>`).join("")}</details>
    <button class="link" data-del="${w.id}">削除</button></li>`).join("") : '<li class="ex">単語がありません。追加タブから登録してください。</li>';
}
$("#b-q").oninput = renderBook; $("#b-sort").onchange = renderBook;
$("#list").onclick = async (e) => {
  if (e.target.dataset.say) return say(e.target.dataset.say);
  const id = e.target.dataset.del; if (!id || !confirm("削除しますか?")) return;
  await sb.from("words").delete().eq("id", id); words = words.filter((w) => w.id !== id); renderBook(); renderStudy();
};

// ---- 単語の追加(改行で区切る・登録済みはスキップ) ----
async function addWords(list) {
  const have = new Set(words.map((w) => w.word.toLowerCase()));
  const uniq = [...new Set(list.map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const fresh = uniq.filter((x) => !have.has(x));
  let ok = 0; const ng = [];
  $("#add").disabled = true;
  for (const [i, w] of fresh.entries()) {
    msg(`Weblioで検索中… ${i + 1}/${fresh.length} ${w}`);
    const { data, error } = await sb.functions.invoke("weblio", { body: { word: w } });
    if (error || data?.error) { ng.push(w); continue; }
    const { error: e2 } = await sb.from("words").insert({ word: w, ...data });
    e2 ? ng.push(w) : ok++;
    await new Promise((r) => setTimeout(r, 800));
  }
  $("#add").disabled = false;
  msg(`追加 ${ok}件 / 重複スキップ ${uniq.length - fresh.length}件` + (ng.length ? ` / 失敗: ${ng.join(", ")}` : ""));
  $("#words").value = ng.join("\n");
  const { data } = await sb.from("words").select("*").order("created_at", { ascending: false });
  if (data) words = data; renderStudy(); renderBook();
}
$("#add").onclick = () => addWords($("#words").value.split(/\r?\n/));
