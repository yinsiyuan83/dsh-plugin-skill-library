/* dsh-plugin-skill-library —— 输入框下方的「技能库」按钮（纯客户端插件） */
window.__ModuleLoader__.load({
	id: "dsh-plugin-skill-library",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const react = require("react");

		const DEFAULT_PATH = "skill-library/技能库.html";

		const CSS = [
			".dsh-skill-library-pill{",
			"display:inline-flex;align-items:center;justify-content:center;",
			"height:22px;padding:0 9px;border-radius:6px;",
			"border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.28));",
			"background:transparent;",
			"color:var(--dsw-alias-label-secondary,#8b8b8b);",
			"font:inherit;font-size:12px;line-height:1;white-space:nowrap;",
			"cursor:pointer;transition:color .12s,border-color .12s,background .12s;",
			"}",
			".dsh-skill-library-pill:hover{",
			"color:var(--dsw-alias-label-primary,#e8e8e8);",
			"border-color:var(--dsw-alias-border-l2,rgba(127,127,127,.5));",
			"background:var(--dsw-alias-bg-l2,rgba(127,127,127,.1));",
			"}",
			".dsh-skill-library-pill:disabled{opacity:.45;cursor:default;background:transparent;}",
			".dsh-skill-library-pill:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:2px;}",
		].join("");

		function ensureStyles() {
			if (typeof document === "undefined") return;
			if (document.querySelector('style[data-plugin="dsh-plugin-skill-library"]') !== null) return;
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-plugin-skill-library";
			tag.textContent = CSS;
			document.head.appendChild(tag);
		}

		function encodeSegment(segment) {
			return encodeURIComponent(segment).replace(/%3A/gi, ":");
		}

		function fileAddress(sessionId, path) {
			const encoded = path.split("/").map(encodeSegment).join("/");
			return "dsh-resource://file/session/" + encodeSegment(sessionId) + "/" + encoded;
		}

		function makePill(open) {
			return function SkillLibraryPill(props) {
				const sessionId = props === undefined ? undefined : props.sessionId;
				const disabled = sessionId === undefined || sessionId === null;
				return react.createElement(
					"button",
					{
						type: "button",
						className: "dsh-skill-library-pill",
						title: "技能库：全部技能，按用途分类，点一下复制 /名字",
						"aria-label": "打开技能库",
						disabled: disabled,
						onMouseDown: (event) => { event.preventDefault(); },
						onClick: () => { if (!disabled) open(sessionId); },
					},
					"技能库",
				);
			};
		}

		const inject = ["slots", "sidebarRight"];

		function isOwnFrame(source) {
			if (!source || typeof document === "undefined" || typeof document.querySelectorAll !== "function") return false;
			const frames = document.querySelectorAll("iframe");
			for (let i = 0; i < frames.length; i += 1) {
				if (frames[i] && frames[i].contentWindow === source) return true;
			}
			return false;
		}

		function replyToFrame(source, requestId, result) {
			try {
				source.postMessage({ type: "dsh-skill-library:delete-result", requestId, result }, "*");
			} catch (error) {
				console.error("[skill-library] 删除回执发送失败:", error);
			}
		}

		/** 技能库页面在 sandbox iframe 里是 opaque origin，删除请求由主页面同源代发。 */
		function onDeleteMessage(event) {
			const data = event && event.data;
			if (!data || typeof data !== "object" || data.type !== "dsh-skill-library:delete") return;
			if (!isOwnFrame(event.source)) return;
			const requestId = typeof data.requestId === "string" ? data.requestId : "";
			const id = typeof data.id === "string" ? data.id : "";
			const api = typeof data.api === "string" ? data.api : "";
			if (requestId === "" || id === "" || api === "") return;
			let target;
			try {
				target = new URL(api, window.location.href);
			} catch (error) {
				return;
			}
			if (target.pathname !== "/skill-library/api/delete") return;
			const origin = window.location.origin;
			if (typeof origin !== "string" || origin === "" || origin === "null") {
				replyToFrame(event.source, requestId, { ok: false, error: "bridge-unsupported-origin" });
				return;
			}
			target.searchParams.set("id", id);
			const local = origin + target.pathname + target.search;
			fetch(local, { credentials: "same-origin" })
				.then((response) => response.json())
				.then((result) => {
					replyToFrame(event.source, requestId, result && typeof result === "object" ? result : { ok: false, error: "bad-response" });
				})
				.catch(() => {
					replyToFrame(event.source, requestId, { ok: false, error: "unreachable" });
				});
		}

		function apply(ctx, config) {
			const cfg = config || {};
			const libraryPath =
				typeof cfg.absolutePath === "string" && cfg.absolutePath !== ""
					? cfg.absolutePath
					: typeof cfg.relativePath === "string" && cfg.relativePath !== ""
						? cfg.relativePath
						: DEFAULT_PATH;
			const sidebarRight = ctx.sidebarRight;

			const open = (sessionId) => {
				try {
					sidebarRight.openResource(fileAddress(sessionId, libraryPath));
				} catch (error) {
					console.error("[skill-library] 打开技能库失败:", error);
				}
			};

			ctx.effect(() => {
				ensureStyles();
			}, "skill-library: styles");

			if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
				ctx.effect(() => {
					window.addEventListener("message", onDeleteMessage);
					return () => {
						window.removeEventListener("message", onDeleteMessage);
					};
				}, "skill-library: delete bridge");
			}

			const Pill = makePill(open);

			// 输入框下方（正常对话时）
			ctx.slots.inject("conversation.composer.dock", () =>
				ctx.slots.register(
					{
						name: "conversation.composer.dock",
						id: "skill-library",
						order: -10,
						inject: (sessionId) => ({ sessionId }),
					},
					Pill,
				),
			);

			// 空会话的起始页选项区（还没发过消息时）
			ctx.slots.inject("conversation.hero.options", () =>
				ctx.slots.register(
					{
						name: "conversation.hero.options",
						id: "skill-library",
						order: 0,
						inject: (sessionId) => ({ sessionId }),
					},
					Pill,
				),
			);
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	},
});
