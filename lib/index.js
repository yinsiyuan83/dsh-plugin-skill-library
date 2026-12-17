/**
 * dsh-plugin-skill-library —— 宿主半边
 *
 * 1) 启动时、以及技能目录变化时重扫，生成技能库页面；
 * 2) 扫到 catalog 里没有的新技能，自动让模型起中文名、写说明、归分类；
 * 3) 所有产物写到 dataDir（默认 <workspace>/skill-library），插件包自身不带用户数据。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

export const name = "dsh-skill-library";
export const inject = [];

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, "build.mjs");
const SEED = path.join(HERE, "catalog.seed.json");

const RULES = [
  "你是「技能库」的中文编辑。给一个刚装好的 skill 起中文名、写一句说明、选分类。",
  "",
  "规则：",
  "- name：2 到 6 个汉字，动宾或名词短语；不要书名号，不要带「技能」二字",
  "- desc：一句中文，不超过 30 字，说清它能干什么；不用营销词，不用感叹号",
  "- cat：从下面选最贴的一个，都不合适就用 other",
  "  think=先想清楚  design=设计与视觉  office=文档办公  write=写作与表达  learn=学习资料  find=找技能  env=排查与修复",
  "- 只输出一行 JSON，不要代码块，不要解释：{\"name\":\"…\",\"desc\":\"…\",\"cat\":\"…\"}",
].join("\n");

const CAT_IDS = new Set(["think", "design", "office", "write", "learn", "find", "env", "other"]);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function examples(catalog) {
  const picks = ["find-skills", "interview-me", "frontend-design", "office-xlsx", "humanizer", "diagnose-windows-sandbox-acl"];
  return picks
    .filter((id) => catalog[id])
    .map((id) => "- " + id + " → " + catalog[id].name + "｜" + catalog[id].desc + "（" + catalog[id].cat + "）")
    .join("\n");
}

function parseEntry(text) {
  const cleaned = String(text || "").replace(/^\s*```[a-z]*/i, "").replace(/```\s*$/i, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  let parsed;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
  const name = typeof parsed.name === "string" ? parsed.name.trim() : "";
  const desc = typeof parsed.desc === "string" ? parsed.desc.trim() : "";
  const cat = typeof parsed.cat === "string" ? parsed.cat.trim() : "other";
  if (name === "" || desc === "") return null;
  return { name, desc, cat: CAT_IDS.has(cat) ? cat : "other" };
}

export function apply(ctx, config) {
  const cfg = config || {};
  const workspace = cfg.workspace || os.homedir();
  const dataDir = cfg.dataDir || cfg.libraryDir || path.join(workspace, "skill-library");
  const provider = cfg.provider || "deepseek-official";
  const model = cfg.model || "deepseek-flash";

  const catalogPath = path.join(dataDir, "catalog.zh.json");
  const skillsPath = path.join(dataDir, "skills.json");

  const token = randomUUID();
  /** webServer 可能比本插件晚出现，所以每次用的时候现取。 */
  const getWebServer = () => ctx.get("webServer");
  const apiBaseNow = () => {
    try {
      const ws = getWebServer();
      return ws && typeof ws.getOrigin === "function" ? ws.getOrigin() : "";
    } catch {
      return "";
    }
  };

  let timer = null;
  let running = false;
  let queued = false;
  const failed = new Map();

  function ensureData() {
    fs.mkdirSync(dataDir, { recursive: true });
    if (!fs.existsSync(catalogPath) && fs.existsSync(SEED)) {
      fs.copyFileSync(SEED, catalogPath);
    }
  }

  function registeredWorkspacePaths() {
    const found = [];
    try {
      const registry = ctx.get("workspaceRegistry");
      const rows = registry && typeof registry.list === "function" ? registry.list() : [];
      for (const row of rows) {
        if (row && typeof row.path === "string" && row.path !== "") found.push(row.path);
      }
    } catch {
      /* 拿不到工作区列表就只用配置里的 */
    }
    return found;
  }

  /** 主工作区、extraWorkspaces 和已登记工作区，去重并转绝对路径。 */
  function workspacePaths() {
    const paths = [workspace];
    if (Array.isArray(cfg.extraWorkspaces)) {
      for (const extra of cfg.extraWorkspaces) {
        if (typeof extra === "string" && extra !== "") paths.push(extra);
      }
    }
    paths.push(...registeredWorkspacePaths());
    const unique = [];
    for (const value of paths) {
      const resolved = path.resolve(value);
      if (!unique.includes(resolved)) unique.push(resolved);
    }
    return unique;
  }

  function skillRoots() {
    const roots = [];
    const add = (value) => {
      const resolved = path.resolve(value);
      if (!roots.includes(resolved)) roots.push(resolved);
    };
    add(path.join(os.homedir(), ".dsh", "skills"));
    for (const ws of workspacePaths()) add(path.join(ws, ".dsh", "skills"));
    return roots;
  }

  async function runGenerator() {
    const prev = {
      workspace: process.env.SKILL_LIBRARY_WORKSPACE,
      workspaces: process.env.SKILL_LIBRARY_WORKSPACES,
      out: process.env.SKILL_LIBRARY_OUT,
      catalog: process.env.SKILL_LIBRARY_CATALOG,
    };
    process.env.SKILL_LIBRARY_WORKSPACE = workspace;
    process.env.SKILL_LIBRARY_WORKSPACES = JSON.stringify(workspacePaths());
    process.env.SKILL_LIBRARY_OUT = dataDir;
    process.env.SKILL_LIBRARY_CATALOG = catalogPath;
    const base = apiBaseNow();
    process.env.SKILL_LIBRARY_API = base ? base + "/skill-library/api/delete?token=" + token : "";
    try {
      await import(pathToFileURL(SCRIPT).href + "?v=" + Date.now());
    } finally {
      if (prev.workspace === undefined) delete process.env.SKILL_LIBRARY_WORKSPACE;
      else process.env.SKILL_LIBRARY_WORKSPACE = prev.workspace;
      if (prev.workspaces === undefined) delete process.env.SKILL_LIBRARY_WORKSPACES;
      else process.env.SKILL_LIBRARY_WORKSPACES = prev.workspaces;
      if (prev.out === undefined) delete process.env.SKILL_LIBRARY_OUT;
      else process.env.SKILL_LIBRARY_OUT = prev.out;
      if (prev.catalog === undefined) delete process.env.SKILL_LIBRARY_CATALOG;
      else process.env.SKILL_LIBRARY_CATALOG = prev.catalog;
    }
  }

  /** 全局副本：所有项目共用一份，客户端可用绝对路径打开。 */
  function writeGlobalCopy() {
    const produced = path.join(dataDir, "技能库.html");
    const target = path.join(os.homedir(), ".dsh", "skill-library", "技能库.html");
    if (path.resolve(produced) === path.resolve(target)) return target;
    try {
      if (!fs.existsSync(produced)) return target;
      const html = fs.readFileSync(produced);
      let same = false;
      try {
        same = fs.readFileSync(target).equals(html);
      } catch {
        same = false;
      }
      if (same) return target;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, html);
      return target;
    } catch (error) {
      console.warn("[skill-library] 全局副本写入失败：" + (error && error.message ? error.message : error));
      return target;
    }
  }

  /** 给每个已登记的工作区各写一份页面：胶囊在哪个工作区点都能打开。 */
  function mirrorToWorkspaces() {
    const registry = ctx.get("workspaceRegistry");
    if (!registry || typeof registry.list !== "function") return 0;
    const produced = path.join(dataDir, "技能库.html");
    if (!fs.existsSync(produced)) return 0;
    let html;
    try {
      html = fs.readFileSync(produced);
    } catch {
      return 0;
    }
    let count = 0;
    let workspaces = [];
    try {
      workspaces = registry.list();
    } catch {
      return 0;
    }
    for (const workspace of workspaces) {
      const dir = workspace && typeof workspace.path === "string" ? workspace.path : undefined;
      if (!dir) continue;
      const targetDir = path.join(dir, "skill-library");
      const target = path.join(targetDir, "技能库.html");
      if (path.resolve(target) === path.resolve(produced)) continue;
      try {
        let same = false;
        try {
          same = fs.readFileSync(target).equals(html);
        } catch {
          same = false;
        }
        if (same) continue;
        fs.mkdirSync(targetDir, { recursive: true });
        fs.writeFileSync(target, html);
        count += 1;
      } catch (error) {
        console.warn("[skill-library] 无法写入工作区 " + dir + "：" + (error && error.message ? error.message : error));
      }
    }
    return count;
  }

  async function refresh(reason) {
    if (running) {
      queued = true;
      return;
    }
    running = true;
    try {
      ensureData();
      await runGenerator();
      const mirrored = mirrorToWorkspaces();
      writeGlobalCopy();
      console.log(
        "[skill-library] 已刷新（" + reason + "）→ " + path.join(dataDir, "技能库.html") +
          (mirrored ? "，另写入 " + mirrored + " 个工作区" : ""),
      );
      await translateMissing();
    } catch (error) {
      console.error("[skill-library] 刷新失败：", error);
    } finally {
      running = false;
      if (queued) {
        queued = false;
        refresh("排队中的变更");
      }
    }
  }

  async function askModel(llm, skill, catalog) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
      const prompt = [
        "技能 id：" + skill.id,
        "英文说明：" + (skill.description || "（无）"),
        "",
        "可以参考已有条目保持口吻一致：",
        examples(catalog),
        "",
        "现在给这个技能写一条。",
      ].join("\n");

      let text = "";
      const stream = llm.stream({
        provider,
        model,
        system: RULES,
        maxTokens: 200,
        messages: [{ role: "user", content: [{ type: "text", text: prompt }] }],
        signal: controller.signal,
      });
      for await (const chunk of stream) {
        if (chunk.type === "text-delta") text += chunk.text;
        if (chunk.type === "finish") break;
      }
      return parseEntry(text);
    } finally {
      clearTimeout(timeout);
    }
  }

  async function translateMissing() {
    const llm = ctx.get("llm");
    if (!llm || typeof llm.stream !== "function") return;
    let added = 0;
    for (let round = 0; round < 6; round += 1) {
      const catalog = readJson(catalogPath, null);
      const data = readJson(skillsPath, null);
      if (!catalog || !data || !Array.isArray(data.skills)) return;
      const now = Date.now();
      const todo = data.skills.filter((s) => {
        if (catalog[s.id]) return false;
        const at = failed.get(s.id);
        return at === undefined || now - at > 30 * 60 * 1000;
      });
      if (todo.length === 0) break;
      const skill = todo[0];
      try {
        const entry = await askModel(llm, skill, catalog);
        if (!entry) {
          failed.set(skill.id, Date.now());
          console.warn("[skill-library] 翻译没拿到可用 JSON：" + skill.id);
          break;
        }
        const next = readJson(catalogPath, catalog);
        next[skill.id] = entry;
        fs.writeFileSync(catalogPath, JSON.stringify(next, null, 2) + "\n", "utf8");
        failed.delete(skill.id);
        added += 1;
        console.log("[skill-library] 补译 " + skill.id + " → " + entry.name);
      } catch (error) {
        failed.set(skill.id, Date.now());
        console.warn("[skill-library] 翻译失败 " + skill.id + "：" + (error && error.message ? error.message : error));
        break;
      }
    }
    if (added > 0) {
      await runGenerator();
      mirrorToWorkspaces();
      console.log("[skill-library] 补译完成，共 " + added + " 条");
    }
  }

  function pathKey(value) {
    const resolved = path.resolve(value);
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
  }

  /** 跨盘时 rename 会抛 EXDEV：退化为复制到回收站再删原路径。 */
  function moveIntoTrash(source, destination) {
    try {
      fs.renameSync(source, destination);
      return;
    } catch (error) {
      if (!error || error.code !== "EXDEV") throw error;
    }
    fs.cpSync(source, destination, { recursive: true, force: false, errorOnExist: true });
    fs.rmSync(source, { recursive: true, force: true });
  }

  /** 删除一个技能：移动进回收站；内置技能永远拒绝。目录 bundle 与单文件技能都支持。 */
  function deleteSkill(id) {
    const data = readJson(skillsPath, null);
    const skill = data && Array.isArray(data.skills) ? data.skills.find((item) => item.id === id) : undefined;
    if (!skill) return { ok: false, code: 404, error: "unknown-skill" };
    if (skill.scope === "builtin") return { ok: false, code: 403, error: "builtin-readonly" };

    const roots = skillRoots();
    const file = path.resolve(String(skill.file || ""));
    let kind = skill.kind === "file" || skill.kind === "dir" ? skill.kind : undefined;
    if (kind === undefined) {
      const parent = path.dirname(file);
      kind = roots.some((root) => pathKey(root) === pathKey(parent)) ? "file" : "dir";
    }
    const target = kind === "file" ? file : path.dirname(file);
    const inside = roots.some((root) => {
      const base = pathKey(root);
      return pathKey(target).startsWith(base + path.sep);
    });
    if (!inside) return { ok: false, code: 400, error: "outside-skills-roots" };
    if (kind === "file") {
      try {
        if (!/\.md$/i.test(file) || !fs.statSync(file).isFile()) return { ok: false, code: 400, error: "not-a-skill" };
      } catch {
        return { ok: false, code: 400, error: "not-a-skill" };
      }
    } else if (!fs.existsSync(path.join(target, "SKILL.md"))) {
      return { ok: false, code: 400, error: "not-a-skill" };
    }

    try {
      const trash = cfg.trashDir || path.join(os.homedir(), ".dsh", "skill-trash");
      fs.mkdirSync(trash, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const safeId = String(id).replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 80) || "skill";
      moveIntoTrash(target, path.join(trash, stamp + "-" + safeId + (kind === "file" ? ".md" : "")));
    } catch (error) {
      return { ok: false, code: 500, error: "move-failed", message: error && error.message ? error.message : String(error) };
    }
    return { ok: true };
  }

  function handleDelete(request, response) {
    const url = new URL(request.url || "/", "http://127.0.0.1");
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    const send = (code, body) => {
      response.statusCode = code;
      response.end(JSON.stringify(body));
    };
    if (url.searchParams.get("token") !== token) return send(403, { ok: false, error: "bad-token" });
    const id = (url.searchParams.get("id") || "").trim();
    if (id === "") return send(400, { ok: false, error: "missing-id" });
    const result = deleteSkill(id);
    if (result.ok) {
      console.log("[skill-library] 已删除 " + id + "（移入回收站）");
      refresh("删除 " + id).catch((error) => console.error("[skill-library] 删除后刷新失败：", error));
      return send(200, { ok: true, trashed: id });
    }
    return send(result.code || 500, result);
  }

  ctx.inject(["webServer"], (scope) => {
    const dispose = scope.webServer.register({
      kind: "exact",
      path: "/skill-library/api/delete",
      auth: "anonymous",
      handler: handleDelete,
    });
    scope.effect(
      () => () => {
        try {
          dispose();
        } catch {
          /* 已经注销 */
        }
      },
      "skill-library: delete route",
    );
    // 服务就绪后重出一版，把带 token 的地址写进页面
    refresh("删除接口就绪");
  });

  const schedule = (reason) => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      refresh(reason);
    }, 700);
  };

  const watchers = new Map();

  /** 目录存在就挂监听；返回 true 表示这次新挂上了（之前没在监听）。 */
  const watchRoot = (dir, label) => {
    if (watchers.has(dir) || !fs.existsSync(dir)) return false;
    try {
      const watcher = fs.watch(dir, { recursive: true }, () => schedule(label));
      const close = () => {
        try {
          watcher.close();
        } catch {
          /* 已经关过了 */
        }
      };
      watcher.on("error", (error) => {
        console.warn("[skill-library] 监听中断 " + dir + "：" + (error && error.message ? error.message : error));
        watchers.delete(dir);
        close();
      });
      watchers.set(dir, close);
      return true;
    } catch (error) {
      console.error("[skill-library] 监听失败 " + dir + "：", error);
      return false;
    }
  };

  /** 让监听集合跟上当前的工作区/技能根：新增的补挂，消失的摘掉。 */
  const syncWatchers = () => {
    let attached = 0;
    const roots = skillRoots();
    const globalRoot = roots[0];
    for (const root of roots) {
      const label = root === globalRoot ? "全局技能变化" : "工作区技能变化";
      if (watchRoot(root, label)) attached += 1;
    }
    for (const dir of [...watchers.keys()]) {
      if (roots.includes(dir) && fs.existsSync(dir)) continue;
      const close = watchers.get(dir);
      watchers.delete(dir);
      if (close) close();
    }
    return attached;
  };

  ctx.effect(() => {
    refresh("启动");
    syncWatchers();

    // 新建的工作区不会触发任何事件，靠轮询补页：2 秒一次，只写缺的，写到了才记日志。
    // 启动时 llm 服务常常还没就绪，所以这里也负责补译的重试（20 秒一次）。
    let lastTranslateTry = 0;
    const patrol = setInterval(() => {
      try {
        const attached = syncWatchers();
        if (attached > 0) {
          console.log("[skill-library] 补挂 " + attached + " 个技能根目录的监听");
          refresh("技能根目录变化").catch((error) => console.error("[skill-library] 刷新失败：", error));
        }
        const added = mirrorToWorkspaces();
        writeGlobalCopy();
        if (added > 0) console.log("[skill-library] 补写 " + added + " 个工作区");

        if (Date.now() - lastTranslateTry > 20000) {
          const data = readJson(skillsPath, null);
          const catalog = readJson(catalogPath, null);
          if (data && catalog && data.skills.some((item) => !catalog[item.id])) {
            const llm = ctx.get("llm");
            if (llm && typeof llm.stream === "function") {
              lastTranslateTry = Date.now();
              translateMissing().catch((error) => console.error("[skill-library] 补译失败：", error));
            }
          }
        }
      } catch (error) {
        console.error("[skill-library] 巡逻失败：", error);
      }
    }, 2000);

    return () => {
      clearInterval(patrol);
      if (timer !== null) clearTimeout(timer);
      for (const close of watchers.values()) {
        try {
          close();
        } catch {
          /* 已经关过了 */
        }
      }
      watchers.clear();
    };
  }, "skill-library: auto refresh");
}
