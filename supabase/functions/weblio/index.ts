// Weblioの単語ページから意味・品詞・例文を取り出す(ログイン済みユーザーのみ呼べる)
import { DOMParser } from "https://deno.land/x/deno_dom@v0.1.45/deno-dom-wasm.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (s?: string | null) => (s ?? "").replace(/例文帳に追加/g, "").replace(/\s+/g, " ").trim();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const { word } = await req.json().catch(() => ({}));
  if (typeof word !== "string" || !/^[A-Za-z][A-Za-z' -]{0,40}$/.test(word)) return json({ error: "invalid word" }, 400);

  const res = await fetch(`https://ejje.weblio.jp/content/${encodeURIComponent(word.toLowerCase())}`, {
    headers: { "User-Agent": "personal-vocab-quiz/1.0" },
  });
  if (!res.ok) return json({ error: `weblio ${res.status}` }, 502);
  const doc = new DOMParser().parseFromString(await res.text(), "text/html")!;

  // ※ Weblioの画面構造に依存。取れない場合はここのセレクタを調整する
  const box = clean(doc.querySelector(".content-explanation")?.textContent);
  const desc = clean(doc.querySelector('meta[name="description"]')?.getAttribute("content"));
  const meaning = box || desc;
  if (!meaning) return json({ error: "not found" }, 404);

  const pos = (meaning.match(/(形容詞|副詞|前置詞|接続詞|助動詞|代名詞|名詞|動詞)/) ?? [])[1] ?? "";
  const examples = [...doc.querySelectorAll(".qotC")].slice(0, 3)
    .map((e) => ({ en: clean(e.querySelector(".qotCE")?.textContent), ja: clean(e.querySelector(".qotCJ")?.textContent) }))
    .filter((x) => x.en);
  return json({ pos, meaning, short: meaning.split(/[。;；]/)[0].slice(0, 30), examples });
});
