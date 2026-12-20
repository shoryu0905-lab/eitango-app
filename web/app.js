import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);
const ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
const spkBtn = (t) => `<button class="spk" data-say="${esc(t)}" aria-label="発音">${ICON}</button>`;

// ---- 表示用の整形(品詞ラベル・「〜の過去形」などの説明は表示しない) ----
const POSL = /^(代名詞|名詞|助動詞|動詞句|動詞|形容詞|副詞|前置詞|接続詞|間投詞|句)[:：]\s*/;
const INFL = /[A-Za-z][A-Za-z' -]*の(?:過去形|過去分詞|現在分詞|三人称単数現在形?|三人称単数形?|複数形|比較級|最上級)(?:[、,]?\s*または(?:過去形|過去分詞|現在分詞|複数形))*[。、,]?\s*/g;
const clean = (t) => String(t || "").replace(INFL, "").replace(/^[\s:：、,。]+/, "").trim();
const splitJa = (t) => String(t || "").split(/[、，,]\s*/).map((x) => x.trim()).filter(Boolean);
const trim3 = (t) => splitJa(t).slice(0, 3).join("、"); // 訳は3つまで
const sh = (w) => trim3(clean(w.short));
const dispJa = (w) => {
  const m = w.meaning || "";
  if (m && m.length <= 80) { const p = m.split(" / ").map((g) => clean(g.replace(POSL, ""))).filter(Boolean); if (p.length) return p.join(" / "); }
  return sh(w);
};
const tagsOf = (w) => { const t = [...new Set((w.meaning || "").split(" / ").map((g) => POSL.exec(g)?.[1]).filter(Boolean))]; return t.length ? t : w.pos ? [w.pos] : []; };
const guessPos = (ja = "") => /(が|けれども|けれど|ので|のに)$/.test(ja) ? "接続詞" : /(する|た|[うくぐすつぬぶむる])$/.test(ja) ? "動詞" : /[いなのだ]$/.test(ja) ? "形容詞" : /に$/.test(ja) ? "副詞" : "名詞";
const inferPos = (w) => w.pos || (/(過去形|過去分詞|現在分詞|三人称)/.test(w.short || "") ? "動詞" : guessPos(splitJa(clean(w.short))[0]));
const isOld = (w) => !tried.has(w.id) && (!w.pos || splitJa(w.short).length > 3 || (w.meaning || "").length > 100 || /の(過去形|過去分詞|現在分詞|三人称単数|複数形|比較級|最上級)/.test(w.short || ""));

const IV = [0, 1, 2, 4, 8, 16, 32, 64]; // 復習の間隔(日)
const dueNow = (w, now = new Date()) => !w.due || new Date(w.due) <= now;
function nextSrs(w, ok, now = new Date()) { // 不正解は最初からやり直し。正解は、期限が来ていれば間隔を延ばす
  if (!ok) return { box: 0, due: now.toISOString() };
  if (!dueNow(w, now)) return null;
  const box = Math.min((w.box || 0) + 1, 7);
  return { box, due: new Date(now.getTime() + IV[box] * 864e5).toISOString() };
}
const CH = 100; // 1章あたりの単語数(登録順に自動で区切る)
const matchGroup = (w, g) => g === "all" || (g === "fav" ? !!w.fav : g.startsWith("ch:") ? w._ch === +g.slice(3) : (w.tags || []).includes(g.slice(4)));
function assignChapters() { // 登録順に通し番号(_no)と章(_ch)を付ける(画面だけの情報で、DBには保存しない)
  [...words].sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || (a.id < b.id ? -1 : 1)).forEach((w, i) => { w._no = i + 1; w._ch = Math.floor(i / CH) + 1; });
}
const chapterList = () => {
  const m = new Map();
  for (const w of words) { const c = m.get(w._ch) || { n: w._ch, count: 0, lo: Infinity, hi: 0 }; c.count++; c.lo = Math.min(c.lo, w._no); c.hi = Math.max(c.hi, w._no); m.set(w._ch, c); }
  return [...m.values()].sort((a, b) => a.n - b.n);
};
// ---- 例文(出典は出さない・単語を目立たせる) ----
const cleanSrc = (t) => String(t || "").replace(/\s+[-－―–]\s+[^-－―–]*$/, "").trim();
const hl = (en, word) => { const e = esc(en), k = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return e.replace(new RegExp("\\b(" + k + "\\w*)", "gi"), "<mark>$1</mark>"); };
const pickEx = (w) => { const l = w.examples || [], re = new RegExp("\\b" + w.word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); return l.find((x) => re.test(x.en)) || l[0]; };
const noListen = (t) => String(t || "").replace(/\s*発音を聞く\s*/g, " ").trim();
const exHtml = (w, ex) => ex && ex.en ? `<div class="exb"><p class="exe">${hl(noListen(ex.en), w.word)}</p>${cleanSrc(noListen(ex.ja)) ? `<p class="exj">${esc(cleanSrc(noListen(ex.ja)))}</p>` : ""}</div>` : "";
const msg = (t, ms, keep) => { $("#msg").textContent = t || ""; clearTimeout(msg.t); msg.keep = !!(keep && t); if (ms) msg.t = setTimeout(() => ($("#msg").textContent = ""), ms); };
document.addEventListener("keydown", () => { if (msg.keep) msg(""); }); // 残しておく表示は、キーボードを押したときと、下のタブを押したときだけ消す(タップやスクロールでは消さない)
const say = (t) => { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = "en-US"; speechSynthesis.speak(u); } catch {} };
if (!SUPABASE_URL) msg("web/config.js に Supabase の URL と鍵を設定してください。");
const sb = createClient(SUPABASE_URL || "http://localhost", SUPABASE_ANON_KEY || "x");
const hasSrs = () => !words.length || "box" in words[0];
function record(w, ok) { // 回数を保存し、復習の日程も更新する(日程の列が無くても回数は保存される)
  ok ? w.correct++ : w.wrong++;
  sb.from("words").update({ correct: w.correct, wrong: w.wrong }).eq("id", w.id).then(() => {});
  if (!("box" in w)) return;
  const n = nextSrs(w, ok); if (!n) return;
  Object.assign(w, n);
  sb.from("words").update(n).eq("id", w.id).then(() => {});
}
async function setFav(w, v) { // お気に入りの付け外し(列が無ければ案内を出す)
  if (!!w.fav === v) return true;
  if (!hasSrs()) { msg("お気に入りを使うには、先にSQL(migration_002.sql)の実行が必要です。", 6000); return false; }
  w.fav = v;
  const { error } = await sb.from("words").update({ fav: v }).eq("id", w.id);
  if (error) { w.fav = !v; msg("保存できませんでした。", 4000); return false; }
  return true;
}

let words = [], quiz = null, fc = null;
const DEF = { dir: "en", range: "all", count: "10", order: "weak", instant: true, hide: true, front: "en", group: "all", fresh: "5", mode: "card", autofav: false, cardex: true, limit: "0", addex: true };
let cfg = { ...DEF };
try { cfg = { ...DEF, ...JSON.parse(localStorage.getItem("cfg") || "{}") }; } catch {}
const saveCfg = () => { try { localStorage.setItem("cfg", JSON.stringify(cfg)); } catch {} };
let tried = new Set(); // 取り直しを試した単語のid(この端末に保存)
try { tried = new Set(JSON.parse(localStorage.getItem("tried") || "[]")); } catch {}
const saveTried = () => { try { localStorage.setItem("tried", JSON.stringify([...tried])); } catch {} };
let exTried = new Set(); // 例文の取得を試した単語のid(この端末に保存)
try { exTried = new Set(JSON.parse(localStorage.getItem("exTried") || "[]")); } catch {}
const saveExTried = () => { try { localStorage.setItem("exTried", JSON.stringify([...exTried])); } catch {} };
const isNoEx = (w) => !(w.examples || []).length && !exTried.has(w.id);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const TABS = ["study", "book", "add"]; let curView = "study";
// ---- 画面切り替え ----
function show(v) {
  ["study", "quiz", "card", "result", "book", "add"].forEach((x) => ($("#v-" + x).hidden = x !== v));
  $("#tabs").hidden = v === "quiz" || v === "card";
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === v || (v === "result" && b.dataset.tab === "study")));
  if (v !== "book" && selMode) endSel(); // 単語帳から離れたら、選択モードは終える
  curView = v; if (TABS.includes(v)) { try { localStorage.setItem("tab", v); } catch {} } // 開き直したときに戻れるよう、最後のタブを覚えておく
  window.scrollTo(0, 0);
}
$$("#tabs button").forEach((b) => (b.onclick = () => { msg(""); b.dataset.tab === "study" ? renderStudy() : b.dataset.tab === "book" ? renderBook() : null; show(b.dataset.tab); }));

