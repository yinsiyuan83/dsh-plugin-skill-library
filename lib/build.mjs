#!/usr/bin/env node
/**
 * 技能库生成器 —— 扫描所有已安装的 skill，合并中文目录，产出单文件 HTML。
 * 用法：node build.mjs [--workspace D:\\skill]
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const HOME = os.homedir();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const argW = process.argv.indexOf("--workspace");
const WORKSPACE =
  process.env.SKILL_LIBRARY_WORKSPACE ||
  (argW > -1 ? process.argv[argW + 1] : path.dirname(HERE));

/** 要扫描的工作区：主工作区在前，其次是 extraWorkspaces / 已登记的工作区。 */
const WORKSPACES = (() => {
  const out = [];
  const add = (value) => {
    if (typeof value !== "string" || value.trim() === "") return;
    const resolved = path.resolve(value);
    if (!out.includes(resolved)) out.push(resolved);
  };
  add(WORKSPACE);
  try {
    const raw = process.env.SKILL_LIBRARY_WORKSPACES;
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) for (const value of parsed) add(value);
  } catch {
    /* 名单格式不对就只扫主工作区 */
  }
  return out;
})();

const OUT = process.env.SKILL_LIBRARY_OUT || HERE;
const API = process.env.SKILL_LIBRARY_API || "";
const CATALOG = JSON.parse(
  fs.readFileSync(process.env.SKILL_LIBRARY_CATALOG || path.join(OUT, "catalog.zh.json"), "utf8"),
);

const CATEGORIES = [
  { id: "think", zh: "先想清楚" },
  { id: "design", zh: "设计与视觉" },
  { id: "office", zh: "文档办公" },
  { id: "write", zh: "写作与表达" },
  { id: "learn", zh: "学习资料" },
  { id: "find", zh: "找技能" },
  { id: "env", zh: "排查与修复" },
  { id: "other", zh: "其他" },
];

const HEURISTICS = [
  [/(^|[-_])(pdf|docx|doc|pptx|ppt|xlsx|xls|csv|office|slides?)([-_]|$)/i, "office"],
  [/design|ui|ux|css|frontend|visual|theme/i, "design"],
  [/grill|interview|spec|plan|domain|model|adr/i, "think"],
  [/writ|human|copy|edit|translat/i, "write"],
  [/learn|course|study|notes|tutor|teach/i, "learn"],
  [/skill|plugin|install|market/i, "find"],
  [/sandbox|acl|diagnos|debug|fix|repair/i, "env"],
];

function unquoteYaml(value) {
  const s = String(value).trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

function parseBoolean(value) {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1") return true;
  if (value === 0 || value === "0") return false;
  if (typeof value === "string") {
    switch (value.trim().toLowerCase()) {
      case "true":
      case "yes":
      case "on":
        return true;
      case "false":
      case "no":
      case "off":
        return false;
    }
  }
  return undefined;
}

/** 解析 frontmatter 的 YAML 子集：引号、多行块（> | 及 chomping）和 DSH 的布尔写法。 */
function readFrontmatter(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const lines = source.split(/\r?\n/);
  if (lines[0] !== "---") return {};
  let close = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i] === "---") {
      close = i;
      break;
    }
  }
  if (close < 0) return {};
  const out = {};
  const body = lines.slice(1, close);
  let i = 0;
  while (i < body.length) {
    const line = body[i];
    const match = line.match(/^([A-Za-z0-9_-]+):(?:[ \t]*(.*))?$/);
    if (!match) {
      i += 1;
      continue;
    }
    const key = match[1];
    const inline = match[2] === undefined ? "" : match[2];
    i += 1;
    const block = [];
    let j = i;
    while (j < body.length) {
      const candidate = body[j];
      if (candidate.trim() === "") {
        if (block.length > 0) block.push("");
        j += 1;
        continue;
      }
      if (/^[ \t]/.test(candidate)) {
        block.push(candidate);
        j += 1;
        continue;
      }
      break;
    }
    while (block.length > 0 && block[block.length - 1] === "") block.pop();
    i = j;
    const trimmed = inline.trim();
    const indicator = trimmed.match(/^([>|])([+-]?)$/);
    if (indicator) {
      let indent = -1;
      for (const item of block) {
        if (item.trim() === "") continue;
        const size = (item.match(/^[ \t]*/) || [""])[0].length;
        if (indent === -1 || size < indent) indent = size;
      }
      const content = block.map((item) => (item.trim() === "" ? "" : item.slice(Math.max(0, indent < 0 ? 0 : indent))));
      let value;
      if (indicator[1] === "|") {
        value = content.join("\n");
      } else {
        value = "";
        let prevText = false;
        for (const item of content) {
          if (item.trim() === "") {
            value += "\n";
            prevText = false;
          } else if (prevText) {
            value += " " + item.trim();
          } else {
            value += item.trim();
            prevText = true;
          }
        }
      }
      if (indicator[2] === "-") value = value.replace(/\n+$/, "");
      else if (indicator[2] !== "+") value = value.replace(/\n*$/, "\n");
      out[key] = value;
      continue;
    }
    if (trimmed !== "") {
      const continuation = block.map((item) => item.trim()).filter((item) => item !== "");
      const value = continuation.length > 0 && !/^["']/.test(trimmed) ? [trimmed, ...continuation].join(" ") : trimmed;
      out[key] = unquoteYaml(value);
      continue;
    }
    if (block.length > 0) {
      out[key] = block
        .map((item) => item.trim())
        .filter((item) => item !== "")
        .join(" ");
    }
  }
  return out;
}

