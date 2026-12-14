import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const msg = (t) => ($("#msg").textContent = t);
const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);
if (!SUPABASE_URL) msg("web/config.js に Supabase の URL と anon key を設定してください。");
const sb = createClient(SUPABASE_URL || "http://localhost", SUPABASE_ANON_KEY || "x");
let words = [], quiz = null;

// ---- ログイン ----
const cred = () => ({ email: $("#email").value.trim(), password: $("#pass").value });
$("#login").onclick = async () => { const { error } = await sb.auth.signInWithPassword(cred()); if (error) msg(error.message); };
$("#signup").onclick = async () => { const { error } = await sb.auth.signUp(cred()); msg(error ? error.message : "登録しました。確認メールが届く設定の場合はメール内のリンクを開いてください。"); };
$("#logout").onclick = () => sb.auth.signOut();
sb.auth.onAuthStateChange((_e, s) => {
  $("#auth").hidden = !!s; $("#app").hidden = !s;
  if (s) { $("#who").textContent = s.user.email; refresh(); }
});

// ---- 単語帳 ----
async function refresh() {
  const { data, error } = await sb.from("words").select("*").order("created_at", { ascending: false });
  if (error) return msg(error.message);
  words = data;
  $("#count").textContent = words.length;
  $("#list").innerHTML = words.map((w) => `<li><b>${esc(w.word)}</b> <small>${esc(w.pos)} ・ 正解${w.correct}/誤答${w.wrong}</small>
    <div>${esc(w.short)}</div>
    <details><summary class="sub">詳細・例文</summary><p>${esc(w.meaning)}</p>
    ${(w.examples || []).map((x) => `<p>${esc(x.en)}<br><small>${esc(x.ja)}</small></p>`).join("")}</details>
    <button class="g" data-del="${w.id}">削除</button></li>`).join("");
}
$("#list").onclick = async (e) => {
  const id = e.target.dataset.del; if (!id || !confirm("削除しますか?")) return;
  await sb.from("words").delete().eq("id", id); refresh();
};

async function addWords(list) {
  const have = new Set(words.map((w) => w.word.toLowerCase()));
  const uniq = [...new Set(list.map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const fresh = uniq.filter((x) => !have.has(x)); // 重複チェック:登録済みはスキップ
  let ok = 0; const ng = [];
  for (const [i, w] of fresh.entries()) {
    msg(`Weblioで検索中… ${i + 1}/${fresh.length} ${w}`);
    const { data, error } = await sb.functions.invoke("weblio", { body: { word: w } });
    if (error || data?.error) { ng.push(w); continue; }
    const { error: e2 } = await sb.from("words").insert({ word: w, ...data });
    e2 ? ng.push(w) : ok++;
    await new Promise((r) => setTimeout(r, 800)); // Weblioに負荷をかけない
  }
  msg(`追加 ${ok}件 / 重複スキップ ${uniq.length - fresh.length}件` + (ng.length ? ` / 失敗: ${ng.join(", ")}` : ""));
  $("#words").value = ""; refresh();
}
$("#add").onclick = () => addWords($("#words").value.split(/\r?\n/));

// ---- 4択クイズ ----
const startQuiz = (dir) => {
  if (words.length < 4) return msg("4語以上登録すると4択クイズができます。");
  // 苦手な単語(正解−誤答が小さい)を優先して10問
  const qs = shuffle([...words].sort((a, b) => (a.correct - a.wrong) - (b.correct - b.wrong) || Math.random() - 0.5).slice(0, 10));
  quiz = { dir, qs, i: 0, score: 0 }; showQ();
};
$("#qen").onclick = () => startQuiz("en");
$("#qja").onclick = () => startQuiz("ja");

function showQ() {
  const q = quiz.qs[quiz.i], en = quiz.dir === "en";
  if (!q) { $("#quiz").innerHTML = `<p class="q">${quiz.score} / ${quiz.qs.length} 問正解</p>`; return refresh(); }
  const opts = shuffle([q, ...shuffle(words.filter((w) => w.id !== q.id && w.short !== q.short)).slice(0, 3)]);
  $("#quiz").innerHTML = `<p class="sub">${quiz.i + 1} / ${quiz.qs.length}</p><p class="q">${esc(en ? q.word : q.short)}</p>` +
    opts.map((o) => `<button data-a="${o.id}">${esc(en ? o.short : o.word)}</button>`).join("");
}
$("#quiz").onclick = async (e) => {
  const id = e.target.dataset.a, q = quiz?.qs[quiz.i]; if (!id || !q || e.target.disabled) return;
  const ok = id === q.id; if (ok) quiz.score++;
  document.querySelectorAll("#quiz [data-a]").forEach((b) => { b.disabled = true; b.classList.add(b.dataset.a === q.id ? "ok" : b === e.target ? "ng" : "x"); });
  await sb.from("words").update({ correct: q.correct + (ok ? 1 : 0), wrong: q.wrong + (ok ? 0 : 1) }).eq("id", q.id);
  setTimeout(() => { quiz.i++; showQ(); }, ok ? 700 : 1600);
};