// ---- ログイン ----
const cred = () => ({ email: $("#email").value.trim(), password: $("#pass").value });
$("#login").onclick = async () => { const { error } = await sb.auth.signInWithPassword(cred()); if (error) msg(error.message); };
$("#signup").onclick = async () => { const { error } = await sb.auth.signUp({ ...cred(), options: { emailRedirectTo: location.origin + location.pathname } }); msg(error ? error.message : "登録しました。確認メールが届いたらリンクを開いてからログインしてください。"); };
$("#logout").onclick = () => sb.auth.signOut();
let loadedFor = null, lastFetch = 0;
sb.auth.onAuthStateChange((_e, s) => {
  if (s && loadedFor === s.user.id) return; // 他のアプリから戻ったときなどの再通知では、今の画面を動かさない
  $("#auth").hidden = !!s; $("#app").hidden = !s; $("#logout").hidden = !s; $("#tabs").hidden = !s;
  $("#who").textContent = s ? s.user.email : "";
  loadedFor = s ? s.user.id : null;
  if (s) refresh(true);
});
// Supabaseは1回に1000行までしか返さないので、1000行ずつ最後まで取得する
async function fetchAllWords() {
  const all = [], SIZE = 1000;
  for (let from = 0; ; from += SIZE) {
    const { data, error } = await sb.from("words").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + SIZE - 1);
    if (error) return { data: null, error };
    all.push(...data);
    if (data.length < SIZE) break;
  }
  return { data: all, error: null };
}
async function loadWords() {
  const { data, error } = await fetchAllWords();
  if (error) { msg(error.message); return false; }
  words = data; lastFetch = Date.now(); assignChapters(); renderStudy(); renderBook(); return true;
}
// 開いた直後だけ、前回の続き(途中の学習 → なければ前回のタブと位置)に戻す
async function refresh(first = false) { if (await loadWords() && first && !restoreSession()) restoreView(); }