function listSkills(root) {
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return []; }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const found = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const file = path.join(root, entry.name, "SKILL.md");
      try {
        if (fs.statSync(file).isFile()) found.push({ id: entry.name, file, kind: "dir" });
      } catch {
        /* 目录里没有 SKILL.md */
      }
    } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
      const id = entry.name.replace(/\.md$/i, "");
      if (id !== "") found.push({ id, file: path.join(root, entry.name), kind: "file" });
    }
  }
  return found;
}

function openAsar(asarPath) {
  const fd = fs.openSync(asarPath, "r");
  const head = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 16, 0);
  const headerSize = head.readUInt32LE(4);
  const jsonLength = head.readUInt32LE(12);
  const header = Buffer.alloc(jsonLength);
  fs.readSync(fd, header, 0, jsonLength, 16);
  return { fd, tree: JSON.parse(header.toString("utf8")), dataOffset: 8 + headerSize };
}

function asarNode(handle, parts) {
  let node = handle.tree;
  for (const part of parts) {
    if (!node || !node.files) return undefined;
    node = node.files[part];
  }
  return node;
}

function asarText(handle, parts) {
  const node = asarNode(handle, parts);
  if (!node || node.files) return "";
  const size = Number(node.size);
  const buffer = Buffer.alloc(size);
  fs.readSync(handle.fd, buffer, 0, size, handle.dataOffset + Number(node.offset));
  return buffer.toString("utf8");
}

function asarRootOf(value) {
  if (typeof value !== "string" || value === "") return undefined;
  const parts = path.resolve(value).split(path.sep);
  const at = parts.findIndex((part) => /\.asar$/i.test(part));
  if (at < 0) return undefined;
  return parts.slice(0, at + 1).join(path.sep) || path.sep;
}

function appRootCandidates() {
  const out = [];
  const add = (value) => {
    if (typeof value !== "string" || value === "") return;
    const resolved = path.resolve(value);
    if (!out.includes(resolved)) out.push(resolved);
  };
  add(process.env.DSH_APP_ROOT);
  add(asarRootOf(process.env.DSH_INSTALL_DIR));
  add(asarRootOf(process.env.DSH_NODE_EXECUTABLE));
  add(asarRootOf(process.execPath));
  if (typeof process.resourcesPath === "string" && process.resourcesPath !== "") {
    add(path.join(process.resourcesPath, "app.asar"));
    add(path.join(process.resourcesPath, "app"));
  }
  for (const exe of [process.env.DSH_NODE_EXECUTABLE, process.execPath]) {
    if (typeof exe !== "string" || exe === "") continue;
    const dir = path.dirname(exe);
    add(path.join(dir, "resources", "app.asar"));
    add(path.join(dir, "resources", "app"));
    add(path.join(dir, "..", "Resources", "app.asar"));
    add(path.join(dir, "..", "Resources", "app"));
  }
  return out;
}

