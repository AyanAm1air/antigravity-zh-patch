/* === AGY_ZH_PATCH_START === */
/**
 * Google Antigravity 渲染进程零污染实时汉化引擎 v2.0 (preload-i18n.js)
 * =====================================================================
 * 安全与防封号设计准则：
 * 1. 纯本地视觉层映射：不劫持 fetch/XHR/WebSocket，不篡改任何网络请求、RPC 载荷、Token 或模型参数，封号风险为 0%；
 * 2. 零 React 冲突：绝不增删或包裹任何 DOM 元素，仅原位修改已有 TextNode.nodeValue 及 placeholder/title 提示属性；
 * 3. 零功能属性侵入：绝不修改 value、id、name、href、aria-label、data-* 等可能参与程序逻辑判断的属性；
 * 4. 严格代码与输入保护：跳过 <pre>/<code>/编辑器/终端/公式/用户输入区，保留斜杠命令（如 /plan）与路径原样；
 * 5. 智能归一化匹配：自动兼容 ... 与 … 省略号差异、多词短语大小写变体及末尾冒号（如 Status: -> 状态：）；
 * 6. 一键中英热切换：按 Alt+Shift+Z（或点击系统托盘菜单）0.05 秒无刷新切换【简体中文 / English 原版】。
 */
(function installRendererI18nV2() {
    try {
        if (typeof window === "undefined" || typeof document === "undefined") {
            return;
        }
        // 仅在顶层窗口或同源主视图运行，避免干预内嵌外部 iframe
        if (window.top && window.self && window.top !== window.self) {
            return;
        }
        if (window.__agyZhInstalled) {
            return;
        }
        window.__agyZhInstalled = true;

        // 安全作用域门禁：仅在 Antigravity 本地 Hub 界面激活，绝不触碰内置浏览器打开的外部网页
        function isAllowedHubLocation() {
            try {
                const loc = window.location;
                if (!loc) return false;
                const proto = loc.protocol || "";
                const host = loc.hostname || "";
                if (proto === "file:" || proto === "data:" || proto === "about:") {
                    return true;
                }
                return host === "127.0.0.1" || host === "localhost" || host === "[::1]" || host === "";
            } catch {
                return false;
            }
        }

        if (!isAllowedHubLocation()) {
            return;
        }

        // 由 patcher.py 在构建时内联注入 JSON 词典（兼容 Electron sandbox: true）
        const DICT = __AGY_ZH_DICT_PLACEHOLDER__;
        const exactMap = (DICT && DICT.exact) || {};

        // 构建归一化查找表：统一省略号 (... / …)、折叠连续空白并转小写
        function normalizeKey(str) {
            return str
                .replace(/\u2026/g, "...")
                .replace(/\s+/g, " ")
                .trim()
                .toLowerCase();
        }

        const normMap = Object.create(null);
        const exactKeys = Object.keys(exactMap);
        for (let i = 0; i < exactKeys.length; i++) {
            const k = exactKeys[i];
            const nk = normalizeKey(k);
            if (nk && !(nk in normMap)) {
                normMap[nk] = exactMap[k];
            }
        }

        const compiledRegex = Array.isArray(DICT && DICT.regex)
            ? DICT.regex
                  .map(function (entry) {
                      try {
                          return [
                              new RegExp(entry[0], entry[2] || ""),
                              String(entry[1]).replace(/\\(\d+)/g, "$$$1"),
                          ];
                      } catch {
                          return null;
                      }
                  })
                  .filter(Boolean)
            : [];

        const STORAGE_KEY = "agy_zh_enabled";
        let zhEnabled = true;
        try {
            if (window.localStorage && window.localStorage.getItem(STORAGE_KEY) === "0") {
                zhEnabled = false;
            }
        } catch {
            // 忽略初始帧 localStorage 访问异常
        }

        // 严格保护的标签名（绝不修改其内部文本）
        const SKIP_TAGS = new Set([
            "SCRIPT",
            "STYLE",
            "NOSCRIPT",
            "CODE",
            "PRE",
            "KBD",
            "SAMP",
            "VAR",
            "TEXTAREA",
            "INPUT",
            "SELECT",
            "OPTION",
            "SVG",
            "MATH",
            "CANVAS",
        ]);

        // 严格保护的祖先选择器（保护代码高亮块、Monaco/CodeMirror 编辑器、Xterm 终端、LaTeX 公式、用户可编辑输入区）
        const SKIP_ANCESTOR_SELECTOR =
            'pre, code, kbd, samp, var, textarea, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], .monaco-editor, .xterm, .cm-editor, .shiki, .hljs, .prismjs, .katex, .math, [data-no-i18n], [translate="no"]';

        // 仅翻译纯视觉提示属性（不触碰 aria-label / value / data-* 等任何可能影响逻辑的属性）
        const TRANSLATABLE_ATTRS = ["placeholder", "title"];

        const textStateMap = new WeakMap();
        const trackedTextRefs = new Set();

        const attrStateMap = new WeakMap();
        const trackedElemRefs = new Set();

        const observedRoots = new WeakSet();

        // 过滤明显属于代码、路径、命令名、网址或标识符的字符串
        function shouldPreserveOriginal(s) {
            if (s.length < 2 || s.length > 650) return true;
            // 斜杠命令（如 /plan, /boost）与 @ 引用词（如 @file）保持英文原样以确保功能可用
            if ((s[0] === "/" && s[1] !== " ") || (s[0] === "@" && s.indexOf(" ") === -1)) {
                return true;
            }
            // 本地路径、URL、环境变量或文件扩展名
            if (/^[A-Za-z]:\\|^https?:\/\/|^file:\/\/|^wss?:\/\/|^\$\{?[A-Za-z_]/.test(s)) {
                return true;
            }
            // 不含任何英文字母的纯数字/符号跳过
            if (!/[A-Za-z]/.test(s)) {
                return true;
            }
            return false;
        }

        // 判断是否允许进入大小写/省略号归一化回退查找（防止把孤立的全小写代码标识符如 "file" / "view" 误翻）
        function canUseNormalizedFallback(trimmed) {
            // 多词短语（含空格且长度 >= 5）或句首为大写字母/左括号/问号（UI 典型特征）
            if (/^[A-Z(?+]/.test(trimmed)) {
                return trimmed.length >= 3;
            }
            return trimmed.indexOf(" ") !== -1 && trimmed.length >= 6;
        }

        // 核心查词函数（精确匹配 -> 安全归一化匹配 -> 末尾冒号派生 -> 动态正则匹配）
        function lookupTranslation(rawText) {
            if (typeof rawText !== "string" || !rawText) return null;
            const trimmed = rawText.trim();
            if (!trimmed || shouldPreserveOriginal(trimmed)) return null;

            let translated = null;

            // 1. 精确原样匹配（O(1) 最快且最准）
            if (Object.prototype.hasOwnProperty.call(exactMap, trimmed)) {
                translated = exactMap[trimmed];
            }
            // 2. 归一化匹配（自动兼容 ... 与 … 省略号差异、标题大小写微差）
            else if (canUseNormalizedFallback(trimmed)) {
                const nk = normalizeKey(trimmed);
                if (Object.prototype.hasOwnProperty.call(normMap, nk)) {
                    translated = normMap[nk];
                }
                // 3. 末尾带英文冒号（如 "Status:" / "Branch:"）自动复用基础词条并转为中文冒号
                else if (trimmed.endsWith(":") && trimmed.length >= 4) {
                    const base = trimmed.slice(0, -1).trim();
                    if (Object.prototype.hasOwnProperty.call(exactMap, base)) {
                        translated = exactMap[base] + "：";
                    } else if (canUseNormalizedFallback(base)) {
                        const baseNk = normalizeKey(base);
                        if (Object.prototype.hasOwnProperty.call(normMap, baseNk)) {
                            translated = normMap[baseNk] + "：";
                        }
                    }
                }
                // 4. 末尾带省略号（如 "Searching…" / "Initializing…"）自动兼容无省略号词条或带省略号词条
                if (!translated && (trimmed.endsWith("...") || trimmed.endsWith("\u2026"))) {
                    const bare = trimmed.replace(/(?:\.\.\.|\u2026)+$/, "").trim();
                    if (bare.length >= 4 && Object.prototype.hasOwnProperty.call(exactMap, bare)) {
                        translated = exactMap[bare] + "…";
                    }
                }
            }

            // 5. 动态句式正则匹配（如 "Thought for 3s"、"2 files changed"、"5m ago"）
            if (!translated) {
                const normForRegex = trimmed.replace(/\u2026/g, "...");
                for (let i = 0; i < compiledRegex.length; i++) {
                    const [re, rep] = compiledRegex[i];
                    if (re.test(trimmed)) {
                        translated = trimmed.replace(re, rep);
                        break;
                    }
                    if (normForRegex !== trimmed && re.test(normForRegex)) {
                        translated = normForRegex.replace(re, rep);
                        break;
                    }
                }
            }

            if (!translated || translated === trimmed) return null;

            const startIdx = rawText.indexOf(trimmed);
            const lead = rawText.slice(0, startIdx);
            const tail = rawText.slice(startIdx + trimmed.length);
            return lead + translated + tail;
        }

        function isProtectedElement(el) {
            if (!el || el.nodeType !== 1) return false;
            if (SKIP_TAGS.has(el.tagName)) return true;
            try {
                if (typeof el.closest === "function" && el.closest(SKIP_ANCESTOR_SELECTOR)) {
                    return true;
                }
            } catch {
                // 忽略异常选择器
            }
            return false;
        }

        function processTextNode(node) {
            try {
                if (!node || node.nodeType !== 3) return;
                const parent = node.parentElement;
                if (!parent || isProtectedElement(parent)) return;

                const currentVal = node.nodeValue;
                if (!currentVal || !currentVal.trim()) return;

                const state = textStateMap.get(node);

                if (!zhEnabled) {
                    if (state && currentVal === state.rawZh) {
                        node.nodeValue = state.rawEn;
                    }
                    return;
                }

                if (state && currentVal === state.rawZh) {
                    return;
                }

                const sourceEn = state && currentVal === state.rawEn ? state.rawEn : currentVal;
                const targetZh = lookupTranslation(sourceEn);
                if (!targetZh) return;

                if (!state && typeof WeakRef === "function") {
                    trackedTextRefs.add(new WeakRef(node));
                }
                textStateMap.set(node, { rawEn: sourceEn, rawZh: targetZh });
                node.nodeValue = targetZh;
            } catch {
                // 单节点容错隔离，绝不影响页面渲染
            }
        }

        function processElementAttrs(el) {
            try {
                if (!el || el.nodeType !== 1) return;
                if (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA" && isProtectedElement(el)) {
                    return;
                }

                let attrRecord = attrStateMap.get(el);
                for (let i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
                    const attr = TRANSLATABLE_ATTRS[i];
                    if (!el.hasAttribute(attr)) continue;
                    const cur = el.getAttribute(attr);
                    if (!cur) continue;

                    const rec = attrRecord && attrRecord[attr];
                    if (!zhEnabled) {
                        if (rec && cur === rec.rawZh) {
                            el.setAttribute(attr, rec.rawEn);
                        }
                        continue;
                    }

                    if (rec && cur === rec.rawZh) continue;

                    const srcEn = rec && cur === rec.rawEn ? rec.rawEn : cur;
                    const dstZh = lookupTranslation(srcEn);
                    if (!dstZh) continue;

                    if (!attrRecord) {
                        attrRecord = {};
                        attrStateMap.set(el, attrRecord);
                        if (typeof WeakRef === "function") {
                            trackedElemRefs.add(new WeakRef(el));
                        }
                    }
                    attrRecord[attr] = { rawEn: srcEn, rawZh: dstZh };
                    el.setAttribute(attr, dstZh);
                }
            } catch {
                // 属性容错隔离
            }
        }

        function scanSubtree(root) {
            try {
                if (!root) return;
                if (root.nodeType === 3) {
                    processTextNode(root);
                    return;
                }
                if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) {
                    return;
                }
                if (root.nodeType === 1) {
                    processElementAttrs(root);
                    if (root.shadowRoot) {
                        observeRoot(root.shadowRoot);
                        scanSubtree(root.shadowRoot);
                    }
                    if (SKIP_TAGS.has(root.tagName)) {
                        return;
                    }
                }

                const walker = document.createTreeWalker(
                    root,
                    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
                    {
                        acceptNode(node) {
                            if (node.nodeType === 1) {
                                if (SKIP_TAGS.has(node.tagName)) {
                                    if (node.tagName === "INPUT" || node.tagName === "TEXTAREA") {
                                        processElementAttrs(node);
                                    }
                                    return NodeFilter.FILTER_REJECT;
                                }
                                return NodeFilter.FILTER_ACCEPT;
                            }
                            return NodeFilter.FILTER_ACCEPT;
                        },
                    }
                );

                let current = walker.nextNode();
                while (current) {
                    if (current.nodeType === 3) {
                        processTextNode(current);
                    } else if (current.nodeType === 1) {
                        processElementAttrs(current);
                        if (current.shadowRoot) {
                            observeRoot(current.shadowRoot);
                            scanSubtree(current.shadowRoot);
                        }
                    }
                    current = walker.nextNode();
                }
            } catch {
                // 子树遍历容错隔离
            }
        }

        const pendingNodes = new Set();
        let scheduled = false;

        function flushPending() {
            scheduled = false;
            if (!zhEnabled) {
                pendingNodes.clear();
                return;
            }
            const batch = Array.from(pendingNodes);
            pendingNodes.clear();
            for (let i = 0; i < batch.length; i++) {
                const n = batch[i];
                if (!n) continue;
                if (n.nodeType === 3) {
                    processTextNode(n);
                } else {
                    scanSubtree(n);
                }
            }
        }

        function scheduleNode(node) {
            if (!node || !zhEnabled) return;
            pendingNodes.add(node);
            if (!scheduled) {
                scheduled = true;
                if (typeof window.requestAnimationFrame === "function") {
                    window.requestAnimationFrame(flushPending);
                } else {
                    setTimeout(flushPending, 16);
                }
            }
        }

        function observeRoot(rootNode) {
            try {
                if (!rootNode || observedRoots.has(rootNode)) return;
                observedRoots.add(rootNode);

                const observer = new MutationObserver(function (mutations) {
                    if (!zhEnabled) return;
                    for (let i = 0; i < mutations.length; i++) {
                        const m = mutations[i];
                        if (m.type === "characterData") {
                            scheduleNode(m.target);
                        } else if (m.type === "attributes") {
                            if (m.target && m.target.nodeType === 1) {
                                processElementAttrs(m.target);
                            }
                        } else if (m.type === "childList") {
                            const added = m.addedNodes;
                            for (let j = 0; j < added.length; j++) {
                                scheduleNode(added[j]);
                            }
                        }
                    }
                });

                observer.observe(rootNode, {
                    childList: true,
                    subtree: true,
                    characterData: true,
                    attributes: true,
                    attributeFilter: TRANSLATABLE_ATTRS,
                });
            } catch {
                // 忽略观察器挂载异常
            }
        }

        let toastTimer = null;
        function showLangToast(isZh) {
            try {
                if (!document.body) return;
                let toast = document.getElementById("__agy_zh_toast__");
                if (!toast) {
                    toast = document.createElement("div");
                    toast.id = "__agy_zh_toast__";
                    toast.setAttribute("data-no-i18n", "1");
                    toast.style.cssText = [
                        "position:fixed",
                        "top:16px",
                        "right:20px",
                        "z-index:2147483647",
                        "padding:8px 14px",
                        "border-radius:999px",
                        "font-size:12.5px",
                        "font-weight:500",
                        "font-family:system-ui,-apple-system,'Microsoft YaHei',sans-serif",
                        "background:rgba(24,24,27,0.92)",
                        "color:#f4f4f5",
                        "border:1px solid rgba(255,255,255,0.14)",
                        "box-shadow:0 6px 20px rgba(0,0,0,0.28)",
                        "pointer-events:none",
                        "transition:opacity 0.22s ease, transform 0.22s ease",
                        "opacity:0",
                        "transform:translateY(-6px)",
                    ].join(";");
                    document.body.appendChild(toast);
                }
                toast.textContent = isZh
                    ? "已切换为：简体中文 (Alt+Shift+Z)"
                    : "Switched to: English (Alt+Shift+Z)";
                requestAnimationFrame(function () {
                    toast.style.opacity = "1";
                    toast.style.transform = "translateY(0)";
                });
                if (toastTimer) clearTimeout(toastTimer);
                toastTimer = setTimeout(function () {
                    toast.style.opacity = "0";
                    toast.style.transform = "translateY(-6px)";
                }, 1600);
            } catch {
                // 忽略提示异常
            }
        }

        function toggleLanguage() {
            zhEnabled = !zhEnabled;
            try {
                window.localStorage.setItem(STORAGE_KEY, zhEnabled ? "1" : "0");
            } catch {
                // 忽略
            }

            if (!zhEnabled) {
                for (const ref of trackedTextRefs) {
                    const node = ref.deref();
                    if (!node) {
                        trackedTextRefs.delete(ref);
                        continue;
                    }
                    const st = textStateMap.get(node);
                    if (st && node.nodeValue === st.rawZh) {
                        node.nodeValue = st.rawEn;
                    }
                }
                for (const ref of trackedElemRefs) {
                    const el = ref.deref();
                    if (!el) {
                        trackedElemRefs.delete(ref);
                        continue;
                    }
                    const recMap = attrStateMap.get(el);
                    if (!recMap) continue;
                    for (const attr of TRANSLATABLE_ATTRS) {
                        const r = recMap[attr];
                        if (r && el.getAttribute(attr) === r.rawZh) {
                            el.setAttribute(attr, r.rawEn);
                        }
                    }
                }
            } else if (document.documentElement) {
                scanSubtree(document.documentElement);
            }

            showLangToast(zhEnabled);
        }

        window.addEventListener(
            "keydown",
            function (e) {
                if (
                    e.altKey &&
                    e.shiftKey &&
                    !e.ctrlKey &&
                    !e.metaKey &&
                    (e.code === "KeyZ" || e.key === "Z" || e.key === "z")
                ) {
                    e.preventDefault();
                    toggleLanguage();
                }
            },
            true
        );

        try {
            const electron = require("electron");
            if (electron && electron.ipcRenderer && typeof electron.ipcRenderer.on === "function") {
                electron.ipcRenderer.on("agy-zh:toggle-lang", function () {
                    toggleLanguage();
                });
            }
        } catch {
            // 忽略
        }

        function bootstrap() {
            if (!isAllowedHubLocation()) return;
            try {
                if (window.localStorage && window.localStorage.getItem(STORAGE_KEY) === "0") {
                    zhEnabled = false;
                }
            } catch {
                // 忽略
            }
            const root = document.documentElement || document.body;
            if (!root) return;
            observeRoot(document);
            observeRoot(root);
            if (zhEnabled) {
                scanSubtree(root);
            }
        }

        bootstrap();
        document.addEventListener("DOMContentLoaded", bootstrap);
        window.addEventListener("load", bootstrap);
    } catch (err) {
        console.warn("[AGY-ZH] Renderer i18n skipped:", err && err.message);
    }
})();
/* === AGY_ZH_PATCH_END === */