// ---- 学習設定 ----
const inRange = (w) => matchGroup(w, cfg.group) && ({ all: true, weak: w.wrong > w.correct, new: w.correct + w.wrong === 0, missed: w.wrong > 0 })[cfg.range];
function pool() {
  let l = words.filter(inRange);
  l = cfg.order === "weak" ? [...l].sort((a, b) => (a.correct - a.wrong) - (b.correct - b.wrong) || Math.random() - 0.5) : shuffle(l);
  return shuffle(l.slice(0, cfg.count === "all" ? l.length : +cfg.count));
}
const reviewPool = () => {
  const g = words.filter((w) => matchGroup(w, cfg.group)), now = new Date();
  const dueL = g.filter((w) => w.due && new Date(w.due) <= now).sort((a, b) => new Date(a.due) - new Date(b.due));
  return { dueL, fresh: shuffle(g.filter((w) => !w.due)).slice(0, +cfg.fresh) };
};
const groupOptions = () => ['<option value="all">すべて</option>', '<option value="fav">★ お気に入り</option>', ...chapterList().map((c) => `<option value="ch:${c.n}">第${c.n}章(No.${c.lo}〜${c.hi})</option>`), ...[...new Set(words.flatMap((w) => w.tags || []))].sort().map((t) => `<option value="tag:${esc(t)}">${esc(t)}</option>`)].join("");
function fillGroup(sel, val) { sel.innerHTML = groupOptions(); sel.value = val; if (sel.value !== val) sel.value = "all"; return sel.value; }
function renderStudy() {
  cfg.group = fillGroup($("#s-group"), cfg.group);
  $("#n-all").textContent = words.length;
  $("#n-new").textContent = words.filter((w) => w.correct + w.wrong === 0).length;
  $("#n-weak").textContent = words.filter((w) => w.wrong > w.correct).length;
  ["dir", "range", "count", "order", "front", "fresh", "limit"].forEach((k) => ($("#s-" + k).value = cfg[k]));
  ["instant", "hide", "autofav", "cardex"].forEach((k) => ($("#s-" + k).checked = cfg[k]));
  $("#a-ex").checked = cfg.addex;
  $("#m-card").hidden = cfg.mode !== "card"; $("#m-quiz").hidden = cfg.mode !== "quiz";
  $$("#mode-seg button").forEach((b) => { const on = b.dataset.mode === cfg.mode; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
  const old = words.filter(isOld);
  $("#old-card").hidden = !old.length;
  $("#old-info").textContent = `品詞が未設定、意味が多すぎる、または「〜の過去形」のような説明だけの単語が${old.length}件あります。Weblioで取り直すと、品詞つき・意味3つまでに整います(手入力した単語は対象外です)。Weblioで見つからない単語は直らないので、入力欄に残ります。訳を付けて登録してください。`;
  const noEx = words.filter(isNoEx);
  $("#ex-card").hidden = !noEx.length;
  $("#ex-info").textContent = `例文がない単語が${noEx.length}件あります。Weblioから例文だけを取得して付けます(意味や品詞は変えません)。見つからない単語は、そのままです。`;
  $("#migrate").hidden = hasSrs();
  const { dueL, fresh } = reviewPool();
  $("#rv-info").textContent = !words.length ? "追加タブから単語を登録してください。" : `復習の期限が来た単語 ${dueL.length}語 ・ 新しい単語 ${fresh.length}語`;
  $("#start-review").disabled = !hasSrs() || !(dueL.length + fresh.length);
  const n = words.filter(inRange).length;
  $("#s-info").textContent = !words.length ? "" : n ? `この範囲の単語: ${n}語(4択は4語以上で開始できます)` : "この範囲に該当する単語がありません。範囲を変えてください。";
  $("#start-card").disabled = !n;
  $("#start").disabled = words.length < 4 || !n;
}
["dir", "range", "count", "order", "front", "group", "fresh", "limit"].forEach((k) => ($("#s-" + k).onchange = (e) => { cfg[k] = e.target.value; saveCfg(); renderStudy(); }));
["instant", "hide", "autofav", "cardex"].forEach((k) => ($("#s-" + k).onchange = (e) => { cfg[k] = e.target.checked; saveCfg(); }));
$("#mode-seg").onclick = (e) => { const b = e.target.closest("button"); if (b) { cfg.mode = b.dataset.mode; saveCfg(); renderStudy(); } };
const pick = (key, val) => (val === "mix" ? (Math.random() < 0.5 ? "en" : "ja") : val);
$("#start").onclick = () => startQuiz(pool().map((w) => ({ w, dir: pick("dir", cfg.dir) })));
$("#start-card").onclick = () => startCards(pool().map((w) => ({ w, front: pick("front", cfg.front) })));
$("#start-review").onclick = () => { const { dueL, fresh } = reviewPool(); startCards([...dueL, ...fresh].slice(0, 30).map((w) => ({ w, front: pick("front", cfg.front) })), "review"); };

// ---- 4択クイズ ----
function startQuiz(items) { quiz = { items, total: items.length, i: 0, score: 0, wrong: [], done: false, fb: false }; show("quiz"); renderQ(); }
const optsHtml = (it) => it.opts.map((o, i) => `<button class="opt" data-id="${o.id}"><kbd>${i + 1}</kbd>${esc(it.dir === "en" ? sh(o) : o.word)}</button>`).join("");
function renderQ() {
  const it = quiz.items[quiz.i]; if (!it) return renderResult();
  const { w, dir } = it, en = dir === "en";
  const cand = words.filter((x) => x.id !== w.id && sh(x) !== sh(w));
  const same = shuffle(cand.filter((x) => inferPos(x) === inferPos(w))); // 同じ品詞を優先
  it.opts = shuffle([w, ...same.concat(shuffle(cand.filter((x) => !same.includes(x)))).slice(0, 3)]);
  stopTimer(); quiz.done = false; quiz.fb = false; quiz.shown = !cfg.hide;
  $("#v-quiz").innerHTML = `<div class="top"><button class="link" data-act="abort">中断</button><span>${quiz.i + 1} / ${quiz.items.length}</span></div>
    <div class="bar"><i style="width:${(quiz.i / quiz.items.length) * 100}%"></i></div>
    ${+cfg.limit ? '<div class="tbar"><i id="tbari"></i></div><p class="hint" id="tleft" style="margin:4px 0 0;text-align:right"></p>' : ""}
    <p class="q">${esc(en ? w.word : sh(w))}${en ? " " + spkBtn(w.word) : ""}</p>
    <p class="hint">${en ? "意味を選んでください" : "英単語を選んでください"}</p>
    <div id="opts">${quiz.shown ? optsHtml(it) : '<button class="pri" data-act="reveal">選択肢を表示する</button>'}</div>
    <button class="sec" style="width:100%;margin-top:6px" data-act="idk">わからない</button><div id="fb"></div>`;
  startTimer(); saveSession();
}
function choose(id, timeout = false) { // id === null は「わからない」(timeout は時間切れ)
  if (quiz.done) return; quiz.done = true; stopTimer();
  const it = quiz.items[quiz.i], w = it.w, ok = id === w.id, idk = id === null;
  ok ? quiz.score++ : quiz.wrong.push(it);
  record(w, ok);
  if (idk && !timeout && cfg.autofav && hasSrs()) setFav(w, true);
  saveSession();
  if (!cfg.instant && !idk) { quiz.i++; return renderQ(); }
  if (!quiz.shown) { quiz.shown = true; $("#opts").innerHTML = optsHtml(it); }
  $('[data-act="idk"]')?.remove();
  $$("#v-quiz .opt").forEach((b) => { b.disabled = true; if (b.dataset.id === w.id) b.classList.add("ok"); else if (b.dataset.id === id) b.classList.add("ng"); });
  const ex = pickEx(w); quiz.fb = true;
  $("#fb").innerHTML = `<p class="${ok ? "okt" : "ngt"}">${ok ? "正解!" : timeout ? "時間切れ" : idk ? "答えを確認しましょう" : "不正解"}</p><p><b>${esc(w.word)}</b> ${spkBtn(w.word)}<br>${esc(dispJa(w))}</p>
    ${exHtml(w, ex)}<button class="pri" data-act="next">次へ(Enter)</button>`;
}
function next() { if (!quiz.done) return; quiz.i++; renderQ(); }
function renderResult() {
  stopTimer(); clearSession();
  const n = quiz.items.length;
  $("#v-result").innerHTML = `<div class="card"><p class="hint">結果${quiz.total > n ? `(途中で終了: ${n} / ${quiz.total}問)` : ""}</p><p class="score">${quiz.score} / ${n}</p><p>正答率 ${Math.round((quiz.score / n) * 100)}%</p>
    ${quiz.wrong.length ? `<h2 style="margin-top:20px">間違えた・わからなかった単語</h2><ul class="wl">${quiz.wrong.map((x) => `<li><b>${esc(x.w.word)}</b> ${spkBtn(x.w.word)}<br>${esc(dispJa(x.w))}</li>`).join("")}</ul>` : "<p>全問正解です!</p>"}</div>
    ${quiz.wrong.length ? `<button class="pri" data-act="retry">間違えた問題だけをやり直す(${quiz.wrong.length}問)</button>` : ""}
    <button class="sec" style="width:100%;margin-top:10px" data-act="again">同じ設定でもう一度</button><button class="link" style="width:100%" data-act="back">設定に戻る</button>`;
  show("result");
}

// ---- フラッシュカード(右スワイプ=わかる / 左スワイプ=わからない / タップで裏返す) ----
function startCards(items, mode = "card") { fc = { items, mode, total: items.length, i: 0, known: [], unknown: [], flipped: false, busy: false }; show("card"); renderCard(); }
function renderCard() {
  const it = fc.items[fc.i]; if (!it) return renderCardResult();
  fc.flipped = false; fc.busy = false;
  $("#v-card").innerHTML = `<div class="top"><button class="link" data-act="abort">中断</button><span>${fc.i + 1} / ${fc.items.length}</span></div>
    <div class="bar"><i style="width:${(fc.i / fc.items.length) * 100}%"></i></div>
    <p class="hint" style="margin:8px 0 0;text-align:center">わかる ${fc.known.length} ・ わからない ${fc.unknown.length}</p>
    <div class="fcard" id="fcard"></div>
    <div style="text-align:center"><button class="link" id="favbtn" data-act="fav"></button> <button class="link" id="exbtn" data-act="ex"></button></div>
    <p class="hint" style="text-align:center">タップで裏返す ・ 右へスワイプ=わかる ・ 左へスワイプ=わからない</p>
    <div class="row"><button class="sec" data-act="unknown">← わからない</button><button class="pri" style="margin-top:0" data-act="know">わかる →</button></div>`;
  paintCard(); updateFavBtn(); saveSession();
}
function paintCard() {
  const it = fc.items[fc.i], w = it.w, side = fc.flipped ? (it.front === "en" ? "ja" : "en") : it.front, ex = pickEx(w);
  $("#fcard").innerHTML = `<span class="side">${side === "en" ? "英語" : "日本語"}</span>` +
    (side === "en" ? `<p class="fw">${esc(w.word)}</p>${spkBtn(w.word)}` : `<p class="fj">${esc(dispJa(w))}</p>`) +
    (fc.flipped ? `<div>${tagsOf(w).map((t) => `<span class="tag">${esc(t)}</span>`).join(" ")}</div>${cfg.cardex ? exHtml(w, ex) : ""}` : "");
}
function updateFavBtn() { const w = fc.items[fc.i]?.w; if (w && $("#favbtn")) $("#favbtn").textContent = w.fav ? "★ お気に入り済み(押すと外す)" : "☆ お気に入りに入れる"; if ($("#exbtn")) $("#exbtn").textContent = cfg.cardex ? "例文: 表示中(押すと隠す)" : "例文: 非表示(押すと表示)"; }
async function toggleCardFav() { const w = fc.items[fc.i]?.w; if (!w) return; await setFav(w, !w.fav); updateFavBtn(); }
function flipCard() {
  if (!fc || fc.busy || !fc.items[fc.i]) return;
  fc.flipped = !fc.flipped; paintCard();
}
function markCard(known) {
  if (!fc || fc.busy || !fc.items[fc.i]) return; fc.busy = true;
  const it = fc.items[fc.i], w = it.w;
  known ? fc.known.push(it) : fc.unknown.push(it);
  record(w, known); if (!known && cfg.autofav && hasSrs()) setFav(w, true); fc.i++; renderCard();
}
function renderCardResult() {
  clearSession();
  const n = fc.known.length + fc.unknown.length, u = fc.unknown;
  $("#v-result").innerHTML = `<div class="card"><p class="hint">${fc.mode === "review" ? "今日の復習の結果" : "フラッシュカードの結果"}${fc.total > n ? `(途中で終了: ${n} / ${fc.total}枚)` : ""}</p><p class="score">${fc.known.length} / ${n}</p><p>わかった ${fc.known.length}枚 ・ わからなかった ${u.length}枚</p>
    ${u.length ? `<h2 style="margin-top:20px">わからなかった単語</h2><p class="hint">${hasSrs() ? "苦手に記録しました。次の復習にすぐ出ます。" : "苦手に記録しました。"}${cfg.autofav && hasSrs() ? " お気に入りにも入れました。" : ""}</p><ul class="wl">${u.map((x) => `<li><button class="star${x.w.fav ? " on" : ""}" data-favw="${x.w.id}" aria-label="お気に入り">★</button><b>${esc(x.w.word)}</b> ${spkBtn(x.w.word)}<br>${esc(dispJa(x.w))}</li>`).join("")}</ul>${cfg.autofav && hasSrs() ? "" : '<button class="sec" style="width:100%;margin-top:8px" data-act="favall">わからなかった単語をすべてお気に入りに入れる</button>'}` : "<p>全部わかりました!</p>"}</div>
    ${u.length ? `<button class="pri" data-act="cretry">わからなかったカードだけをもう一度(${u.length}枚)</button>` : ""}
    <button class="sec" style="width:100%;margin-top:10px" data-act="cagain">同じ設定でもう一度</button><button class="link" style="width:100%" data-act="back">設定に戻る</button>`;
  show("result");
}
let drag = null;
$("#v-card").addEventListener("pointerdown", (e) => {
  const c = e.target.closest(".fcard"); if (!c || e.target.closest("button") || !fc || fc.busy) return;
  drag = { c, x: e.clientX, dx: 0 }; c.setPointerCapture(e.pointerId); c.style.transition = "none";
});
$("#v-card").addEventListener("pointermove", (e) => {
  if (!drag) return; drag.dx = e.clientX - drag.x;
  drag.c.style.transform = `translateX(${drag.dx}px) rotate(${drag.dx / 20}deg)`;
  drag.c.dataset.dir = drag.dx > 40 ? "r" : drag.dx < -40 ? "l" : "";
});
const endDrag = (e) => {
  if (!drag) return; const { c, dx } = drag; drag = null; c.style.transition = "transform .18s";
  if (Math.abs(dx) > 90) { fc.busy = true; c.style.transform = `translateX(${dx > 0 ? 600 : -600}px) rotate(${dx > 0 ? 25 : -25}deg)`; setTimeout(() => { fc.busy = false; markCard(dx > 0); }, 180); }
  else { c.style.transform = ""; delete c.dataset.dir; if (e.type === "pointerup" && Math.abs(dx) < 8) flipCard(); }
};
$("#v-card").addEventListener("pointerup", endDrag); $("#v-card").addEventListener("pointercancel", endDrag);

// ---- ボタン操作 ----
function abortSession() { // 途中でやめても、ここまでの結果を表示する(1問も解いていなければ、そのまま戻る)
  const inQuiz = !$("#v-quiz").hidden, done = inQuiz ? quiz.i + (quiz.done ? 1 : 0) : fc.known.length + fc.unknown.length;
  if (!done) { stopTimer(); clearSession(); renderStudy(); return show("study"); }
  if (!confirm("ここで終わって、結果を見ますか?(ここまでの結果は保存済みです)")) return;
  if (inQuiz) { quiz.items = quiz.items.slice(0, done); renderResult(); } else renderCardResult();
}
const onAct = (e) => {
  const t = e.target.closest("button"); if (!t) return;
  if (t.dataset.say) return say(t.dataset.say);
  if (t.classList.contains("opt")) return choose(t.dataset.id);
  if (t.dataset.favw) { const w = words.find((x) => x.id === t.dataset.favw); return setFav(w, !w.fav).then(() => t.classList.toggle("on", !!w.fav)); }
  const a = t.dataset.act; if (!a) return;
  if (a === "next") next();
  if (a === "fav") toggleCardFav();
  if (a === "ex") { cfg.cardex = !cfg.cardex; saveCfg(); paintCard(); updateFavBtn(); }
  if (a === "favall") Promise.all(fc.unknown.map((x) => setFav(x.w, true))).then((r) => { if (r.every(Boolean)) { $$("#v-result .star").forEach((b) => b.classList.add("on")); t.textContent = "お気に入りに入れました"; t.disabled = true; } });
  if (a === "idk") choose(null);
  if (a === "know") markCard(true);
  if (a === "unknown") markCard(false);
  if (a === "reveal") { quiz.shown = true; $("#opts").innerHTML = optsHtml(quiz.items[quiz.i]); }
  if (a === "abort") abortSession();
  if (a === "retry") startQuiz(quiz.wrong.map((x) => ({ w: x.w, dir: x.dir })));
  if (a === "again") $("#start").click();
  if (a === "cretry") startCards(fc.unknown.map((x) => ({ w: x.w, front: x.front })), fc.mode);
  if (a === "cagain") $(fc.mode === "review" ? "#start-review" : "#start-card").click();
  if (a === "back") { renderStudy(); show("study"); }
};
["#v-quiz", "#v-card", "#v-result"].forEach((s) => ($(s).onclick = onAct));
document.addEventListener("keydown", (e) => {
  if (!$("#v-quiz").hidden && quiz) {
    if (!quiz.shown && !quiz.done && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); $('[data-act="reveal"]')?.click(); }
    else if (quiz.shown && /^[1-4]$/.test(e.key) && !quiz.done) { const o = quiz.items[quiz.i].opts[+e.key - 1]; if (o) choose(o.id); }
    else if (e.key === "Enter" && quiz.fb) { e.preventDefault(); next(); }
  } else if (!$("#v-card").hidden && fc) {
    if (e.key === "ArrowRight") markCard(true);
    else if (e.key === "ArrowLeft") markCard(false);
    else if ([" ", "Enter", "ArrowUp", "ArrowDown"].includes(e.key)) { e.preventDefault(); flipCard(); }
  }
});

// ---- 単語帳 ----
let collapsed = null; // 閉じている章(初回は最新の章だけ開く)
let selMode = false, lastShown = [], lastVisible = []; // 選択モード(まとめて削除)の状態
const sel = new Set();
const itemFull = (w) => `<li><div class="w-top"><button class="star${w.fav ? " on" : ""}" data-fav="${w.id}" aria-label="お気に入り">★</button><b class="w-en">${esc(w.word)}</b>${tagsOf(w).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}${spkBtn(w.word)}<span class="stat">○${w.correct} ×${w.wrong}</span></div>
    <div class="w-ja">${esc(dispJa(w))}</div>
    ${(w.tags || []).length ? `<div class="chips">${w.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join("")}</div>` : ""}
    ${(w.examples || []).length ? `<details><summary class="ex">例文</summary>${w.examples.map((x) => exHtml(w, x)).join("")}</details>` : ""}
    <div class="w-act"><button class="link" data-grp="${w.id}">グループ</button><button class="link" data-del="${w.id}">削除</button></div></li>`;
const itemSel = (w) => `<li data-id="${w.id}" class="${sel.has(w.id) ? "sel" : ""}"><div class="w-top"><input type="checkbox" class="selcb" ${sel.has(w.id) ? "checked" : ""} aria-label="選択"><b class="w-en">${esc(w.word)}</b>${tagsOf(w).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}${spkBtn(w.word)}</div><div class="w-ja">${esc(dispJa(w))}</div></li>`;
const itemHtml = (w) => (selMode ? itemSel(w) : itemFull(w));
function renderBook() {
  const q = $("#b-q").value.trim().toLowerCase(), s = $("#b-sort").value, g = fillGroup($("#b-group"), $("#b-group").value || "all");
  const cmp = { new: (a, b) => a._no - b._no, latest: (a, b) => b._no - a._no, abc: (a, b) => a.word.localeCompare(b.word), weak: (a, b) => (a.correct - a.wrong) - (b.correct - b.wrong) }[s];
  const l = words.filter((w) => matchGroup(w, g) && (!q || w.word.toLowerCase().includes(q) || dispJa(w).includes(q))).sort(cmp);
  let html = ""; lastShown = l; lastVisible = [];
  if (s === "new") { // 章ごとに見出しを付ける(見出しを押すと開閉、「学習」でその章だけ出題)
    const chs = chapterList(); if (collapsed === null) collapsed = new Set(chs.slice(0, -1).map((c) => c.n));
    const by = new Map(); l.forEach((w) => by.set(w._ch, [...(by.get(w._ch) || []), w]));
    html = chs.filter((c) => by.has(c.n)).map((c) => {
      const items = by.get(c.n), weak = items.filter((w) => w.wrong > w.correct).length, open = !collapsed.has(c.n);
      if (open) lastVisible.push(...items);
      return `<li class="chh"><button class="chtog" data-ch="${c.n}" aria-expanded="${open}">${open ? "▼" : "▶"} 第${c.n}章 <small>No.${c.lo}〜${c.hi}</small></button><span class="stat">${c.count}語${weak ? ` ・ 苦手${weak}` : ""}</span>${selMode ? `<button class="link" data-chsel="${c.n}">${items.every((w) => sel.has(w.id)) ? "章を解除" : "章を全選択"}</button>` : `<button class="link" data-chstudy="${c.n}">学習</button>`}</li>` + (open ? items.map(itemHtml).join("") : "");
    }).join("");
  } else { html = l.map(itemHtml).join(""); lastVisible = l; }
  $("#list").innerHTML = html || '<li class="ex">単語がありません。追加タブから登録してください。</li>';
}
$("#b-q").oninput = renderBook; $("#b-sort").onchange = renderBook; $("#b-group").onchange = renderBook;
$("#list").onclick = async (e) => {
  const t = e.target.closest("button");
  if (selMode) { // 選択モード:行をタップで選択/解除。章の見出しの開閉・章ごとの選択・発音は使える
    if (t?.dataset.say) return say(t.dataset.say);
    if (t?.dataset.chsel) return selChapter(+t.dataset.chsel);
    if (t?.dataset.ch) { const n = +t.dataset.ch; collapsed.has(n) ? collapsed.delete(n) : collapsed.add(n); return renderBook(); }
    const li = e.target.closest("li[data-id]"); if (li) toggleSelLi(li, e.target);
    return;
  }
  if (!t) return;
  if (t.dataset.say) return say(t.dataset.say);
  if (t.dataset.ch) { const n = +t.dataset.ch; collapsed.has(n) ? collapsed.delete(n) : collapsed.add(n); return renderBook(); }
  if (t.dataset.chstudy) { cfg.group = "ch:" + t.dataset.chstudy; saveCfg(); renderStudy(); return show("study"); }
  if (t.dataset.fav) { const w = words.find((x) => x.id === t.dataset.fav); await setFav(w, !w.fav); return renderBook(); }
  if (t.dataset.grp) return openGroup(t.dataset.grp);
  const id = t.dataset.del; if (!id || !confirm("削除しますか?")) return;
  await sb.from("words").delete().eq("id", id); words = words.filter((w) => w.id !== id); assignChapters(); renderBook(); renderStudy();
};
// グループの選択(チェックで付け外し・新しいグループも作れる)
let gid = null;
function openGroup(id) {
  const w = words.find((x) => x.id === id); gid = id;
  if (!hasSrs()) return msg("グループを使うには、先にSQL(migration_002.sql)の実行が必要です。", 6000);
  const all = [...new Set(words.flatMap((x) => x.tags || []))].sort();
  $("#g-title").textContent = `${w.word} のグループ`;
  $("#g-list").innerHTML = all.length ? all.map((t) => `<label class="chk"><input type="checkbox" value="${esc(t)}" ${(w.tags || []).includes(t) ? "checked" : ""}>${esc(t)}</label>`).join("") : '<p class="hint">まだグループがありません。下で作れます。</p>';
  $("#g-new").value = ""; $("#gdlg").showModal();
}
$("#g-cancel").onclick = () => $("#gdlg").close();
$("#g-save").onclick = async () => {
  const w = words.find((x) => x.id === gid);
  w.tags = [...new Set([...$$("#g-list input:checked").map((i) => i.value), ...$("#g-new").value.split(/[,、]/).map((x) => x.trim()).filter(Boolean)])];
  $("#gdlg").close(); renderBook(); renderStudy();
  const { error } = await sb.from("words").update({ tags: w.tags }).eq("id", w.id);
  if (error) msg("保存できませんでした。", 5000);
};

// ---- 単語の追加 ----
// 英語だけの行 → Weblioで調べる。 訳つきの行(improve 改善する)や、英語の次の行に書いた日本語の行 → そのまま登録。
const JA = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;
const POSW = "動詞句|句|代名詞|名詞|助動詞|動詞|形容詞|副詞|前置詞|接続詞|間投詞";
const normPos = (p) => (p === "動詞句" ? "動詞" : p);
function senseOf(ja) {
  const pm = ja.match(new RegExp(`^(${POSW})[\\s:：]+`));
  const pos = pm ? normPos(pm[1]) : "";
  return (pm ? ja.slice(pm[0].length) : ja).split(/[、,，;；]\s*/).map((x) => x.trim()).filter(Boolean).map((x) => ({ pos: pos || guessPos(x.replace(/[（(][^）)]*[）)]\s*$/, "")), ja: x }));
}
function parseInput(text) {
  const map = new Map(), bad = []; let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim(); if (!t) continue;
    const m = t.search(JA);
    if (m < 0) { const w = t.toLowerCase(); cur = map.get(w) || { word: w, senses: [] }; map.set(w, cur); continue; }
    const w = t.slice(0, m).replace(/[\s,，、:：=＝~∼～]+$/, "").toLowerCase();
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
async function addWords(text, overwrite, useGroup = true) {
  const { list, bad } = parseInput(text), grp = useGroup ? $("#a-group").value.trim() : "";
  if (grp && !hasSrs()) return msg("グループを使うには、先にSQL(migration_002.sql)の実行が必要です。", 6000);
  let ok = 0, skip = 0, tagged = 0; const ng = [...bad], skipEx = new Set();
  let netErr = false;
  $("#add").disabled = $("#refresh-old").disabled = true;
  let started = 0, stop = false;
  if (list.length) msg(`登録中… 0 / ${list.length}`);
  const one = async (e) => {
    const n = ++started;
    msg(`登録中… ${n} / ${list.length}`); // 例文なし・訳つきの登録でも、必ず進み具合を出す
    const have = words.find((w) => w.word.toLowerCase() === e.word);
    const tags = grp ? [...new Set([...(have?.tags || []), grp])] : null;
    if (have && !overwrite) { // 登録済み:グループが指定されていれば、グループだけ追加する
      if (!grp) { skip++; return; }
      const { error } = await sb.from("words").update({ tags }).eq("id", have.id);
      error ? ng.push(e.word) : tagged++; return;
    }
    let data = manualOf(e);
    if (data) { // 自分の訳で登録する場合も、例文はWeblioから付ける(すでに例文がある単語の例文は消さない)
      if (have && (have.examples || []).length) delete data.examples;
      else if (cfg.addex) { msg(`登録中… ${n} / ${list.length}`); data.examples = await fetchExamples(e.word); await sleep(800); }
      else if (have) delete data.examples; // 例文を付けない設定:すでにある単語の例文には触らない
    }
    if (!data) {
      msg(`登録中… ${n} / ${list.length}`);
      const r = await sb.functions.invoke("weblio", { body: { word: e.word } });
      if (r.error || r.data?.error) { ng.push(e.word); return; }
      data = r.data.pos ? r.data : { ...r.data, pos: inferPos({ short: r.data.short }) }; await new Promise((done) => setTimeout(done, 800));
      if (!cfg.addex) { if (have) { const { examples, ...rest } = data; data = rest; } else data = { ...data, examples: [] }; } // 例文を付けない設定
    }
    if (tags) data = { ...data, tags };
    const { error } = have ? await sb.from("words").update(data).eq("id", have.id) : await sb.from("words").insert({ word: e.word, ...data });
    error ? ng.push(e.word) : (ok++, !cfg.addex && !have && skipEx.add(e.word));
  };
  const POOL = 2; // 同時に調べるのは2語まで
  try {
    const q = [...list];
    await Promise.all(Array.from({ length: Math.min(POOL, q.length) }, async () => {
      while (q.length && !stop) { const e = q.shift(); try { await one(e); } catch (err) { netErr = true; stop = true; } }
    }));
  } catch { netErr = true; } finally { $("#add").disabled = $("#refresh-old").disabled = false; }
  const parts = [ok && `登録完了(${ok}件)`, tagged && `グループに追加 ${tagged}件`, ng.length && `登録できなかった${ng.length}件は入力欄に残しました`, netErr && "通信エラーで途中までです。もう一度押してください"].filter(Boolean);
  msg(parts.length ? parts.join(" ・ ") : skip ? "新しく登録する単語はありませんでした(登録済み)" : "", 0, true);
  $("#words").value = ng.join("\n");
  const { data } = await fetchAllWords();
  if (data) words = data;
  if (skipEx.size) { words.filter((w) => skipEx.has(w.word.toLowerCase()) && !(w.examples || []).length).forEach((w) => exTried.add(w.id)); saveExTried(); } // 例文なしで登録した単語は、「例文を付ける」の案内に出さない
  assignChapters(); renderStudy(); renderBook();
}
$("#add").onclick = () => addWords($("#words").value, $("#overwrite").checked);
$("#refresh-old").onclick = async () => {
  const targets = words.filter(isOld);
  await addWords(targets.map((w) => w.word).join("\n"), true, false);
  targets.forEach((w) => tried.add(w.id)); saveTried(); renderStudy(); // 直らなかった単語は、追加タブの入力欄に残る
};

// ---- 画像から単語を読み取る(ブラウザ内OCR。無料・画像は端末の外に出ません) ----
const hasJa = (t) => /[\u3040-\u30ff\u3400-\u9fff]/.test(t);
const OCR_NOISE = /^(意味・語法|意味|英単語|例文|お気に入り|品詞|語法|単語|例)$|お気に入り|英単語|No\.?\s*\d/;
// 位置が近い行を縦の列にまとめ、「左端の主要な列」のx座標を返す(左にある小さなノイズは無視する)
const colX = (arr, tol) => {
  if (!arr.length) return 0;
  const cl = []; for (const a of [...arr].sort((p, q) => p.x - q.x)) { const c = cl.find((k) => Math.abs(k.x - a.x) < tol); c ? c.n++ : cl.push({ x: a.x, n: 1 }); }
  const big = Math.max(...cl.map((k) => k.n));
  return (cl.find((k) => k.n >= Math.max(3, big * 0.3)) || cl[0]).x;
};
const OCR_JA = "\u3000-\u9fff";
const mkCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
// 前処理: 小さい画像の拡大、影・明るさのムラの除去、暗い画面の反転、傾き補正
// ブラウザ・Node 共通で動く前処理。mk(w,h) は canvas を作る関数、img は drawImage できるもの
function prep2(img, mk, opt = {}) {
  const iw = img.width, ih = img.height;
  // 1) 作業サイズ: 小さい画像は拡大(文字の高さを確保)、大きすぎる写真は縮小
  let sc = 1; const longSide = Math.max(iw, ih);
  if (longSide > 2400) sc = 2400 / longSide; else if (iw < 1500 && longSide < 1800) sc = Math.min(3, 1600 / iw);
  let W = Math.max(1, Math.round(iw * sc)), H = Math.max(1, Math.round(ih * sc));
  let c = mk(W, H), x = c.getContext("2d"); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, W, H);
  let d = x.getImageData(0, 0, W, H), a = d.data, N = W * H;
  // 2) グレー化
  let g = new Float32Array(N);
  for (let i = 0, p = 0; p < N; i += 4, p++) g[p] = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
  // 3) 暗い画面は反転(背景の中央値で判定)
  const sample = []; for (let p = 0; p < N; p += 7) sample.push(g[p]); sample.sort((p, q) => p - q);
  const med = sample[sample.length >> 1];
  if (med < 120) for (let p = 0; p < N; p++) g[p] = 255 - g[p];
  // 4) 背景(影・明るさのムラ)を推定して割る: 縮小→最大値フィルタ→拡大
  const S = 8, sw = Math.max(2, Math.ceil(W / S)), sh = Math.max(2, Math.ceil(H / S));
  let small = new Float32Array(sw * sh);
  for (let yy = 0; yy < sh; yy++) for (let xx = 0; xx < sw; xx++) {
    let m = 0; for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) { const px = xx * S + dx, py = yy * S + dy; if (px < W && py < H) { const v = g[py * W + px]; if (v > m) m = v; } }
    small[yy * sw + xx] = m;
  }
  const R = 3, dil = new Float32Array(sw * sh);
  for (let yy = 0; yy < sh; yy++) for (let xx = 0; xx < sw; xx++) {
    let m = 0; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const px = xx + dx, py = yy + dy; if (px >= 0 && px < sw && py >= 0 && py < sh) { const v = small[py * sw + px]; if (v > m) m = v; } }
    dil[yy * sw + xx] = m;
  }
  for (let p = 0; p < N; p++) {
    const fx = Math.min(sw - 1.001, (p % W) / S), fy = Math.min(sh - 1.001, ((p / W) | 0) / S), x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0;
    const bg = (dil[y0 * sw + x0] * (1 - tx) + dil[y0 * sw + x0 + 1] * tx) * (1 - ty) + (dil[(y0 + 1) * sw + x0] * (1 - tx) + dil[(y0 + 1) * sw + x0 + 1] * tx) * ty;
    g[p] = Math.min(255, (g[p] / Math.max(40, bg)) * 255);
  }
  // 5) 傾き補正: 暗い点の行方向ヒストグラムの鋭さが最大になる角度を探す
  let ang = 0;
  if (opt.deskew !== false) {
    const step = Math.max(1, Math.round(W / 700)), pts = [];
    for (let yy = 0; yy < H; yy += step) for (let xx = 0; xx < W; xx += step) if (g[yy * W + xx] < 150) pts.push(xx - W / 2, yy - H / 2);
    const score = (deg) => {
      const t = (deg * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t), bins = new Float32Array(Math.ceil(Math.hypot(W, H) / step) + 4), off = bins.length / 2;
      for (let k = 0; k < pts.length; k += 2) { const yv = Math.round((pts[k + 1] * cs - pts[k] * sn) / step + off); if (yv >= 0 && yv < bins.length) bins[yv]++; }
      let s = 0; for (let k = 1; k < bins.length; k++) { const df = bins[k] - bins[k - 1]; s += df * df; } return s;
    };
    if (pts.length > 400) {
      let best = 0, bs = -1; for (let t = -10; t <= 10; t += 1) { const s = score(t); if (s > bs) { bs = s; best = t; } }
      let b2 = best, s2 = bs; for (let t = best - 1; t <= best + 1; t += 0.25) { const s = score(t); if (s > s2) { s2 = s; b2 = t; } }
      ang = Math.abs(b2) < 0.4 ? 0 : b2;
    }
  }
  // 6) 濃さを整える(黒をしっかり黒に)→ 回転して白地に描く
  let lo = 255; { const hist = new Uint32Array(256); for (let p = 0; p < N; p += 3) hist[Math.max(0, Math.min(255, g[p] | 0))]++; let acc = 0, tot = Math.ceil(N / 3); for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > tot * 0.01) { lo = v; break; } } }
  const hi = 235, rng = Math.max(60, hi - lo);
  for (let i = 0, p = 0; p < N; i += 4, p++) { let v = ((g[p] - lo) / rng) * 255; v = v < 0 ? 0 : v > 255 ? 255 : v; a[i] = a[i + 1] = a[i + 2] = v; a[i + 3] = 255; }
  x.putImageData(d, 0, 0);
  if (ang) {
    const t = (ang * Math.PI) / 180, nw = Math.round(Math.abs(W * Math.cos(t)) + Math.abs(H * Math.sin(t))), nh = Math.round(Math.abs(W * Math.sin(t)) + Math.abs(H * Math.cos(t)));
    const r = mk(nw, nh), rx = r.getContext("2d"); rx.fillStyle = "#fff"; rx.fillRect(0, 0, nw, nh); rx.imageSmoothingEnabled = true; rx.translate(nw / 2, nh / 2); rx.rotate(-t); rx.drawImage(c, -W / 2, -H / 2); c = r;
  }
  c.__angle = ang; return c;
}