/** 内置技能：DSH_BUNDLED_SKILL_DIR 最准；否则从运行中的应用资源路径发现 app.asar。 */
function scanBundled(push) {
  const bundled = process.env.DSH_BUNDLED_SKILL_DIR;
  if (typeof bundled === "string" && bundled !== "") {
    for (const item of listSkills(bundled)) {
      push(item.id, item.file, "builtin", "内置", undefined, item.kind);
    }
  }
  const base = ["dsh", "node_modules", "@deepseek-ai"];
  for (const appRoot of appRootCandidates()) {
    const pkgDir = path.join(appRoot, ...base);
    let pkgs;
    try {
      pkgs = fs.readdirSync(pkgDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    } catch {
      pkgs = undefined;
    }
    if (pkgs !== undefined) {
      for (const name of pkgs) {
        for (const sub of ["assets", "skills"]) {
          for (const item of listSkills(path.join(pkgDir, name, sub))) {
            push(item.id, item.file, "builtin", "内置 · " + name + "/" + sub, undefined, item.kind);
          }
        }
      }
      continue;
    }
    let handle;
    try {
      handle = openAsar(appRoot);
    } catch {
      continue;
    }
    try {
      const pkgNode = asarNode(handle, base);
      if (!pkgNode || !pkgNode.files) continue;
      for (const name of Object.keys(pkgNode.files)) {
        for (const sub of ["assets", "skills"]) {
          const dir = asarNode(handle, [...base, name, sub]);
          if (!dir || !dir.files) continue;
          for (const entryName of Object.keys(dir.files)) {
            const node = dir.files[entryName];
            if (node && node.files) {
              if (!node.files["SKILL.md"]) continue;
              push(entryName, "", "builtin", "内置 · " + name + "/" + sub, asarText(handle, [...base, name, sub, entryName, "SKILL.md"]), "dir");
            } else if (/\.md$/i.test(entryName)) {
              push(entryName.replace(/\.md$/i, ""), "", "builtin", "内置 · " + name + "/" + sub, asarText(handle, [...base, name, sub, entryName]), "file");
            }
          }
        }
      }
    } finally {
      fs.closeSync(handle.fd);
    }
  }
}

function collect() {
  const skills = [];
  const seen = new Set();
  const push = (id, file, scope, label, preset, kind) => {
    let text = preset;
    if (text === undefined) {
      try { text = fs.readFileSync(file, "utf8"); } catch { return; }
    }
    const fm = readFrontmatter(text);
    const finalId = typeof fm.name === "string" && fm.name.trim() !== "" ? fm.name.trim() : id;
    if (seen.has(finalId)) return;
    seen.add(finalId);
    const description = typeof fm.description === "string" ? fm.description : "";
    skills.push({
      id: finalId,
      dir: id,
      file,
      kind: kind === "file" ? "file" : "dir",
      display: label ? label + "/" + id : file,
      scope,
      description,
      manualOnly: parseBoolean(fm["disable-model-invocation"]) === true,
      userInvocable: parseBoolean(fm["user-invocable"]) !== false,
    });
  };

  for (const ws of WORKSPACES) {
    for (const item of listSkills(path.join(ws, ".dsh", "skills"))) {
      push(item.id, item.file, "workspace", undefined, undefined, item.kind);
    }
  }
  for (const item of listSkills(path.join(HOME, ".dsh", "skills"))) {
    push(item.id, item.file, "global", undefined, undefined, item.kind);
  }

  scanBundled(push);
  return skills;
}

function categoryOf(skill) {
  const hit = CATALOG[skill.id];
  if (hit && hit.cat) return hit.cat;
  for (const [re, cat] of HEURISTICS) if (re.test(skill.id)) return cat;
  return "other";
}

const SCOPE_LABEL = { global: "全局", workspace: "工作区", builtin: "内置" };

function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const skills = collect().map((skill) => {
  const zh = CATALOG[skill.id] || {};
  return {
    ...skill,
    zhName: zh.name || skill.id,
    zhDesc: zh.desc || skill.description,
    pending: !zh.name,
    cat: categoryOf(skill),
  };
});

const byCat = new Map(CATEGORIES.map((c) => [c.id, []]));
for (const skill of skills) (byCat.get(skill.cat) || byCat.get("other")).push(skill);
for (const list of byCat.values()) list.sort((a, b) => a.zhName.localeCompare(b.zhName, "zh"));

const stamp = new Date().toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" });
const total = skills.length;

/** 「其他」攒到这个数，就该考虑给它拆一个正式分类了。 */
const SPLIT_THRESHOLD = 3;
const otherCount = (byCat.get("other") || []).length;

const usedCats = CATEGORIES.filter((c) => byCat.get(c.id).length);

const INK = {
  think: ["#9E3B2A", "#C4694F"],
  design: ["#2F6068", "#5E9AA0"],
  office: ["#8A6430", "#C0955C"],
  write: ["#7E4F63", "#B3798F"],
  learn: ["#55467A", "#8B7BB8"],
  find: ["#466B4C", "#7FA985"],
  env: ["#3C4E7A", "#7E93C9"],
  other: ["#6B6B63", "#9A9A93"],
};

const inkLight = usedCats.map((c) => '[data-cat="' + c.id + '"] { --c: ' + INK[c.id][0] + "; }").join("\n");
const inkDark = usedCats.map((c) => '[data-cat="' + c.id + '"] { --c: ' + INK[c.id][1] + "; }").join("\n");

const sections = usedCats.map((cat) => {
  const n = byCat.get(cat.id).length;
  const items = byCat.get(cat.id).map((s) => {
    const tags = [];
    if (s.manualOnly) tags.push('<span class="tag">仅手动</span>');
    if (s.userInvocable === false) tags.push('<span class="tag">仅模型</span>');
    if (tags.length === 0 && s.pending) tags.push('<span class="tag muted">待补译</span>');
    const tag = tags.join("");
    const hay = esc((s.zhName + " " + s.id + " " + s.zhDesc + " " + s.description).toLowerCase());
    return [
      '        <li class="item" data-id="' + esc(s.id) + '" data-scope="' + esc(s.scope) + '" data-search="' + hay + '">',
      '          <div class="head"><h3>' + esc(s.zhName) + "</h3>" + tag + (s.scope === "builtin" || API === "" ? "" : '<button type="button" class="del" title="删除这个技能（进回收站）" aria-label="删除">×</button>') + "</div>",
      '          <button type="button" class="id" data-id="' + esc(s.id) + '" title="复制 /' + esc(s.id) + '">/' + esc(s.id) + "</button>",
      '          <p class="desc">' + esc(s.zhDesc) + "</p>",
      "        </li>",
    ].join("\n");
  }).join("\n");
  const hint =
    cat.id === "other" && n >= SPLIT_THRESHOLD
      ? '      <p class="hint">这一类攒到 ' + n + ' 个了，是不是该拆个正式分类？</p>'
      : "";
  return [
    '    <section class="group" data-cat="' + cat.id + '">',
    '      <h2><span class="bar"></span>' + cat.zh + '<em>' + n + "</em></h2>",
    hint,
    '      <ol class="items">',
    items,
    "      </ol>",
    "    </section>",
  ].join("\n");
}).join("\n");

const filters = usedCats
  .map((c) =>
    '      <button type="button" class="pill" data-cat="' + c.id + '" aria-pressed="false">' + c.zh + "<em>" + byCat.get(c.id).length + "</em></button>",
  )
  .join("\n");

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>技能库</title>
<style>
  :root {
    --bg: #0E0F0F;
    --ink: #F4F2ED;
    --ink-2: rgba(244, 242, 237, 0.66);
    --ink-3: rgba(244, 242, 237, 0.42);
    --rule: rgba(244, 242, 237, 0.10);
    --surface: rgba(244, 242, 237, 0.055);
    --hover: rgba(244, 242, 237, 0.10);
    --sans: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    --mono: ui-monospace, "Cascadia Code", Consolas, monospace;
  }
  @media (prefers-color-scheme: light) {
    :root {
      --bg: #F7F6F2;
      --ink: #17181A;
      --ink-2: #52534F;
      --ink-3: #8A8A83;
      --rule: rgba(23, 24, 26, 0.10);
      --surface: rgba(23, 24, 26, 0.05);
      --hover: rgba(23, 24, 26, 0.07);
    }
  }
${inkLight}
  @media (prefers-color-scheme: dark) {
${inkDark}
  }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    margin: 0 auto;
    max-width: 840px;
    padding: 40px 28px 80px;
    background: var(--bg);
    color: var(--ink);
    font: 14px/1.6 var(--sans);
    -webkit-font-smoothing: antialiased;
  }
  .mast { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding-bottom: 22px; border-bottom: 1px solid var(--rule); }
  h1 { margin: 0; font-size: 42px; font-weight: 300; line-height: 1; letter-spacing: 0.06em; }
  .meta { display: flex; gap: 14px; margin: 0 0 4px; font-size: 12px; color: var(--ink-3); letter-spacing: 0.04em; white-space: nowrap; }
  .tools { display: flex; flex-direction: column; gap: 14px; margin-top: 22px; }
  .search {
    width: 100%; height: 44px; padding: 0 16px; border-radius: 12px;
    border: 1px solid var(--rule); background: var(--surface); color: var(--ink);
    font: inherit; font-size: 14px; outline: none;
    transition: border-color 0.15s, background 0.15s;
  }
  .search::placeholder { color: var(--ink-3); }
  .search:focus { border-color: var(--ink-3); background: transparent; }
  .search-row { display: flex; gap: 8px; align-items: center; }
  .search-row .search { flex: 1 1 auto; min-width: 0; }
  .mode {
    flex: 0 0 auto; height: 44px; padding: 0 14px; border-radius: 12px;
    border: 1px solid var(--rule); background: transparent; color: var(--ink-2);
    font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap;
    transition: color 0.12s, border-color 0.12s, background 0.12s;
  }
  .mode:hover { color: var(--ink); border-color: var(--ink-3); }
  .mode[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--bg); }
  .filters { display: flex; flex-wrap: wrap; gap: 8px; }
  .pickbar {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 20;
    display: flex; align-items: center; gap: 10px;
    padding: 12px 28px; border-top: 1px solid var(--rule); background: var(--bg);
  }
  .pickbar[hidden] { display: none; }
  .pick-count { flex: 1 1 auto; min-width: 0; font-size: 13px; color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pick-count b { font-variant-numeric: tabular-nums; color: var(--ink); }
  .pick-go {
    flex: 0 0 auto; white-space: nowrap;
    height: 36px; padding: 0 18px; border-radius: 10px; border: 1px solid var(--ink);
    background: var(--ink); color: var(--bg); font: inherit; font-size: 13px; cursor: pointer;
  }
  .pick-go:disabled { opacity: 0.35; cursor: default; }
  .pick-act {
    flex: 0 0 auto; white-space: nowrap;
    height: 36px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--rule);
    background: transparent; color: var(--ink-2); font: inherit; font-size: 13px; cursor: pointer;
  }
  .pick-act:hover { color: var(--ink); border-color: var(--ink-3); }
  body.multi { padding-bottom: 96px; }
  body.multi .item {
    position: relative; margin: 0 -14px 24px; padding: 10px 14px 12px;
    border-radius: 10px; cursor: pointer; transition: background 0.12s;
  }
  body.multi .item:hover { background: var(--surface); }
  body.multi .item.selected { background: var(--hover); }
  body.multi .item.selected::before {
    content: ""; position: absolute; left: 0; top: 12px; bottom: 12px; width: 2px;
    border-radius: 2px; background: var(--ink);
  }
  body.multi .id { cursor: pointer; }
  .pill {
    display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border-radius: 999px;
    border: 1px solid var(--rule); background: transparent; color: var(--ink-2);
    font: inherit; font-size: 13px; cursor: pointer;
    transition: color 0.12s, background 0.12s, border-color 0.12s;
  }
  .pill em { font-style: normal; font-size: 11px; color: var(--ink-3); }
  .pill:hover { color: var(--ink); border-color: var(--ink-3); }
  .pill[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--bg); }
  .pill[aria-pressed="true"] em { color: var(--bg); opacity: 0.65; }
  .pill:focus-visible, .id:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
  .group { margin-top: 64px; }
  .group:first-child { margin-top: 48px; }
  .group h2 { display: flex; align-items: center; gap: 11px; margin: 0 0 28px; font-size: 22px; font-weight: 600; letter-spacing: 0.02em; }
  .group h2 .bar { width: 4px; height: 19px; border-radius: 2px; background: var(--c); }
  .group h2 em { font-style: normal; font-size: 12px; font-weight: 400; color: var(--ink-3); }
  .items { margin: 0; padding: 0; list-style: none; }
  .item { margin-bottom: 34px; }
  .item:last-child { margin-bottom: 0; }
  .head { display: flex; align-items: center; gap: 10px; }
  .head h3 { margin: 0; font-size: 19px; font-weight: 600; letter-spacing: 0.01em; }
  .tag { padding: 0 6px; border: 1px solid var(--c); border-radius: 4px; color: var(--c); font-size: 11px; line-height: 1.7; }
  .tag.muted { border-color: var(--rule); color: var(--ink-3); }
  .del {
    flex: 0 0 auto; margin-left: auto; width: 22px; height: 22px;
    border: 0; border-radius: 6px; background: none; color: var(--ink-3);
    font: inherit; font-size: 15px; line-height: 1; cursor: pointer;
    opacity: 0; transition: opacity 0.12s, color 0.12s, background 0.12s;
  }
  .item:hover .del, .del:focus-visible { opacity: 1; }
  .del:hover { color: var(--ink); background: var(--hover); }
  .confirm {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
    margin-top: 10px; font-size: 12.5px; color: var(--ink-2);
  }
  .confirm button {
    height: 26px; padding: 0 10px; border-radius: 7px; font: inherit;
    font-size: 12.5px; cursor: pointer; background: transparent;
  }
  .confirm .yes { border: 1px solid var(--c); color: var(--c); }
  .confirm .yes:disabled { opacity: 0.5; cursor: default; }
  .confirm .no { border: 1px solid var(--rule); color: var(--ink-2); }
  .confirm .no:hover { color: var(--ink); }
  .id {
    display: inline-block; margin-top: 9px; padding: 3px 8px; border-radius: 6px;
    border: 1px solid transparent; background: var(--surface); color: var(--ink-3);
    font-family: var(--mono); font-size: 12px; cursor: copy; user-select: all; -webkit-user-select: all;
    transition: color 0.12s, background 0.12s, border-color 0.12s;
  }
  .id:hover { color: var(--ink); border-color: var(--rule); background: var(--hover); }
  .desc { margin: 10px 0 0; max-width: 56ch; font-size: 14px; line-height: 1.8; color: var(--ink-2); }
  .hint { margin: 0 0 20px; font-size: 13px; color: var(--c); }
  .empty { display: none; margin: 64px 0 0; font-size: 14px; color: var(--ink-3); }
  footer { margin-top: 72px; padding-top: 20px; border-top: 1px solid var(--rule); font-size: 12px; line-height: 1.9; color: var(--ink-3); }
  code { font-family: var(--mono); font-size: 0.94em; }
  .stamp { margin-left: 10px; opacity: 0.7; }
  .no-js .tools { display: none; }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
  @media (max-width: 560px) {
    body { padding: 30px 18px 60px; }
    .pickbar { gap: 8px; padding: 10px 18px; }
    .pick-go, .pick-act { height: 34px; }
    .pick-go { padding: 0 14px; }
    .pick-act { padding: 0 10px; }
    h1 { font-size: 30px; }
    .mast { align-items: flex-start; flex-direction: column; gap: 10px; }
    .meta { margin: 0; }
    .group { margin-top: 40px; }
    .head h3 { font-size: 17px; }
  }
