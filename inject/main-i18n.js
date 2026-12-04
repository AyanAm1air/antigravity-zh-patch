"use strict";
/**
 * Google Antigravity 主进程中文本地化模块 v2.0 (main-i18n.js)
 * 作用范围：Electron 原生菜单栏、系统托盘菜单、右键上下文菜单与系统原生弹窗
 * 安全特性：纯本地字典映射，零网络请求，全路径异常捕获隔离，100% 兼容 BaseWindow/WebContentsView 架构
 */
(function installMainProcessI18nV2() {
    try {
        const electron = require("electron");
        const fs = require("fs");
        const path = require("path");

        const dictPath = path.join(__dirname, "ag-zh-dict.json");
        if (!fs.existsSync(dictPath)) {
            return;
        }
        const rawDict = JSON.parse(fs.readFileSync(dictPath, "utf8"));
        const menuMap = rawDict.menu || {};
        const exactMap = rawDict.exact || {};

        function normalizeKey(str) {
            return str
                .replace(/\u2026/g, "...")
                .replace(/\s+/g, " ")
                .trim()
                .toLowerCase();
        }

        const normMap = Object.create(null);
        for (const src of [menuMap, exactMap]) {
            const keys = Object.keys(src);
            for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                const nk = normalizeKey(k);
                if (nk && !(nk in normMap)) {
                    normMap[nk] = src[k];
                }
            }
        }

        const compiledRegex = Array.isArray(rawDict.regex)
            ? rawDict.regex
                  .map(([pat, rep, flags]) => {
                      try {
                          return [new RegExp(pat, flags || ""), String(rep).replace(/\\(\d+)/g, "$$$1")];
                      } catch {
                          return null;
                      }
                  })
                  .filter(Boolean)
            : [];

        function translateLabel(text) {
            if (typeof text !== "string" || !text) {
                return text;
            }
            const trimmed = text.trim();
            if (!trimmed) {
                return text;
            }
            const startIdx = text.indexOf(trimmed);
            const lead = text.slice(0, startIdx);
            const tail = text.slice(startIdx + trimmed.length);

            if (Object.prototype.hasOwnProperty.call(menuMap, trimmed)) {
                return lead + menuMap[trimmed] + tail;
            }
            if (Object.prototype.hasOwnProperty.call(exactMap, trimmed)) {
                return lead + exactMap[trimmed] + tail;
            }
            const nk = normalizeKey(trimmed);
            if (trimmed.length >= 3 && Object.prototype.hasOwnProperty.call(normMap, nk)) {
                return lead + normMap[nk] + tail;
            }
            const normForRegex = trimmed.replace(/\u2026/g, "...");
            for (let i = 0; i < compiledRegex.length; i++) {
                const [re, rep] = compiledRegex[i];
                if (re.test(trimmed)) {
                    return lead + trimmed.replace(re, rep) + tail;
                }
                if (normForRegex !== trimmed && re.test(normForRegex)) {
                    return lead + normForRegex.replace(re, rep) + tail;
                }
            }
            return text;
        }

        function broadcastToggleLanguage() {
            try {
                if (electron.webContents && typeof electron.webContents.getAllWebContents === "function") {
                    const allContents = electron.webContents.getAllWebContents();
                    for (const wc of allContents) {
                        if (wc && !wc.isDestroyed()) {
                            wc.send("agy-zh:toggle-lang");
                        }
                    }
                    return;
                }
                const wins = electron.BrowserWindow.getAllWindows();
                for (const win of wins) {
                    if (!win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
                        win.webContents.send("agy-zh:toggle-lang");
                    }
                }
            } catch {
                // 忽略广播异常
            }
        }

        const { Menu, Tray, dialog } = electron;

        if (Menu && typeof Menu.buildFromTemplate === "function" && !Menu.__agyZhHooked) {
            const origBuildFromTemplate = Menu.buildFromTemplate.bind(Menu);

            function translateTemplateItems(items) {
                if (!Array.isArray(items)) {
                    return items;
                }
                const isTrayMenu = items.some((it) => it && it.id === "running-agents");
                const mapped = items.map((item) => {
                    if (!item || typeof item !== "object") {
                        return item;
                    }
                    const cloned = { ...item };
                    if (typeof cloned.label === "string") {
                        cloned._agyOrigLabel = cloned.label;
                        cloned.label = translateLabel(cloned.label);
                    }
                    if (Array.isArray(cloned.submenu)) {
                        cloned.submenu = translateTemplateItems(cloned.submenu);
                    }
                    return cloned;
                });

                if (isTrayMenu && !mapped.some((it) => it && it.id === "agy-zh-toggle")) {
                    const quitIdx = mapped.findIndex(
                        (it) => it && (it._agyOrigLabel === "Quit" || it.label === "退出")
                    );
                    const toggleItem = {
                        id: "agy-zh-toggle",
                        label: "切换中/英文界面 (Alt+Shift+Z)",
                        click: () => broadcastToggleLanguage(),
                    };
                    if (quitIdx >= 0) {
                        mapped.splice(quitIdx, 0, toggleItem, { type: "separator" });
                    } else {
                        mapped.push({ type: "separator" }, toggleItem);
                    }
                }
                return mapped;
            }

            Menu.buildFromTemplate = function patchedBuildFromTemplate(template) {
                try {
                    return origBuildFromTemplate(translateTemplateItems(template));
                } catch {
                    return origBuildFromTemplate(template);
                }
            };

            if (typeof Menu.setApplicationMenu === "function") {
                const origSetAppMenu = Menu.setApplicationMenu.bind(Menu);

                function translateLiveMenu(menuInstance) {
                    if (!menuInstance || !Array.isArray(menuInstance.items)) {
                        return;
                    }
                    for (const item of menuInstance.items) {
                        if (!item || item.id === "check-for-updates") {
                            continue;
                        }
                        if (typeof item.label === "string" && item.label) {
                            if (!item._agyOrigLabel) {
                                item._agyOrigLabel = item.label;
                            }
                            const zh = translateLabel(item._agyOrigLabel);
                            if (zh && zh !== item.label) {
                                try {
                                    item.label = zh;
                                } catch {
                                    // 忽略只读内置属性
                                }
                            }
                        }
                        if (item.submenu) {
                            translateLiveMenu(item.submenu);
                        }
                    }
                }

                Menu.setApplicationMenu = function patchedSetApplicationMenu(menu) {
                    try {
                        translateLiveMenu(menu);
                    } catch {
                        // 忽略异常
                    }
                    return origSetAppMenu(menu);
                };
            }

            Menu.__agyZhHooked = true;
        }

        if (Tray && Tray.prototype && typeof Tray.prototype.setContextMenu === "function" && !Tray.prototype.__agyZhHooked) {
            const origSetContextMenu = Tray.prototype.setContextMenu;
            Tray.prototype.setContextMenu = function patchedSetContextMenu(menu) {
                try {
                    if (menu && Array.isArray(menu.items)) {
                        for (const item of menu.items) {
                            if (item && typeof item.label === "string") {
                                item.label = translateLabel(item.label);
                            }
                        }
                    }
                } catch {
                    // 忽略异常
                }
                return origSetContextMenu.call(this, menu);
            };
            Tray.prototype.__agyZhHooked = true;
        }

        if (dialog && !dialog.__agyZhHooked) {
            const translateDialogOpts = (opts) => {
                if (!opts || typeof opts !== "object") return opts;
                const copy = { ...opts };
                if (typeof copy.title === "string") copy.title = translateLabel(copy.title);
                if (typeof copy.message === "string") copy.title && (copy.message = translateLabel(copy.message));
                if (typeof copy.message === "string") copy.message = translateLabel(opts.message);
                if (typeof copy.detail === "string") copy.detail = translateLabel(copy.detail);
                if (Array.isArray(copy.buttons)) {
                    copy.buttons = copy.buttons.map((b) => (typeof b === "string" ? translateLabel(b) : b));
                }
                return copy;
            };

            if (typeof dialog.showMessageBox === "function") {
                const origShowMessageBox = dialog.showMessageBox.bind(dialog);
                dialog.showMessageBox = function patchedShowMessageBox(winOrOpts, maybeOpts) {
                    try {
                        if (maybeOpts && typeof maybeOpts === "object") {
                            return origShowMessageBox(winOrOpts, translateDialogOpts(maybeOpts));
                        }
                        if (winOrOpts && typeof winOrOpts === "object" && !winOrOpts.webContents) {
                            return origShowMessageBox(translateDialogOpts(winOrOpts));
                        }
                    } catch {
                        // 回退原始调用
                    }
                    return origShowMessageBox(winOrOpts, maybeOpts);
                };
            }

            if (typeof dialog.showErrorBox === "function") {
                const origShowErrorBox = dialog.showErrorBox.bind(dialog);
                dialog.showErrorBox = function patchedShowErrorBox(title, content) {
                    return origShowErrorBox(translateLabel(title), translateLabel(content));
                };
            }

            dialog.__agyZhHooked = true;
        }
    } catch (err) {
        console.warn("[AGY-ZH] Main process i18n initialization skipped:", err && err.message);
    }
})();