// 読み取り結果の整形(訳の頭の「〜」の補い、同じ行の並び順、取りこぼした行の読み直し)
// 訳の整形(改良版)
function fixJa2(t) {
  t = t.replace(new RegExp(`([${OCR_JA}\\uff00-\\uffef)）])\\s+(?=[${OCR_JA}\\uff00-\\uffef(（])`, "g"), "$1").replace(/([(（])\s+/g, "$1").replace(/\s+([)）])/g, "$1");
  t = t.replace(/[~∼～〰]/g, "〜").replace(/[…⋯]+|\.{2,}|・{2,}/g, "〜").replace(/(^|[、,・\s])[ーｰ−–—]+(?=[をにのがはでと])/g, "$1〜").replace(/^[ーｰ−–—]+/, "〜");
  t = t.replace(/(^|、|\s)[へヘンんごてと]+(?=を)/g, "$1〜").replace(/(^|、|\s)[ヘンてと]{1,2}(?=[にがの][\u3400-\u9fff])/g, "$1〜");
  t = t.replace(/〜[へヘンんごてと]+(?=を)/g, "〜");
  t = t.replace(/\s*〜\s*/g, "〜").replace(/\s+[A-Za-z0-9|:;.,!_]+$/, "").replace(/^[|｜:;.,!_\s]+/, "").trim();
  // 先頭が助詞(を・に・の…)で始まる訳は、「〜」が読み取れなかったものとして補う
  // (「を」は語頭に来ない。「に・の・が・へ」は後ろに漢字が続くときだけ。「にぎやか」「がっかり」などは触らない)
  const P = /(^|、)(を|の(?=まま|うち|ため|よう|ほか)|[にのがへ](?=[\u3400-\u9fff]))/g;
  t = t.replace(P, "$1〜$2");
  return t.replace(/[、,]+$/, "").trim();
}
function fixWord(w) {
  w = w.replace(/[|｜]/g, "I").replace(/\s+/g, " ").replace(/^[-'’ ]+|[-'’ ]+$/g, "");
  // 先頭だけ大文字になったものは小文字に戻す(全部大文字の略語は残す)
  if (/^[A-Z][a-z' -]+$/.test(w)) w = w[0].toLowerCase() + w.slice(1);
  return w;
}
function rowsFromLines2(lines, W) {
  const L = lines.map((l) => ({ t: l.text.replace(new RegExp(`([${OCR_JA}\\uff00-\\uffef])\\s+(?=[${OCR_JA}\\uff00-\\uffef])`, "g"), "$1").replace(/\s+/g, " ").trim(), x: l.bbox.x0, x1: l.bbox.x1, y0: l.bbox.y0, y1: l.bbox.y1 })).filter((l) => l.t);
  const ens = L.filter((l) => !hasJa(l.t) && /^[A-Za-z][A-Za-z'’ -]+$/.test(l.t) && l.t.split(" ").length <= 4);
  const jas = L.filter((l) => hasJa(l.t) && !OCR_NOISE.test(l.t.replace(/\s/g, "")));
  if (!ens.length) return [];
  const tol = W * 0.08, ex = colX(ens, tol);
  const ws = ens.filter((l) => Math.abs(l.x - ex) < tol).sort((a, b) => a.y0 - b.y0);
  const lh = ws.map((l) => l.y1 - l.y0).sort((a, b) => a - b)[Math.floor(ws.length / 2)] || 30;
  return ws.map((w, i) => {
    const top = w.y0 - lh * 1.3, bot = i + 1 < ws.length ? ws[i + 1].y0 - lh * 1.3 : Infinity;
    // この行の帯の中にある、単語より右の日本語を、左から横につながるものだけ取る(右の例文の列は間隔が空くので外れる)
    const cand = jas.filter((j) => j.y0 >= top && j.y0 < bot && (j.x1 > w.x1 - lh || Math.abs(j.x - w.x) < lh * 2)).sort((a, b) => a.x - b.x);
    const chain = []; let end = -Infinity;
    for (const j of cand) { if (chain.length && j.x - end > lh * 3.2) break; chain.push(j); end = Math.max(end, j.x1); }
    // 上から下へ並べ、高さがほぼ同じものは同じ行として左から右へ並べる(漢字は枠が少し高く出て順番が入れ替わるため)
    const byY = chain.slice().sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1)), grp = [];
    for (const j of byY) { const g = grp[grp.length - 1], cy = (j.y0 + j.y1) / 2; if (g && Math.abs(cy - g.cy) < lh * 0.6) g.items.push(j); else grp.push({ cy, items: [j] }); }
    const ja = fixJa2(grp.map((g) => g.items.sort((a, b) => a.x - b.x).map((j) => j.t).join(" ")).join(" "));
    const exLine = L.filter((l) => l.y0 >= top && l.y0 < bot && !jas.includes(l) && l !== w && l.x > w.x1 + lh * 2).sort((a, b) => a.x - b.x)[0];
    return { word: fixWord(w.t), ja, _m: { wx1: w.x1, y0: w.y0, y1: w.y1, lh, start: chain.length ? Math.min(...chain.map((j) => j.x)) : null, end: chain.length ? end : null, exX: exLine ? exLine.x : null } };
  });
}
// 1回目で取りこぼした訳(空、または左側が欠けたもの)を、その行だけ切り出して読み直す
async function refineRows(rows, worker, canvas, mk, SINGLE_LINE, W) {
  const starts = rows.filter((r) => r._m.start != null).map((r) => ({ x: r._m.start }));
  if (starts.length < 3) return rows;
  const jx = colX(starts, W * 0.08);
  for (const r of rows) {
    const m = r._m, late = m.start != null && m.start > jx + m.lh * 2.5;
    if (r.ja && !late) continue;
    const sx = Math.max(0, Math.round(jx - m.lh * 0.8)), ex = Math.round(m.exX != null ? m.exX - m.lh * 0.6 : (m.end != null ? m.end + m.lh * 0.5 : W));
    const sy = Math.max(0, Math.round(m.y0 - m.lh * 0.6)), sh = Math.round(m.y1 - m.y0 + m.lh * 1.2);
    if (ex - sx < m.lh * 2 || sx < m.wx1 - m.lh) continue;
    const k = Math.max(1, Math.min(2.5, 70 / Math.max(10, m.y1 - m.y0))), pad = 24;
    const cc = mk(Math.round((ex - sx) * k) + pad * 2, Math.round(sh * k) + pad * 2), cx = cc.getContext("2d");
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, cc.width, cc.height); cx.imageSmoothingEnabled = true; cx.drawImage(canvas, sx, sy, ex - sx, sh, pad, pad, (ex - sx) * k, sh * k);
    try {
      const { data } = await worker.recognize(cc.toBuffer ? cc.toBuffer("image/png") : cc);
      const t = fixJa2((data.text || "").replace(/\s+/g, " ").trim());
      if (hasJa(t) && !OCR_NOISE.test(t.replace(/\s/g, "")) && t.length > r.ja.length) r.ja = t;
    } catch {}
  }
  return rows;
}

let tessP = null;
const loadTesseract = () => {
  if (!tessP) tessP = new Promise((ok, ng) => { if (window.Tesseract) return ok(); const sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"; sc.onload = ok; sc.onerror = () => ng(new Error("load")); document.head.append(sc); });
  return tessP;
};
$("#ocr-file").onchange = async (e) => {
  const files = [...e.target.files]; e.target.value = ""; if (!files.length) return;
  let worker;
  try {
    msg("読み取りの準備中…(初回は日本語のデータを読み込むため、少し時間がかかります)");
    await loadTesseract();
    worker = await Tesseract.createWorker("eng+jpn", 1, { logger: (m) => { if (m.status === "recognizing text") msg(`読み取り中… ${Math.round(m.progress * 100)}%`); } });
    const out = [];
    for (let k = 0; k < files.length; k++) {
      const bmp = await createImageBitmap(files[k]), c = prep2(bmp, mkCanvas); try { bmp.close(); } catch {}
      if (files.length > 1) msg(`${k + 1}/${files.length}枚目を読み取り中…`);
      await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT }); // 表や一覧のように、文字がばらばらに並ぶ画像向け
      const { data } = await worker.recognize(c);
      let rows = rowsFromLines2(data.lines, c.width);
      msg("読み取りの仕上げ中…");
      await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SINGLE_LINE });
      rows = await refineRows(rows, worker, c, mkCanvas, null, c.width); // 取りこぼした訳だけ、その行を切り出して読み直す
      out.push(...rows.map(({ word, ja }) => ({ word, ja })));
    }
    const cur = $("#words").value.trim();
    $("#words").value = (cur ? cur + "\n" : "") + out.map((r) => (r.ja ? `${r.word} ${r.ja}` : r.word)).join("\n");
    msg(out.length ? `${out.length}語を読み取りました。内容を確認・修正して「追加する」を押してください。` : "単語を読み取れませんでした。文字がはっきり写った画像で、もう一度試してください。", 10000);
  } catch (err) { console.error(err); msg("読み取りに失敗しました。通信を確認して、もう一度試してください。", 8000); }
  finally { try { await worker?.terminate(); } catch {} }
};