</style>
</head>
<body class="no-js">
<header class="mast">
  <h1>技能库</h1>
  <p class="meta"><span>${total} 个技能</span><span>${usedCats.length} 类</span></p>
</header>
<div class="tools">
  <div class="search-row">
    <input class="search" id="q" type="search" placeholder="搜中文名、英文 id 或说明" autocomplete="off" aria-label="搜索技能">
    <button type="button" class="mode" id="multi" aria-pressed="false" title="打开后可以勾选多个技能，一次复制">多选</button>
  </div>
  <div class="filters" id="filters">
${filters}
  </div>
</div>
<main id="list">
${sections}
  <p class="empty" id="empty">没有匹配的技能。换个词试试。</p>
</main>
<div class="pickbar" id="pickbar" hidden>
  <span class="pick-count">已选 <b id="picked">0</b> 个</span>
  <button type="button" class="pick-go" id="pick-copy">复制</button>
  <button type="button" class="pick-act" id="pick-clear">清空</button>
  <button type="button" class="pick-act" id="pick-exit">退出</button>
</div>
<footer>内置技能随应用走；全局技能在 <code>~/.dsh/skills</code>，工作区的在 <code>.dsh/skills</code>。<br>新装的技能会自动进来；想要中文，说一句「补一下技能库」。<span class="stamp">${stamp}</span></footer>
<script>
(function () {
  document.body.classList.remove("no-js");
  var q = document.getElementById("q");
  var pills = Array.prototype.slice.call(document.querySelectorAll(".pill"));
  var groups = Array.prototype.slice.call(document.querySelectorAll(".group"));
  var empty = document.getElementById("empty");
  var activeCat = null;

  function apply() {
    var term = (q.value || "").trim().toLowerCase();
    var shown = 0;
    groups.forEach(function (group) {
      var inCat = !activeCat || group.getAttribute("data-cat") === activeCat;
      var visible = 0;
      Array.prototype.forEach.call(group.querySelectorAll(".item"), function (item) {
        var hit = inCat && (!term || (item.getAttribute("data-search") || "").indexOf(term) > -1);
        item.style.display = hit ? "" : "none";
        if (hit) visible += 1;
      });
      group.style.display = visible ? "" : "none";
      shown += visible;
    });
    empty.style.display = shown ? "none" : "block";
    pills.forEach(function (pill) {
      pill.setAttribute("aria-pressed", String(pill.getAttribute("data-cat") === activeCat));
    });
  }

  q.addEventListener("input", apply);
  q.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    q.value = "";
    activeCat = null;
    apply();
  });

  pills.forEach(function (pill) {
    pill.addEventListener("click", function () {
      var cat = pill.getAttribute("data-cat");
      activeCat = activeCat === cat ? null : cat;
      apply();
    });
  });

  var multiBtn = document.getElementById("multi");
  var pickbar = document.getElementById("pickbar");
  var pickedEl = document.getElementById("picked");
  var pickCopy = document.getElementById("pick-copy");
  var pickClear = document.getElementById("pick-clear");
  var pickExit = document.getElementById("pick-exit");
  var multi = false;
  var picked = new Set();

  function clearPicked() {
    picked.clear();
    Array.prototype.forEach.call(document.querySelectorAll(".item.selected"), function (item) {
      item.classList.remove("selected");
    });
    renderPick();
  }

  function renderPick() {
    pickedEl.textContent = String(picked.size);
    pickCopy.disabled = picked.size === 0;
  }

  function setMulti(on) {
    multi = on;
    document.body.classList.toggle("multi", on);
    multiBtn.setAttribute("aria-pressed", String(on));
    multiBtn.textContent = on ? "退出多选" : "多选";
    pickbar.hidden = !on;
    if (!on) clearPicked();
    else renderPick();
  }

  function toggleItem(item) {
    var id = item.getAttribute("data-id");
    if (!id) return;
    if (picked.has(id)) {
      picked.delete(id);
      item.classList.remove("selected");
    } else {
      picked.add(id);
      item.classList.add("selected");
    }
    renderPick();
  }

  multiBtn.addEventListener("click", function () {
    setMulti(!multi);
  });

  pickClear.addEventListener("click", function () {
    clearPicked();
  });

  pickExit.addEventListener("click", function () {
    setMulti(false);
  });

  pickCopy.addEventListener("click", function () {
    var ids = Array.from(picked);
    if (ids.length === 0) return;
    var text = ids
      .map(function (id) {
        return "/" + id;
      })
      .join(" ");
    document.body.dataset.lastCopy = text;
    if (legacyCopy(text)) {
      flash(pickCopy, "已复制");
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () {
          flash(pickCopy, "已复制");
        },
        function () {
          if (selectForCopy(text)) flash(pickCopy, "按 Ctrl+C");
        },
      );
      return;
    }
    if (selectForCopy(text)) flash(pickCopy, "按 Ctrl+C");
  });

  renderPick();

  function flash(el, message) {
    if (el.dataset.raw === undefined) el.dataset.raw = el.textContent;
    el.textContent = message;
    el.classList.add("copied");
    clearTimeout(el._t);
    el._t = setTimeout(function () {
      el.textContent = el.dataset.raw;
      el.classList.remove("copied");
    }, 1500);
  }

  function legacyCopy(text) {
    try {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0";
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, text.length);
      var ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok === true;
    } catch (error) {
      return false;
    }
  }

  function selectForCopy(text) {
    try {
      var area = document.createElement("textarea");
      area.value = text;
      area.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0";
      document.body.appendChild(area);
      area.focus();
      area.select();
      setTimeout(function () {
        if (area.parentNode) area.parentNode.removeChild(area);
      }, 6000);
      return true;
    } catch (error) {
      return false;
    }
  }

  function copyFrom(el) {
    var text = "/" + el.getAttribute("data-id");
    document.body.dataset.lastCopy = text;
    if (legacyCopy(text)) { flash(el, "已复制"); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { flash(el, "已复制"); },
        function () { if (selectForCopy(text)) flash(el, "按 Ctrl+C"); }
      );
      return;
    }
    if (selectForCopy(text)) flash(el, "按 Ctrl+C");
  }

  var API = ${JSON.stringify(API)};

  function requestDelete(id) {
    var embedded = false;
    try {
      embedded = !!(window.parent && window.parent !== window);
    } catch (error) {
      embedded = true;
    }
    if (embedded) {
      return new Promise(function (resolve) {
        var requestId = "d-" + Date.now() + "-" + Math.random().toString(36).slice(2);
        var settled = false;
        function onMessage(event) {
          var data = event && event.data;
          if (!data || data.type !== "dsh-skill-library:delete-result" || data.requestId !== requestId) return;
          settled = true;
          window.removeEventListener("message", onMessage);
          resolve(data.result || { ok: false, error: "bad-response" });
        }
        window.addEventListener("message", onMessage);
        try {
          window.parent.postMessage(
            { type: "dsh-skill-library:delete", requestId: requestId, id: id, api: API },
            "*",
          );
        } catch (error) {
          settled = true;
          window.removeEventListener("message", onMessage);
          resolve({ ok: false, error: "bridge-unavailable" });
          return;
        }
        setTimeout(function () {
          if (settled) return;
          window.removeEventListener("message", onMessage);
          resolve({ ok: false, error: "bridge-timeout" });
        }, 5000);
      });
    }
    return fetch(API + "&id=" + encodeURIComponent(id), { credentials: "same-origin" }).then(function (response) {
      return response.json();
    });
  }

  function updateCounts() {
    groups.forEach(function (group) {
      var count = group.querySelectorAll(".item").length;
      var em = group.querySelector("h2 em");
      if (em) em.textContent = String(count);
      var cat = group.getAttribute("data-cat");
      pills.forEach(function (pill) {
        if (pill.getAttribute("data-cat") !== cat) return;
        var pel = pill.querySelector("em");
        if (pel) pel.textContent = String(count);
        pill.style.display = count ? "" : "none";
      });
    });
    var total = document.querySelectorAll(".item").length;
    var kinds = 0;
    groups.forEach(function (group) {
      if (group.querySelectorAll(".item").length) kinds += 1;
    });
    var meta = document.querySelectorAll(".mast .meta span");
    if (meta[0]) meta[0].textContent = total + " 个技能";
    if (meta[1]) meta[1].textContent = kinds + " 类";
    apply();
  }

  function askDelete(item) {
    if (!API || item.querySelector(".confirm")) return;
    var id = item.getAttribute("data-id") || "";
    var bar = document.createElement("div");
    bar.className = "confirm";
    var label = document.createElement("span");
    label.textContent = "删除后进回收站，确定？";
    var yes = document.createElement("button");
    yes.type = "button";
    yes.className = "yes";
    yes.textContent = "删除";
    var no = document.createElement("button");
    no.type = "button";
    no.className = "no";
    no.textContent = "取消";
    no.addEventListener("click", function (event) {
      if (event && event.stopPropagation) event.stopPropagation();
      bar.remove();
    });
    yes.addEventListener("click", function (event) {
      if (event && event.stopPropagation) event.stopPropagation();
      yes.disabled = true;
      yes.textContent = "删除中…";
      requestDelete(id)
        .then(function (data) {
          if (data && data.ok) {
            if (picked.has(id)) picked.delete(id);
            item.remove();
            renderPick();
            updateCounts();
            return;
          }
          label.textContent = "删不掉：" + (data && data.error ? data.error : "未知错误");
          yes.remove();
        })
        .catch(function () {
          label.textContent = "接口不可达；应用重启后刷新本页即可";
          yes.remove();
        });
    });
    bar.appendChild(label);
    bar.appendChild(yes);
    bar.appendChild(no);
    item.appendChild(bar);
  }

  document.addEventListener(
    "click",
    function (event) {
      var del = event.target && event.target.closest ? event.target.closest(".del") : null;
      if (!del) return;
      event.preventDefault();
      event.stopPropagation();
      var item = del.closest(".item");
      if (item) askDelete(item);
    },
    true,
  );

  document.addEventListener("click", function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    if (target.closest(".confirm")) return;
    if (multi) {
      var item = target.closest(".item");
      if (item) {
        event.preventDefault();
        toggleItem(item);
      }
      return;
    }
    var el = target.closest(".id");
    if (el) copyFrom(el);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "/" && document.activeElement !== q) {
      event.preventDefault();
      q.focus();
      q.select();
    }
  });
})();
</script>
</body>
</html>
`;

fs.writeFileSync(path.join(OUT, "技能库.html"), html, "utf8");
fs.writeFileSync(
  path.join(OUT, "skills.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), categories: CATEGORIES, skills }, null, 2),
  "utf8",
);
console.log("技能库.html 已生成：" + total + " 个技能，" + usedCats.length + " 类");
for (const cat of CATEGORIES) {
  const n = byCat.get(cat.id).length;
  if (n) console.log("  " + cat.zh + "：" + n);
}
if (otherCount >= SPLIT_THRESHOLD) {
  console.log("  ⚠ 「其他」已攒 " + otherCount + " 个，该考虑加一个正式分类了");
}