// ---- 開き直したときに前の続きへ戻す / 戻ってきたときの更新 ----
const SES = "session";
const clearSession = () => { try { localStorage.removeItem(SES); } catch {} };
function saveSession() { // 学習の途中経過を保存(解いた結果そのものは、1問ごとにサーバーへ保存済み)
  try {
    if (quiz && !$("#v-quiz").hidden) localStorage.setItem(SES, JSON.stringify({ k: "quiz", t: Date.now(), total: quiz.total, i: quiz.i + (quiz.done ? 1 : 0), score: quiz.score, items: quiz.items.map((x) => [x.w.id, x.dir]), wrong: quiz.wrong.map((x) => x.w.id) }));
    else if (fc && !$("#v-card").hidden) localStorage.setItem(SES, JSON.stringify({ k: "card", t: Date.now(), mode: fc.mode, total: fc.total, i: fc.i, items: fc.items.map((x) => [x.w.id, x.front]), known: fc.known.map((x) => x.w.id), unknown: fc.unknown.map((x) => x.w.id) }));
  } catch {}
}
function restoreSession() {
  try {
    const d = JSON.parse(localStorage.getItem(SES) || "null"); if (!d) return false;
    const byId = new Map(words.map((w) => [w.id, w])), key = d.k === "quiz" ? "dir" : "front";
    const items = d.items.filter(([id]) => byId.has(id)).map(([id, k]) => ({ w: byId.get(id), [key]: k }));
    if (Date.now() - d.t > 12 * 36e5 || items.length !== d.items.length || d.i > items.length) { clearSession(); return false; }
    const pick = (ids) => ids.map((id) => items.find((x) => x.w.id === id)).filter(Boolean);
    if (d.k === "quiz") { quiz = { items, total: d.total, i: d.i, score: d.score, wrong: pick(d.wrong), done: false, fb: false }; show("quiz"); renderQ(); }
    else { fc = { items, mode: d.mode, total: d.total, i: d.i, known: pick(d.known), unknown: pick(d.unknown), flipped: false, busy: false }; show("card"); renderCard(); }
    msg("前回の続きから再開しました", 4000); return true;
  } catch { return false; }
}
const saveScroll = () => { if (TABS.includes(curView)) { try { localStorage.setItem("scroll", JSON.stringify({ v: curView, y: Math.round(window.scrollY) })); } catch {} } };
function restoreView() {
  let v = "study", y = 0;
  try { v = localStorage.getItem("tab") || "study"; const sc = JSON.parse(localStorage.getItem("scroll") || "null"); if (sc && sc.v === v) y = sc.y; } catch {}
  if (!TABS.includes(v)) v = "study";
  show(v); requestAnimationFrame(() => window.scrollTo(0, y));
}
let scrollT = 0;
window.addEventListener("scroll", () => { clearTimeout(scrollT); scrollT = setTimeout(saveScroll, 400); }, { passive: true });
window.addEventListener("pagehide", () => { saveScroll(); saveSession(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { saveScroll(); saveSession(); if (quiz?.tick) quiz.pauseAt = Date.now(); return; } // 制限時間は、アプリを離れている間は止める
  if (quiz?.pauseAt) { quiz.t0 += Date.now() - quiz.pauseAt; quiz.pauseAt = 0; }
  // 戻ってきたとき:5分以上たっていれば、画面は動かさずに単語だけ最新にする(別の端末での変更を反映)
  if (loadedFor && TABS.includes(curView) && Date.now() - lastFetch > 5 * 60e3) loadWords();
});

// ---- 単語帳:選択して一括削除 ----
function updateSelBar() { $("#sel-n").textContent = `${sel.size}件選択中`; $("#sel-del").disabled = !sel.size; }
function startSel() { selMode = true; sel.clear(); document.body.classList.add("selecting"); $("#selbar").hidden = false; $("#b-sel").hidden = true; renderBook(); updateSelBar(); }
function endSel() { selMode = false; sel.clear(); document.body.classList.remove("selecting"); $("#selbar").hidden = true; $("#b-sel").hidden = false; renderBook(); }
function toggleSelLi(li, target) {
  const id = li.dataset.id, want = target.classList.contains("selcb") ? target.checked : !sel.has(id);
  want ? sel.add(id) : sel.delete(id);
  li.classList.toggle("sel", want); const box = li.querySelector(".selcb"); if (box) box.checked = want;
  updateSelBar();
}
function selChapter(n) { const ids = lastShown.filter((w) => w._ch === n).map((w) => w.id), all = ids.every((id) => sel.has(id)); ids.forEach((id) => (all ? sel.delete(id) : sel.add(id))); renderBook(); updateSelBar(); }
async function deleteSelected() {
  const ids = [...sel]; if (!ids.length) return;
  if (!confirm(`${ids.length}語を削除します。元に戻せません。よろしいですか?`)) return;
  $("#sel-del").disabled = true;
  const done = new Set(); let failed = false;
  for (let i = 0; i < ids.length; i += 50) { // 一度に送る数を区切る(件数が多くても失敗しないように)
    const part = ids.slice(i, i + 50), { error } = await sb.from("words").delete().in("id", part);
    if (error) { failed = true; break; } part.forEach((x) => done.add(x));
  }
  words = words.filter((w) => !done.has(w.id)); assignChapters(); done.forEach((x) => sel.delete(x));
  msg(failed ? `${done.size}語を削除しましたが、残りは削除できませんでした。もう一度試してください。` : `${done.size}語を削除しました`, 5000);
  if (!failed) endSel(); else { renderBook(); updateSelBar(); }
  renderStudy();
}
$("#b-sel").onclick = startSel; $("#sel-done").onclick = endSel; $("#sel-del").onclick = deleteSelected;
$("#sel-all").onclick = () => { lastVisible.forEach((w) => sel.add(w.id)); renderBook(); updateSelBar(); };
$("#sel-none").onclick = () => { sel.clear(); renderBook(); updateSelBar(); };
// 絞り込み中(検索・グループ・章の選択)の単語のうち、お気に入りだけ/それ以外だけを選ぶ。今の選択は置き換える。閉じている章の単語も含む。
function selWhere(pred, label) {
  if (!hasSrs()) return msg("お気に入りを使うには、先にSQL(migration_002.sql)の実行が必要です。", 6000);
  const ids = lastShown.filter(pred).map((w) => w.id);
  sel.clear(); ids.forEach((id) => sel.add(id)); renderBook(); updateSelBar();
  msg(`${label} ${ids.length}語を選択しました`, 4000);
}
$("#sel-fav").onclick = () => selWhere((w) => !!w.fav, "お気に入り");
$("#sel-nofav").onclick = () => selWhere((w) => !w.fav, "お気に入り以外");

// ---- 例文だけをWeblioから取得する(意味・品詞は変えない) ----
async function fetchExamples(word) {
  try {
    const r = await sb.functions.invoke("weblio", { body: { word } });
    return !r.error && !r.data?.error && Array.isArray(r.data?.examples) ? r.data.examples : [];
  } catch { return []; }
}
$("#fill-ex").onclick = async () => {
  const targets = words.filter(isNoEx); if (!targets.length) return;
  $("#fill-ex").disabled = true; let ok = 0;
  try {
    for (const [i, w] of targets.entries()) {
      msg(`例文を取得中… ${i + 1} / ${targets.length}`);
      const ex = await fetchExamples(w.word);
      if (ex.length) { const { error } = await sb.from("words").update({ examples: ex }).eq("id", w.id); if (!error) { w.examples = ex; ok++; } }
      exTried.add(w.id); saveExTried(); // 見つからなかった単語も「試した」として、案内の数から外す
      await sleep(800);
    }
  } finally { $("#fill-ex").disabled = false; }
  msg(`例文を付けました(${ok}語)。見つからなかった単語は、そのままです。`, 6000); renderStudy(); renderBook();
};

// ---- 選択した単語と意味をコピー(1行1語「単語 意味」。追加タブの入力欄にそのまま貼れる形) ----
async function copySelected() {
  if (!sel.size) return msg("コピーする単語を選んでください。", 3000);
  const order = new Map(lastShown.map((w, i) => [w.id, i])); // 単語帳に出ている順
  const list = words.filter((w) => sel.has(w.id)).sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
  const text = list.map((w) => `${w.word} ${sh(w)}`.trim()).join("\n");
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {}
  if (!ok) { try { const ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0"; document.body.append(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, text.length); ok = document.execCommand("copy"); ta.remove(); } catch {} }
  if (ok) return msg(`${list.length}語をコピーしました`, 4000);
  $("#copy-text").value = text; $("#copydlg").showModal(); // 自動でコピーできないときは、長押しでコピーできるように表示する
}
$("#sel-copy").onclick = copySelected; $("#copy-close").onclick = () => $("#copydlg").close();

// ---- 4択の制限時間(1問ごと。時間切れは不正解として記録し、答えを表示する) ----
function stopTimer() { if (quiz?.tick) { clearInterval(quiz.tick); quiz.tick = 0; } }
function startTimer() {
  const sec = +cfg.limit; if (!sec || quiz.done) return;
  quiz.t0 = Date.now(); quiz.pauseAt = 0;
  const bar = $("#tbari"), txt = $("#tleft");
  quiz.tick = setInterval(() => {
    if (quiz.pauseAt) return;
    const left = sec * 1000 - (Date.now() - quiz.t0);
    if (left <= 0) { stopTimer(); return choose(null, true); }
    bar.style.width = `${(left / (sec * 1000)) * 100}%`; txt.textContent = `残り ${Math.ceil(left / 1000)} 秒`; bar.classList.toggle("warn", left < 3000);
  }, 100);
}
$("#a-ex").onchange = (e) => { cfg.addex = e.target.checked; saveCfg(); };
